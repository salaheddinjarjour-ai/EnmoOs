import type { DbClient, Prisma, ShareKind } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  shareLinkPath,
  type CreateShareLinkRequest,
  type CreateShareLinkResponse,
  type PublicLinkHeader,
  type ShareLinkDto,
  type ShareLinkListQuery,
  type ShareLinkState,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { DAY_MS, MINUTE_MS } from "../lib/clock";
import { AppError, notFound, unprocessable } from "../lib/errors";
import { randomToken, sha256 } from "../lib/tokens";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { AUDIT_ENTITY, recordAudit } from "./audit";

/*
 * Share links (Phase 2, Step A; docs/PHASE_2_PLAN.md): the no-login links a client opens to review
 * a campaign's posts, read a report or accept a contract. Like invites, only sha256(token) is
 * stored, so a link is shown once and can't be recovered from the database; revoking or expiry
 * ends it, and unknown, expired and revoked tokens all get the same answer.
 *
 * The team manages links here (create, list, revoke). Each kind's public side is its own unit
 * (routes/public-review.ts, public-report.ts, public-contract.ts): it calls resolveShareLink()
 * with the kind it serves and builds its payload from the link's target.
 */

type ShareLinkDeps = Pick<Deps, "prisma" | "clock" | "realtime">;

const SHARE_LINK_SELECT = {
  id: true,
  kind: true,
  campaignId: true,
  reportId: true,
  contractId: true,
  label: true,
  expiresAt: true,
  revokedAt: true,
  lastOpenedAt: true,
  openCount: true,
  createdAt: true,
  client: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} as const satisfies Prisma.ShareLinkSelect;

type ShareLinkRow = Prisma.ShareLinkGetPayload<{ select: typeof SHARE_LINK_SELECT }>;

export function shareLinkState(
  link: { expiresAt: Date; revokedAt: Date | null },
  now: Date,
): ShareLinkState {
  if (link.revokedAt) return "REVOKED";
  return link.expiresAt.getTime() > now.getTime() ? "ACTIVE" : "EXPIRED";
}

export function toShareLinkDto(row: ShareLinkRow, now: Date): ShareLinkDto {
  return {
    id: row.id,
    kind: row.kind,
    client: row.client,
    campaignId: row.campaignId,
    reportId: row.reportId,
    contractId: row.contractId,
    label: row.label,
    state: shareLinkState(row, now),
    expiresAt: row.expiresAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    lastOpenedAt: row.lastOpenedAt?.toISOString() ?? null,
    openCount: row.openCount,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

/** The client a link's target belongs to; 404 when the target doesn't exist. */
async function targetClientId(db: DbClient, input: CreateShareLinkRequest): Promise<string> {
  if (input.kind === "APPROVAL") {
    const campaign = await db.campaign.findUnique({
      where: { id: input.campaignId! },
      select: { clientId: true },
    });
    if (!campaign) throw notFound("Campaign");
    if (!campaign.clientId) {
      throw unprocessable("This campaign has no client yet, so there is nobody to send it to");
    }
    return campaign.clientId;
  }
  if (input.kind === "REPORT") {
    const report = await db.clientReport.findUnique({
      where: { id: input.reportId! },
      select: { clientId: true },
    });
    if (!report) throw notFound("Report");
    return report.clientId;
  }
  const contract = await db.contract.findUnique({
    where: { id: input.contractId! },
    select: { clientId: true },
  });
  if (!contract) throw notFound("Contract");
  return contract.clientId;
}

/**
 * Makes a link and returns its token, this once. Other active links to the same target keep
 * working: a second person at the client may need their own.
 */
export async function createShareLink(
  deps: ShareLinkDeps,
  user: ServiceUser,
  input: CreateShareLinkRequest,
): Promise<CreateShareLinkResponse> {
  const { prisma, clock } = deps;
  const now = clock.now();
  const clientId = await targetClientId(prisma, input);
  const token = randomToken();

  const row = await prisma.$transaction(async (tx) => {
    const link = await tx.shareLink.create({
      data: {
        clientId,
        kind: input.kind,
        tokenHash: sha256(token),
        campaignId: input.campaignId ?? null,
        reportId: input.reportId ?? null,
        contractId: input.contractId ?? null,
        label: input.label,
        createdById: user.id,
        createdAt: now,
        expiresAt: new Date(now.getTime() + input.expiresInDays * DAY_MS),
      },
      select: SHARE_LINK_SELECT,
    });
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.shareLinkCreate,
      entityType: AUDIT_ENTITY.shareLink,
      entityId: link.id,
      data: { kind: link.kind, clientId, label: link.label, expiresInDays: input.expiresInDays },
      ip: user.ip,
    });
    return link;
  });

  await entityUpdated(deps, "shareLink", { id: row.id, clientId, campaignId: row.campaignId });
  return { link: toShareLinkDto(row, now), token, path: shareLinkPath(row.kind, token) };
}

