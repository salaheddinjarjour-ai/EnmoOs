import type { DbClient, DbTransaction, Prisma } from "@enmo/db";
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

/**
 * Applies the parts of a READY proposal the person chose, as they edited them: the client's site,
 * logo (one the scan found), palette and fonts, voice, and a new skill file version. All of it
 * happens together or not at all, and leaves a brand_kit.apply row (plus the usual client.update
 * row when the client itself changed).
 */
export async function applyBrandKit(
  deps: Deps,
  clientId: string,
  proposalId: string,
  body: ApplyBrandKitRequest,
  actor: Actor,
): Promise<BrandKitProposalDto> {
  const now = deps.clock.now();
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
      if (body.logoUrl !== null) {
        data.logoUrl = body.logoUrl;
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
        data: { clientId, url: proposal.url, applied: chosen },
      });
      return loadProposal(tx, clientId, proposalId);
    });
  } catch (error) {
    // Someone else saved the skill file's next version at the same moment.
    if (isPrismaError(error, "P2002")) {
      throw conflict("The skill file changed while this was applied. Try again.");
    }
    throw error;
  }
  await entityUpdated(deps, "clientProfile", { id: proposalId, clientId });
  return toBrandKitDto(applied);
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
