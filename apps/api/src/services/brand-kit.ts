import { randomBytes } from "node:crypto";
import type { DbClient, DbTransaction, Prisma } from "@enmo/db";
import { assetStorageKey } from "@enmo/providers";
import {
  AUDIT_ACTIONS,
  BRAND_KIT_LIST_MAX,
  BrandKitFindings,
  VisualStyleTokens,
  type ApplyBrandKitRequest,
  type BrandKitProposalDto,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { JOB, jobIds } from "../jobs/queues";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { checkSiteUrlShape, SiteFetchError } from "../lib/safe-fetch";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { createSkillVersion } from "./client-skill";
import {
  auditChange,
  AUDITED_ENTITY,
  isPrismaError,
  requireEditableClient,
  type Actor,
} from "./clients";

/*
 * Brand-kit proposals (Phase 2, unit D). A manager gives the client's website address; the
 * brandkit.extract job reads it with the guarded fetcher and the Manager writes a proposal: logo
 * candidates, a palette, fonts, a voice summary and a first skill file. Nothing in a proposal
 * changes the client. A manager applies the parts they choose (with their own edits), or dismisses
 * it, and each of those is audited.
 */

/** A scan that has not finished after this long is taken to be stuck, so a new one may start. */
export const STALE_SCAN_MS = 15 * 60 * 1000;

const AUTHOR = { select: { id: true, name: true } } as const;

type ProposalRow = Prisma.BrandKitProposalGetPayload<{ include: { createdBy: typeof AUTHOR } }>;

export function toBrandKitDto(row: ProposalRow): BrandKitProposalDto {
  return {
    id: row.id,
    clientId: row.clientId,
    url: row.url,
    status: row.status,
    findings:
      row.findings === null
        ? null
        : parseStored(BrandKitFindings, row.findings, `BrandKitProposal ${row.id}.findings`),
    voiceSummary: row.voiceSummary,
    error: row.error,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    appliedAt: row.appliedAt?.toISOString() ?? null,
  };
}

export async function listBrandKitProposals(
  db: DbClient,
  clientId: string,
): Promise<BrandKitProposalDto[]> {
  const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) throw notFound("Client");
  const rows = await db.brandKitProposal.findMany({
    where: { clientId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: BRAND_KIT_LIST_MAX,
    include: { createdBy: AUTHOR },
  });
  return rows.map(toBrandKitDto);
}

/**
 * Queues a scan of `url` for the client. A bad address (not https, a private or local host) is
 * refused here with the reason; the job checks everything again against the network. Only one scan
 * runs per client at a time.
 */
export async function requestBrandKit(
  deps: Deps,
  clientId: string,
  url: string,
  actor: Actor | null,
): Promise<BrandKitProposalDto> {
  try {
    checkSiteUrlShape(url);
  } catch (error) {
    if (error instanceof SiteFetchError) throw unprocessable(error.message, { field: "url" });
    throw error;
  }
  const now = deps.clock.now();
  const created = await deps.prisma.$transaction(async (tx) => {
    await requireEditableClient(tx, clientId);
    const running = await tx.brandKitProposal.findFirst({
      where: {
        clientId,
        status: { in: ["QUEUED", "RUNNING"] },
        createdAt: { gt: new Date(now.getTime() - STALE_SCAN_MS) },
      },
      select: { id: true },
    });
    if (running) throw conflict("A scan of this client's website is already running");
    return tx.brandKitProposal.create({
      data: { clientId, url, createdById: actor?.id ?? null },
      include: { createdBy: AUTHOR },
    });
  });

  try {
    const data = { proposalId: created.id };
    await deps.queues.add(JOB.brandKitExtract, data, { jobId: jobIds.brandKitExtract(data) });
  } catch (error) {
    await deps.prisma.brandKitProposal.update({
      where: { id: created.id },
      data: { status: "FAILED", error: "The scan could not be started. Try again in a moment." },
      select: { id: true },
    });
    throw error;
  }
  await entityUpdated(deps, "clientProfile", { id: created.id, clientId });
  return toBrandKitDto(created);
}

async function loadProposal(
  tx: DbClient | DbTransaction,
  clientId: string,
  proposalId: string,
): Promise<ProposalRow> {
  const row = await tx.brandKitProposal.findFirst({
    where: { id: proposalId, clientId },
    include: { createdBy: AUTHOR },
  });
  if (!row) throw notFound("Brand kit proposal");
  return row;
}

const NOT_READY: Record<string, string> = {
  QUEUED: "The scan has not finished yet",
  RUNNING: "The scan has not finished yet",
  FAILED: "The scan failed, so there is nothing to apply",
  APPLIED: "This proposal was already applied",
  DISMISSED: "This proposal was dismissed",
};

/** The most of a logo that is copied: a picture for a header, not a photograph. */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;

/** The picture types a logo may be (never SVG, which can carry script) and what their bytes start with. */
const LOGO_SIGNATURES: readonly { mimeType: string; matches: (head: Buffer) => boolean }[] = [
  {
    mimeType: "image/png",
    matches: (head) =>
      head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mimeType: "image/jpeg",
    matches: (head) => head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  },
  {
    mimeType: "image/webp",
    matches: (head) =>
      head.subarray(0, 4).toString("latin1") === "RIFF" &&
      head.subarray(8, 12).toString("latin1") === "WEBP",
  },
];

type StoredLogo = { stored: { key: string; url: string } } | { notice: string };

/**
 * Copies the chosen logo into our own Storage, so the team's screen and the client's public review
 * page load it from us and not from the scanned site (which would see every viewer's address and
 * could swap the picture at any time). It goes through the guarded fetcher (https, public
 * addresses, pictures only, at most LOGO_MAX_BYTES), must be a PNG, JPEG or WebP by its content as
 * well as by its type, and is stored under its proposal, so it never overwrites another. Anything
 * that goes wrong is a notice and not an error: the rest of the apply is still wanted.
 */
async function copyLogo(
  deps: Deps,
  clientId: string,
  proposalId: string,
  url: string,
): Promise<StoredLogo> {
  const leftOut = (why: string) => ({ notice: `The logo was left out: ${why}` });
  try {
    const fetched = await deps.siteFetcher.fetch(url, {
      allow: ["image"],
      maxBytes: LOGO_MAX_BYTES,
    });
    if (fetched.body.length > LOGO_MAX_BYTES) return leftOut("the picture is larger than 2 MB.");
    const type = LOGO_SIGNATURES.find((candidate) => candidate.matches(fetched.body));
    if (!type || fetched.contentType !== type.mimeType) {
      return leftOut("it is not a PNG, JPEG or WebP picture (SVG is not accepted).");
    }
    // Its own key for every call (128 random bits, as upload keys have). Two applies of one
    // proposal at once each write a copy, and the one that loses deletes only the copy it wrote,
    // never the winner's.
    const key = assetStorageKey({
      clientId,
      assetId: `logo-${proposalId}-${randomBytes(16).toString("hex")}`,
      mimeType: type.mimeType,
    });
    const { url: stored } = await deps.storage.put(key, fetched.body, type.mimeType);
    return { stored: { key, url: stored } };
  } catch (error) {
    deps.logger.warn({ err: error, clientId, proposalId }, "could not copy a client's logo");
    return leftOut(
      error instanceof SiteFetchError
        ? `it could not be copied from the site (${error.message}).`
        : "it could not be copied from the site.",
    );
  }
}

/** The logo to copy for this apply: only one the scan found, and only for a proposal that can still be applied. */
async function logoToCopy(
  deps: Deps,
  clientId: string,
  proposalId: string,
  logoUrl: string | null,
): Promise<string | null> {
  if (logoUrl === null) return null;
  const proposal = await deps.prisma.brandKitProposal.findFirst({
    where: { id: proposalId, clientId, status: "READY" },
    select: { id: true, findings: true },
  });
  if (!proposal) return null;
  const findings = parseStored(
    BrandKitFindings,
    proposal.findings,
    `BrandKitProposal ${proposal.id}.findings`,
  );
  return findings.logos.some((logo) => logo.url === logoUrl) ? logoUrl : null;
}

/**
 * Applies the parts of a READY proposal the person chose, as they edited them: the client's site,
 * logo (one the scan found, copied into our Storage), palette and fonts, voice, and a new skill
 * file version. All of it happens together or not at all, and leaves a brand_kit.apply row (plus
 * the usual client.update row when the client itself changed). A logo that cannot be copied is
 * left out and said so (`notice`); it does not stop the rest.
 */
export async function applyBrandKit(
  deps: Deps,
  clientId: string,
  proposalId: string,
  body: ApplyBrandKitRequest,
  actor: Actor,
): Promise<BrandKitProposalDto> {
  const now = deps.clock.now();
  // Before the transaction: a network fetch does not belong inside it. The transaction still
  // refuses a logo the scan did not find, and a proposal that is not READY, as before.
  const wanted = await logoToCopy(deps, clientId, proposalId, body.logoUrl);
  const copy = wanted === null ? null : await copyLogo(deps, clientId, proposalId, wanted);
  const stored = copy && "stored" in copy ? copy.stored : null;
  const notice = copy && "notice" in copy ? copy.notice : null;
  let applied: ProposalRow;
  try {
    applied = await deps.prisma.$transaction(async (tx) => {
      await requireEditableClient(tx, clientId);
      const proposal = await loadProposal(tx, clientId, proposalId);
      if (proposal.status !== "READY") throw conflict(NOT_READY[proposal.status] ?? "Not ready");
      const findings = parseStored(
        BrandKitFindings,
        proposal.findings,
        `BrandKitProposal ${proposal.id}.findings`,
      );
      if (body.logoUrl !== null && !findings.logos.some((logo) => logo.url === body.logoUrl)) {
        throw unprocessable("Pick one of the logos the scan found", { field: "logoUrl" });
      }

      const client = await tx.client.findUniqueOrThrow({ where: { id: clientId } });
      const data: Prisma.ClientUpdateInput = {};
      const chosen: string[] = [];
      if (body.website) {
        data.website = proposal.url;
        chosen.push("website");
      }
      if (stored) {
        data.logoUrl = stored.url;
        chosen.push("logoUrl");
      }
      if (body.voice !== null) {
        data.brandVoice = body.voice;
        chosen.push("brandVoice");
      }
      const palette = body.palette && Object.keys(body.palette).length > 0 ? body.palette : null;
      const typography =
        body.typography && Object.keys(body.typography).length > 0 ? body.typography : null;
      if (palette || typography) {
        const style = parseStored(
          VisualStyleTokens,
          client.visualStyle,
          `Client ${clientId}.visualStyle`,
        );
        data.visualStyle = {
          ...style,
          palette: { ...style.palette, ...palette },
          typography: { ...style.typography, ...typography },
        };
        if (palette) chosen.push("palette");
        if (typography) chosen.push("typography");
      }
      if (Object.keys(data).length > 0) {
        try {
          await tx.client.update({ where: { id: clientId, archivedAt: null }, data });
        } catch (error) {
          if (isPrismaError(error, "P2025")) {
            throw conflict("This client is archived and can no longer be changed");
          }
          throw error;
        }
        await auditChange(
          tx,
          actor,
          AUDIT_ACTIONS.clientUpdate,
          { type: AUDITED_ENTITY.client, id: clientId },
          { fields: Object.keys(data), brandKitId: proposal.id },
        );
      }
      if (body.skill !== null) {
        await createSkillVersion(tx, {
          clientId,
          content: body.skill,
          source: "BRAND_KIT",
          note: "From the website scan",
          actor,
        });
        chosen.push("skillFile");
      }

      const { count } = await tx.brandKitProposal.updateMany({
        where: { id: proposal.id, status: "READY" },
        data: { status: "APPLIED", appliedAt: now },
      });
      if (count === 0) throw conflict(NOT_READY.APPLIED ?? "Already applied");
      await recordAudit(tx, {
        actorId: actor.id,
        ip: actor.ip,
        action: AUDIT_ACTIONS.brandKitApply,
        entityType: AUDIT_ENTITY.brandKit,
        entityId: proposal.id,
        data: {
          clientId,
          url: proposal.url,
          applied: chosen,
          ...(notice ? { logoLeftOut: true } : {}),
        },
      });
      return loadProposal(tx, clientId, proposalId);
    });
  } catch (error) {
    // Nothing was applied, so nothing may point at the copy of the logo.
    if (stored) {
      await deps.storage
        .delete(stored.key)
        .catch((failure: unknown) =>
          deps.logger.warn(
            { err: failure, key: stored.key },
            "could not remove an unused logo copy",
          ),
        );
    }
    // Someone else saved the skill file's next version at the same moment.
    if (isPrismaError(error, "P2002")) {
      throw conflict("The skill file changed while this was applied. Try again.");
    }
    throw error;
  }
  await entityUpdated(deps, "clientProfile", { id: proposalId, clientId });
  return { ...toBrandKitDto(applied), ...(notice ? { notice } : {}) };
}

/** Sets a READY (or FAILED) proposal aside. Dismissing one already dismissed changes nothing. */
export async function dismissBrandKit(
  deps: Deps,
  clientId: string,
  proposalId: string,
): Promise<BrandKitProposalDto> {
  const row = await deps.prisma.$transaction(async (tx) => {
    await requireEditableClient(tx, clientId);
    const proposal = await loadProposal(tx, clientId, proposalId);
    if (proposal.status === "DISMISSED") return proposal;
    if (proposal.status !== "READY" && proposal.status !== "FAILED") {
      throw conflict(NOT_READY[proposal.status] ?? "Not ready");
    }
    const { count } = await tx.brandKitProposal.updateMany({
      where: { id: proposal.id, status: { in: ["READY", "FAILED"] } },
      data: { status: "DISMISSED" },
    });
    if (count === 0) throw conflict("This proposal just changed. Reload to see it.");
    return loadProposal(tx, clientId, proposalId);
  });
  await entityUpdated(deps, "clientProfile", { id: proposalId, clientId });
  return toBrandKitDto(row);
}
