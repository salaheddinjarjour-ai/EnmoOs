import { randomUUID } from "node:crypto";
import type { Prisma } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  ReportData,
  type CreateReportRequest,
  type PublicReportResponse,
  type ReportDto,
  type ReportListQuery,
  type UpdateReportRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { JOB, jobIds } from "../jobs/queues";
import { calendarDay } from "../lib/clock";
import { conflict, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { dateFromIsoDate, isoDate } from "../orchestrator/context";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { isPrismaError } from "./clients";
import { readerLanguage } from "./reader-language";
import { activeClient, type ResultsClient } from "./results";
import { emptyReportNumbers, reportTitle } from "./results-model";
import { invalidShareLink, resolveShareLink } from "./share-links";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * Client reports, the team's side and the page a client opens (Phase 2, unit E; docs/PHASE_2_PLAN.md).
 * A report is one client's period (whole days in its time zone), unique per client and period:
 * asking for it again refreshes the draft and never touches one already sent. report.build
 * (report-build.ts) fills in the numbers and the Analyst's summary; a person edits the summary,
 * marks the report ready and makes a link for it (ShareLinkPanel, kind REPORT). The link shows
 * only a ready or sent report, and only the client's own numbers and the approved text.
 */

const REPORT_INCLUDE = {
  client: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} as const satisfies Prisma.ClientReportInclude;

type ReportRow = Prisma.ClientReportGetPayload<{ include: typeof REPORT_INCLUDE }>;

export function reportDataOf(row: Pick<ReportRow, "id" | "data">): ReportData {
  return parseStored(ReportData, row.data, `ClientReport ${row.id}.data`);
}

/** Names the next build of a report (ReportData.buildId). */
export function newBuildId(): string {
  return randomUUID();
}

/** A report's data to store; Prisma wants JSON, which a ReportData is. */
export function reportDataJson(data: ReportData): Prisma.InputJsonObject {
  return data;
}

export function toReportDto(row: ReportRow): ReportDto {
  return {
    id: row.id,
    client: row.client,
    periodStart: isoDate(row.periodStart),
    periodEnd: isoDate(row.periodEnd),
    title: row.title,
    status: row.status,
    summary: row.summary,
    data: reportDataOf(row),
    createdBy: row.createdBy,
    sentAt: row.sentAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Newest period first. Archived clients' reports are left out, as their other work is. */
export async function listReports(
  deps: Pick<Deps, "prisma" | "config">,
  query: ReportListQuery,
  viewer: Viewer = ANYONE,
): Promise<ReportDto[]> {
  const rows = await deps.prisma.clientReport.findMany({
    where: withinScope(viewer, {
      client: { archivedAt: null },
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.status ? { status: query.status } : {}),
    } satisfies Prisma.ClientReportWhereInput),
    include: REPORT_INCLUDE,
    orderBy: [{ periodEnd: "desc" }, { periodStart: "desc" }, { id: "asc" }],
    // Each row carries its whole data snapshot: without a limit a year of drafts is one huge reply.
    take: 200,
  });
  return rows.map(toReportDto);
}

async function reportRow(deps: Pick<Deps, "prisma" | "config">, id: string): Promise<ReportRow> {
  const row = await deps.prisma.clientReport.findFirst({
    where: { id, client: { archivedAt: null } },
    include: REPORT_INCLUDE,
  });
  if (!row) throw notFound("Report");
  return row;
}

export async function getReport(
  deps: Pick<Deps, "prisma" | "config">,
  id: string,
): Promise<ReportDto> {
  return toReportDto(await reportRow(deps, id));
}

/* ─── building ──────────────────────────────────────────────────────────────────────────────── */

/** Queues the build of a report; `requeue` makes it a new job when one was queued before. */
export async function queueReportBuild(
  deps: Pick<Deps, "queues">,
  reportId: string,
  requeue: string | null = null,
): Promise<void> {
  const data = { reportId };
  await deps.queues.add(JOB.reportBuild, data, { jobId: jobIds.reportBuild(data, requeue) });
}

export interface ReportPeriod {
  periodStart: string;
  periodEnd: string;
}

/**
 * The report of the client's period: the one stored, else a new draft with its numbers still to
 * be built. `fresh` says which; two requests racing for the same period get the same row.
 */
export async function claimReport(
  deps: Pick<Deps, "prisma" | "config">,
  client: ResultsClient,
  period: ReportPeriod,
  createdById: string | null,
): Promise<{ row: ReportRow; fresh: boolean }> {
  const where = {
    clientId_periodStart_periodEnd: {
      clientId: client.id,
      periodStart: dateFromIsoDate(period.periodStart),
      periodEnd: dateFromIsoDate(period.periodEnd),
    },
  };
  const existing = await deps.prisma.clientReport.findUnique({ where, include: REPORT_INCLUDE });
  if (existing) return { row: existing, fresh: false };
  try {
    const row = await deps.prisma.clientReport.create({
      data: {
        clientId: client.id,
        periodStart: where.clientId_periodStart_periodEnd.periodStart,
        periodEnd: where.clientId_periodStart_periodEnd.periodEnd,
        title: reportTitle(
          period.periodStart,
          period.periodEnd,
          await readerLanguage(deps.prisma, { campaignId: null, readerId: createdById }),
        ),
        createdById,
        data: reportDataJson({
          ...emptyReportNumbers(client.timezone),
          state: "QUEUED",
          error: null,
          builtAt: null,
          buildId: newBuildId(),
        }),
      },
      include: REPORT_INCLUDE,
    });
    return { row, fresh: true };
  } catch (error) {
    if (!isPrismaError(error, "P2002")) throw error;
    const raced = await deps.prisma.clientReport.findUnique({ where, include: REPORT_INCLUDE });
    if (!raced) throw error;
    return { row: raced, fresh: false };
  }
}

/**
 * POST /v1/reports. Makes the draft for the period (or refreshes the one there, back to a draft
 * with its numbers and summary rebuilt) and queues report.build. A report already sent stays as
 * it went out.
 */
export async function requestReport(
  deps: Deps,
  user: ServiceUser,
  body: CreateReportRequest,
): Promise<ReportDto> {
  const client = await activeClient(deps, body.clientId);
  const now = deps.clock.now();
  if (body.periodEnd > calendarDay(now, client.timezone)) {
    throw unprocessable(
      "A report covers days that have already happened. Pick an earlier end date.",
    );
  }
  const claimed = await claimReport(deps, client, body, user.id);
  const { fresh } = claimed;
  let row = claimed.row;
  if (!fresh) {
    if (row.status === "SENT") {
      throw conflict("This period's report was already sent, so it is not rebuilt.");
    }
    row = await deps.prisma.clientReport.update({
      where: { id: row.id },
      data: {
        status: "DRAFT",
        // A new build id: a build already under way for this report no longer lands.
        data: reportDataJson({
          ...reportDataOf(row),
          state: "QUEUED",
          error: null,
          buildId: newBuildId(),
        }),
      },
      include: REPORT_INCLUDE,
    });
  }
  await queueReportBuild(deps, row.id, fresh ? null : `again-${now.getTime()}`);
  await entityUpdated(deps, "report", { id: row.id, clientId: row.clientId });
  return toReportDto(row);
}

/* ─── editing ───────────────────────────────────────────────────────────────────────────────── */

/**
 * PATCH /v1/reports/:id. The title and summary are edited while the report is a draft or ready;
 * ready needs the numbers built and a summary, sent needs ready first and is final.
 */
export async function updateReport(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: UpdateReportRequest,
): Promise<ReportDto> {
  const row = await reportRow(deps, id);
  if (row.status === "SENT") throw conflict("This report was sent and can't be changed.");

  const summary = body.summary ?? row.summary;
  const status = body.status ?? row.status;
  if (status !== "DRAFT") {
    if (reportDataOf(row).state !== "BUILT") {
      throw conflict("The numbers aren't built yet. Wait for the build, or build it again.");
    }
    if (!summary.trim()) throw conflict("Write the summary before marking the report ready.");
  }
  if (status === "SENT" && row.status !== "READY") {
    throw conflict("Mark the report ready before marking it sent.");
  }

  const now = deps.clock.now();
  const updated = await deps.prisma.$transaction(async (tx) => {
    // A build or a teammate's send may have landed since the read: nothing sent is rewritten.
    // Ready or sent only on built numbers: a build asked for since the read puts it back to QUEUED.
    const changed = await tx.clientReport.updateMany({
      where: {
        id,
        status: { not: "SENT" },
        ...(status === "DRAFT" ? {} : { data: { path: ["state"], equals: "BUILT" } }),
      },
      data: {
        ...(body.title === undefined ? {} : { title: body.title }),
        ...(body.summary === undefined ? {} : { summary: body.summary }),
        status,
        ...(status === "SENT" ? { sentAt: now } : {}),
      },
    });
    if (changed.count === 0) {
      throw conflict(
        status === "DRAFT"
          ? "This report was sent and can't be changed."
          : "This report was sent or is being built again, so it can't be changed now.",
      );
    }
    if (status === "SENT") {
      await recordAudit(tx, {
        actorId: user.id,
        action: AUDIT_ACTIONS.reportSend,
        entityType: AUDIT_ENTITY.report,
        entityId: id,
        ip: user.ip,
        data: { clientId: row.clientId, periodStart: isoDate(row.periodStart) },
      });
    }
    return tx.clientReport.findUniqueOrThrow({ where: { id }, include: REPORT_INCLUDE });
  });
  await entityUpdated(deps, "report", { id, clientId: updated.clientId });
  return toReportDto(updated);
}

/* ─── the client's page ─────────────────────────────────────────────────────────────────────── */

/**
 * GET /public/report/:token. A draft, or one whose numbers aren't built, is not the client's to
 * see yet: it gets the same "no longer valid" answer as a revoked link. Only the client's numbers
 * and the approved text leave: no ids, no costs, no agent, no teammate, no other client.
 */
export async function getPublicReport(
  deps: Pick<Deps, "prisma" | "clock">,
  token: string,
): Promise<PublicReportResponse> {
  const link = await resolveShareLink(deps, token, "REPORT", { countOpen: true });
  const row = link.reportId
    ? await deps.prisma.clientReport.findUnique({
        where: { id: link.reportId },
        select: {
          id: true,
          clientId: true,
          title: true,
          periodStart: true,
          periodEnd: true,
          status: true,
          summary: true,
          data: true,
        },
      })
    : null;
  if (!row || row.clientId !== link.clientId || row.status === "DRAFT") throw invalidShareLink();
  const data = reportDataOf(row);
  if (data.state !== "BUILT") throw invalidShareLink();
  return {
    header: link.header,
    report: {
      title: row.title,
      periodStart: isoDate(row.periodStart),
      periodEnd: isoDate(row.periodEnd),
      summary: row.summary,
      timezone: data.timezone,
      totals: data.totals,
      byPlatform: data.byPlatform,
      byType: data.byType,
      topPosts: data.topPosts,
    },
  };
}