/** Newest first, narrowed by any of the filters. */
export async function listShareLinks(
  deps: Pick<Deps, "prisma" | "clock">,
  query: ShareLinkListQuery,
): Promise<ShareLinkDto[]> {
  const now = deps.clock.now();
  const rows = await deps.prisma.shareLink.findMany({
    where: {
      clientId: query.clientId,
      kind: query.kind,
      campaignId: query.campaignId,
      reportId: query.reportId,
      contractId: query.contractId,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
    select: SHARE_LINK_SELECT,
  });
  return rows.map((row) => toShareLinkDto(row, now));
}

/** Ends a link now. Revoking one that is already revoked changes nothing. */
export async function revokeShareLink(
  deps: ShareLinkDeps,
  user: ServiceUser,
  linkId: string,
): Promise<ShareLinkDto> {
  const { prisma, clock } = deps;
  const now = clock.now();
  const row = await prisma.$transaction(async (tx) => {
    const existing = await tx.shareLink.findUnique({
      where: { id: linkId },
      select: { revokedAt: true },
    });
    if (!existing) throw notFound("Link");
    if (existing.revokedAt) {
      return tx.shareLink.findUniqueOrThrow({ where: { id: linkId }, select: SHARE_LINK_SELECT });
    }
    const link = await tx.shareLink.update({
      where: { id: linkId },
      data: { revokedAt: now },
      select: SHARE_LINK_SELECT,
    });
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.shareLinkRevoke,
      entityType: AUDIT_ENTITY.shareLink,
      entityId: linkId,
      ip: user.ip,
    });
    return link;
  });
  await entityUpdated(deps, "shareLink", {
    id: row.id,
    clientId: row.client.id,
    campaignId: row.campaignId,
  });
  return toShareLinkDto(row, now);
}

/* ─── the public side ────────────────────────────────────────────────────────────────────────── */

/** One answer for unknown, expired, revoked and wrong-kind tokens, so a token's history never leaks. */
export const invalidShareLink = () =>
  new AppError("NOT_FOUND", "This link is no longer valid. Ask the team for a new one.");

/**
 * A page that stays open refetches whenever its tab is focused again; that is the same opening.
 * A link counts as opened again only after this long.
 */
export const OPEN_COUNT_WINDOW_MS = 30 * MINUTE_MS;

/** A link a client may act through right now, with its target ids and its client's public face. */
export interface ResolvedShareLink {
  id: string;
  /** This request counted as an opening (`countOpen`, and none was counted in the last half hour). */
  opened: boolean;
  kind: ShareKind;
  clientId: string;
  campaignId: string | null;
  reportId: string | null;
  contractId: string | null;
  expiresAt: Date;
  header: PublicLinkHeader;
}

/**
 * The link behind a token, when it is of `kind`, not revoked, not expired and its client is not
 * archived; otherwise invalidShareLink(). Public routes call this first, on every request.
 * `countOpen` (the page's first GET) also records that the link was opened, at most once per
 * OPEN_COUNT_WINDOW_MS.
 */
export async function resolveShareLink(
  deps: Pick<Deps, "prisma" | "clock">,
  token: string,
  kind: ShareKind,
  { countOpen = false }: { countOpen?: boolean } = {},
): Promise<ResolvedShareLink> {
  const now = deps.clock.now();
  const link = await deps.prisma.shareLink.findUnique({
    where: { tokenHash: sha256(token) },
    select: {
      id: true,
      kind: true,
      clientId: true,
      campaignId: true,
      reportId: true,
      contractId: true,
      expiresAt: true,
      revokedAt: true,
      client: { select: { name: true, logoUrl: true, archivedAt: true } },
    },
  });
  if (
    !link ||
    link.kind !== kind ||
    shareLinkState(link, now) !== "ACTIVE" ||
    link.client.archivedAt !== null
  ) {
    throw invalidShareLink();
  }
  let opened = false;
  if (countOpen) {
    // One statement, so two pages asking at once count once. A page opened again within the
    // window leaves the row alone: lastOpenedAt is when the last opening was counted.
    const { count } = await deps.prisma.shareLink.updateMany({
      where: {
        id: link.id,
        OR: [
          { lastOpenedAt: null },
          { lastOpenedAt: { lte: new Date(now.getTime() - OPEN_COUNT_WINDOW_MS) } },
        ],
      },
      data: { lastOpenedAt: now, openCount: { increment: 1 } },
    });
    opened = count > 0;
  }
  return {
    id: link.id,
    opened,
    kind: link.kind,
    clientId: link.clientId,
    campaignId: link.campaignId,
    reportId: link.reportId,
    contractId: link.contractId,
    expiresAt: link.expiresAt,
    header: {
      kind: link.kind,
      clientName: link.client.name,
      clientLogoUrl: link.client.logoUrl,
      expiresAt: link.expiresAt.toISOString(),
    },
  };
}
