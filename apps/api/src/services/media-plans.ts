import type { DbTransaction, Prisma } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  ClientConnections,
  MEDIA_PLAN_LIMITS,
  MediaPlanBody,
  applyAccountsFor,
  mediaPlanApprovalBlock,
  requestWithFeedback,
  type CampaignStatus,
  type CreateMediaPlanRequest,
  type MediaPlanDto,
  type MediaPlanListQuery,
  type ReviseMediaPlanRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { JOB, jobIds } from "../jobs/queues";
import { conflict, forbidden, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { isPrismaError } from "./clients";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * The Media Buyer's advisory media plans, the team's side (Phase 2, unit H; docs/PHASE_2_PLAN.md).
 * A plan belongs to one campaign and is numbered per campaign. Asking for one makes the next
 * version, DRAFTING, and queues mediaplan.draft (media-plan-draft.ts), which has MEDIA_BUYER.plan
 * write it and code check it: only a plan that passed becomes PROPOSED. A manager approves a
 * PROPOSED plan (never the one who asked for it) or sends it back with feedback, which makes the
 * next version at once. An approved plan stays in force until a newer one is approved.
 * Nothing here, or anywhere in this unit, calls an ad platform: a person applies the plan by hand.
 */

const PLAN_INCLUDE = {
  client: { select: { id: true, name: true, connections: true } },
  campaign: { select: { id: true, name: true } },
  requestedBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
} as const satisfies Prisma.MediaPlanInclude;

type PlanRow = Prisma.MediaPlanGetPayload<{ include: typeof PLAN_INCLUDE }>;

/** Campaigns whose plan is approved: the posts to boost exist or are on their way. */
export const PLANNABLE_STATUSES: ReadonlySet<CampaignStatus> = new Set([
  "PRODUCING",
  "ACTIVE",
  "COMPLETED",
]);

/** A plan still drafting after this long lost its job; another may be asked for. */
export const DRAFT_STALE_MS = 15 * 60_000;

export function toMediaPlanDto(row: PlanRow): MediaPlanDto {
  const plan =
    row.plan === null ? null : parseStored(MediaPlanBody, row.plan, `MediaPlan ${row.id}.plan`);
  // A saved id that no longer fits its shape must not hide the plan: it just isn't shown.
  const connections = ClientConnections.safeParse(row.client.connections);
  return {
    id: row.id,
    client: { id: row.client.id, name: row.client.name },
    campaign: row.campaign,
    version: row.version,
    status: row.status,
    currency: row.currency,
    totalBudgetMinor: row.totalBudgetMinor,
    request: row.request,
    summary: row.summary,
    plan,
    error: row.error,
    requestedBy: row.requestedBy,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    applyIn:
      plan && connections.success
        ? applyAccountsFor(
            plan.platforms.map((entry) => entry.platform),
            connections.data,
          )
        : [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Newest first. Plans of archived clients are left out, as their other work is. */
export async function listMediaPlans(
  deps: Pick<Deps, "prisma">,
  query: MediaPlanListQuery,
  viewer: Viewer = ANYONE,
): Promise<MediaPlanDto[]> {
  const rows = await deps.prisma.mediaPlan.findMany({
    where: withinScope(viewer, {
      client: { archivedAt: null },
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.campaignId ? { campaignId: query.campaignId } : {}),
      ...(query.status ? { status: query.status } : {}),
    } satisfies Prisma.MediaPlanWhereInput),
    include: PLAN_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  return rows.map(toMediaPlanDto);
}

async function planRow(deps: Pick<Deps, "prisma">, id: string): Promise<PlanRow> {
  const row = await deps.prisma.mediaPlan.findFirst({
    where: { id, client: { archivedAt: null } },
    include: PLAN_INCLUDE,
  });
  if (!row) throw notFound("Media plan");
  return row;
}

export async function getMediaPlan(deps: Pick<Deps, "prisma">, id: string): Promise<MediaPlanDto> {
  return toMediaPlanDto(await planRow(deps, id));
}

/** Queues the drafting of a plan; `requeue` makes it a new job when one was queued before. */
export async function queueMediaPlanDraft(
  deps: Pick<Deps, "queues">,
  mediaPlanId: string,
  requeue: string | null = null,
): Promise<void> {
  const data = { mediaPlanId };
  await deps.queues.add(JOB.mediaPlanDraft, data, { jobId: jobIds.mediaPlanDraft(data, requeue) });
}

/** The campaign a plan can be asked for: it has a client that isn't archived, a brief, and an approved plan. */
async function plannableCampaign(deps: Pick<Deps, "prisma">, campaignId: string) {
  const campaign = await deps.prisma.campaign.findFirst({
    where: { id: campaignId, clientId: { not: null }, client: { archivedAt: null } },
    select: { id: true, clientId: true, status: true, brief: true },
  });
  // A campaign that is gone, has no client or belongs to an archived one are all "not found".
  if (!campaign?.clientId) throw notFound("Campaign");
  if (!PLANNABLE_STATUSES.has(campaign.status) || campaign.brief === null) {
    throw conflict(
      "A media plan can be asked for once the campaign's plan is approved and its posts are in production.",
    );
  }
  return { id: campaign.id, clientId: campaign.clientId };
}

interface NewVersion {
  campaign: { id: string; clientId: string };
  totalBudgetMinor: number;
  currency: string;
  request: string;
  user: ServiceUser;
}

/**
 * The next version of a campaign's plan, DRAFTING. A version still waiting for approval is
 * superseded by the one that replaces it; an approved one stays in force until the new one is.
 * Two people asking at once get the same next number, and the unique (campaign, version) lets only
 * one of them in.
 */
async function createVersion(
  tx: DbTransaction,
  deps: Pick<Deps, "clock">,
  input: NewVersion,
  audit: { action: string; data: Prisma.InputJsonObject },
): Promise<PlanRow> {
  const { campaign, user } = input;
  const fresh = new Date(deps.clock.now().getTime() - DRAFT_STALE_MS);
  const drafting = await tx.mediaPlan.findFirst({
    where: { campaignId: campaign.id, status: "DRAFTING", createdAt: { gt: fresh } },
    select: { id: true },
  });
  if (drafting) throw conflict("A plan is already being drafted for this campaign. Wait for it.");

  const last = await tx.mediaPlan.aggregate({
    where: { campaignId: campaign.id },
    _max: { version: true },
  });
  const version = (last._max.version ?? 0) + 1;
  await tx.mediaPlan.updateMany({
    where: { campaignId: campaign.id, status: "PROPOSED" },
    data: { status: "SUPERSEDED" },
  });
  let row: PlanRow;
  try {
    row = await tx.mediaPlan.create({
      data: {
        clientId: campaign.clientId,
        campaignId: campaign.id,
        version,
        currency: input.currency,
        totalBudgetMinor: input.totalBudgetMinor,
        request: input.request,
        requestedById: user.id,
      },
      include: PLAN_INCLUDE,
    });
  } catch (error) {
    if (isPrismaError(error, "P2002")) {
      throw conflict("Someone just asked for a plan for this campaign. Reload and look again.");
    }
    throw error;
  }
  await recordAudit(tx, {
    actorId: user.id,
    action: audit.action,
    entityType: AUDIT_ENTITY.mediaPlan,
    entityId: row.id,
    ip: user.ip,
    data: {
      clientId: campaign.clientId,
      campaignId: campaign.id,
      version,
      totalBudgetMinor: input.totalBudgetMinor,
      currency: input.currency,
      ...audit.data,
    },
  });
  return row;
}

async function afterVersionCreated(deps: Deps, row: PlanRow): Promise<void> {
  await queueMediaPlanDraft(deps, row.id);
  await entityUpdated(deps, "mediaPlan", {
    id: row.id,
    clientId: row.client.id,
    campaignId: row.campaign.id,
  });
}

/** POST /v1/media-plans. The next version of the campaign's plan, drafted in the background. */
export async function requestMediaPlan(
  deps: Deps,
  user: ServiceUser,
  body: CreateMediaPlanRequest,
): Promise<MediaPlanDto> {
  const campaign = await plannableCampaign(deps, body.campaignId);
  const row = await deps.prisma.$transaction((tx) =>
    createVersion(
      tx,
      deps,
      {
        campaign,
        totalBudgetMinor: body.totalBudgetMinor,
        currency: body.currency,
        request: body.request ?? "",
        user,
      },
      { action: AUDIT_ACTIONS.mediaPlanRequest, data: {} },
    ),
  );
  await afterVersionCreated(deps, row);
  return toMediaPlanDto(row);
}

/**
 * POST /v1/media-plans/:id/revise. The plan is not what was wanted: the next version is drafted
 * from the same budget and the request with this feedback added, and this one is superseded.
 */
export async function reviseMediaPlan(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: ReviseMediaPlanRequest,
): Promise<MediaPlanDto> {
  const source = await planRow(deps, id);
  if (source.status !== "PROPOSED") {
    throw conflict("Only a plan that is waiting for approval can be sent back.");
  }
  const request = requestWithFeedback(source.request, source.version, body.feedback);
  if (request.length > MEDIA_PLAN_LIMITS.storedRequestMax) {
    throw unprocessable(
      "This plan has had too much feedback to carry on from. Ask for a new plan with a fresh request.",
    );
  }
  const campaign = await plannableCampaign(deps, source.campaign.id);
  const row = await deps.prisma.$transaction(async (tx) => {
    // A teammate may have approved or replaced it since the read.
    const claimed = await tx.mediaPlan.updateMany({
      where: { id, status: "PROPOSED" },
      data: { status: "SUPERSEDED" },
    });
    if (claimed.count === 0) throw conflict("This plan was just approved or replaced.");
    return createVersion(
      tx,
      deps,
      {
        campaign,
        totalBudgetMinor: source.totalBudgetMinor,
        currency: source.currency,
        request,
        user,
      },
      {
        action: AUDIT_ACTIONS.mediaPlanRevise,
        data: { fromId: id, fromVersion: source.version },
      },
    );
  });
  await afterVersionCreated(deps, row);
  return toMediaPlanDto(row);
}

/**
 * POST /v1/media-plans/:id/approve. A plan that passed its checks and is waiting, approved by
 * someone other than the person who asked for it. It replaces the plan approved before it.
 */
export async function approveMediaPlan(
  deps: Deps,
  user: ServiceUser,
  id: string,
): Promise<MediaPlanDto> {
  const row = await planRow(deps, id);
  if (row.status !== "PROPOSED") {
    throw conflict("Only a plan that is waiting for approval can be approved.");
  }
  const blocked = mediaPlanApprovalBlock(row, user.id);
  if (blocked) throw forbidden(blocked);

  const approvedAt = deps.clock.now();
  const updated = await deps.prisma.$transaction(async (tx) => {
    const claimed = await tx.mediaPlan.updateMany({
      where: { id, status: "PROPOSED" },
      data: { status: "APPROVED", approvedById: user.id, approvedAt },
    });
    if (claimed.count === 0) throw conflict("This plan was just approved or replaced.");
    await tx.mediaPlan.updateMany({
      where: { campaignId: row.campaign.id, status: "APPROVED", id: { not: id } },
      data: { status: "SUPERSEDED" },
    });
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.mediaPlanApprove,
      entityType: AUDIT_ENTITY.mediaPlan,
      entityId: id,
      ip: user.ip,
      data: {
        clientId: row.client.id,
        campaignId: row.campaign.id,
        version: row.version,
        totalBudgetMinor: row.totalBudgetMinor,
        currency: row.currency,
        requestedById: row.requestedBy?.id ?? null,
      },
    });
    return tx.mediaPlan.findUniqueOrThrow({ where: { id }, include: PLAN_INCLUDE });
  });
  await entityUpdated(deps, "mediaPlan", {
    id,
    clientId: row.client.id,
    campaignId: row.campaign.id,
  });
  return toMediaPlanDto(updated);
}
