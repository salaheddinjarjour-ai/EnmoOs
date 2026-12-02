import { AgentEscalation, BudgetExceeded } from "@enmo/agents";
import type { AppLanguage, ReportInput, ReportNumbers } from "@enmo/shared";
import type { Deps } from "../deps";
import type { RunAttempt } from "../jobs/types";
import { calendarDay } from "../lib/clock";
import { localWeekRange } from "../learning/features";
import { isoDate } from "../orchestrator/context";
import { runAgentFor } from "../orchestrator/agent-run";
import { entityUpdated } from "../realtime/entity";
import { readerLanguage } from "./reader-language";
import { claimReport, queueReportBuild, reportDataJson, reportDataOf } from "./reports";
import { inclusiveDays, resultsFor, type ResultsClient } from "./results";
import { periodPhrase, previousMonth, reportNumbersOf } from "./results-model";
import { measuredJobs } from "../learning/measured";

/*
 * report.build and tick.reports (Phase 2, unit E). The build snapshots a period's numbers
 * (ReportData) and has ANALYST.report write the summary. A period with nothing measured gets a
 * plain sentence instead of a model call. A refresh never rewrites a report already sent.
 * Every build is asked for under a build id kept in the report's data (ReportData.buildId); the
 * job starts with the id it finds there and its final write lands only on a DRAFT that still waits
 * for that id. So a build overtaken by a newer request, or by a teammate marking the report ready,
 * writes nothing; and a summary a teammate edited while it ran is kept, with a note.
 * tick.reports (daily) makes last month's draft for every active client that published in it,
 * once: the report's unique period is what makes "once" hold however often it runs.
 */

const ARABIC_NUMBERS = new Intl.PluralRules("ar");

export const BUDGET_SPENT_NOTE =
  "Today's agent budget is spent, so the summary wasn't written. Build the report again after midnight UTC, or write the summary yourself.";
export const SUMMARY_FAILED_NOTE =
  "The Analyst couldn't write a summary that passed its checks. Build the report again, or write the summary yourself.";
export const BUILD_FAILED_NOTE = "The report couldn't be built. Try again in a moment.";
export const EDIT_KEPT_NOTE =
  "The numbers were refreshed, but the summary was edited while the report was being built, so your text was kept. Build the report again to replace it with a new draft.";

/** The summary of a period with nothing measured: said plainly, not asked of a model. */
export function unmeasuredSummary(
  clientName: string,
  period: { periodStart: string; periodEnd: string },
  numbers: ReportNumbers,
  language: AppLanguage = "en",
): string {
  const { posts, variants } = numbers.totals;
  const days = periodPhrase(period.periodStart, period.periodEnd, language);
  if (language === "ar") {
    if (variants === 0) return `لم يُنشر أي منشور لحساب ${clientName} ${days}.`;
    const published: Partial<Record<Intl.LDMLPluralRule, string>> = {
      one: "نُشر منشور واحد",
      two: "نُشر منشوران",
      few: `نُشرت ${posts} منشورات`,
      many: `نُشر ${posts} منشورًا`,
    };
    const what = published[ARABIC_NUMBERS.select(posts)] ?? `نُشر ${posts} منشور`;
    return `${what} لحساب ${clientName} ${days}. لم تُسجَّل النتائج بعد، لذلك لا توجد أرقام لعرضها.`;
  }
  if (variants === 0) return `${clientName} had no posts published ${days}.`;
  return `${posts === 1 ? "1 post was" : `${posts} posts were`} published for ${clientName} ${days}. Their results haven't been captured yet, so there are no figures to report.`;
}

async function agentRunIdOf(
  deps: Deps,
  clientId: string,
  period: { periodStart: string; periodEnd: string },
): Promise<string | null> {
  const run = await deps.prisma.agentRun.findFirst({
    where: {
      clientId,
      agent: "ANALYST",
      action: "report",
      outcome: "OK",
      AND: [
        { inputSnapshot: { path: ["periodStart"], equals: period.periodStart } },
        { inputSnapshot: { path: ["periodEnd"], equals: period.periodEnd } },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  return run?.id ?? null;
}

/** What the build ends with for the summary: the text, and why there is none. */
interface Written {
  summary: string;
  agentRunId: string | null;
  error: string | null;
}

async function writeSummary(
  deps: Deps,
  client: ResultsClient & { bannedWords: string[] },
  period: { periodStart: string; periodEnd: string },
  numbers: ReportNumbers,
  createdById: string | null,
): Promise<Written> {
  if (numbers.totals.measured === 0) {
    const language = await readerLanguage(deps.prisma, { campaignId: null, readerId: createdById });
    return {
      summary: unmeasuredSummary(client.name, period, numbers, language),
      agentRunId: null,
      error: null,
    };
  }
  const input: ReportInput = {
    client: {
      id: client.id,
      name: client.name,
      timezone: client.timezone,
      bannedWords: client.bannedWords,
    },
    ...period,
    ...numbers,
  };
  try {
    const { output } = await runAgentFor(
      deps,
      "ANALYST.report",
      input,
      { taskId: null, campaignId: null, clientId: client.id },
      { readerId: createdById },
    );
    return {
      summary: output.summary.trim(),
      agentRunId: await agentRunIdOf(deps, client.id, period),
      error: null,
    };
  } catch (error) {
    // The numbers are still worth keeping: the person writes the summary, or builds again.
    if (error instanceof BudgetExceeded) {
      return { summary: "", agentRunId: null, error: BUDGET_SPENT_NOTE };
    }
    if (error instanceof AgentEscalation) {
      return { summary: "", agentRunId: null, error: SUMMARY_FAILED_NOTE };
    }
    throw error;
  }
}

/**
 * Where a build may write: a DRAFT still waiting for the build id the job started with. A report
 * from before build ids (no id stored at all) takes any build, as it always did.
 */
function waitingFor(reportId: string, buildId: string | undefined) {
  return {
    id: reportId,
    status: "DRAFT" as const,
    ...(buildId === undefined ? {} : { data: { path: ["buildId"], equals: buildId } }),
  };
}

/**
 * Marks the report's build as failed (nothing sent is touched, nor a report another build has
 * taken over) and tells open screens.
 */
async function markFailed(
  deps: Deps,
  reportId: string,
  clientId: string,
  buildId: string | undefined,
): Promise<void> {
  const row = await deps.prisma.clientReport.findFirst({
    where: waitingFor(reportId, buildId),
    select: { id: true, data: true },
  });
  if (!row) return;
  const failed = await deps.prisma.clientReport.updateMany({
    where: waitingFor(reportId, buildId),
    data: {
      data: reportDataJson({
        ...reportDataOf(row),
        state: "FAILED",
        error: BUILD_FAILED_NOTE,
        buildId: null,
      }),
    },
  });
  if (failed.count > 0) await entityUpdated(deps, "report", { id: reportId, clientId });
}

/** report.build: reads the period's numbers, writes the summary and stores both on the report. */
export async function buildReport(deps: Deps, reportId: string, attempt: RunAttempt) {
  const row = await deps.prisma.clientReport.findUnique({
    where: { id: reportId },
    include: {
      client: {
        select: { id: true, name: true, timezone: true, bannedWords: true, archivedAt: true },
      },
    },
  });
  if (!row) return { skipped: "the report is gone" };
  if (row.status === "SENT") return { skipped: "the report was already sent" };
  if (row.client.archivedAt) return { skipped: "the client is archived" };
  const startedWith = reportDataOf(row).buildId;
  // Null: the build this job belongs to has landed (or failed) already, and none was asked for since.
  if (startedWith === null) return { skipped: "the report was already built" };

  const { client } = row;
  const period = { periodStart: isoDate(row.periodStart), periodEnd: isoDate(row.periodEnd) };
  try {
    const results = await resultsFor(deps, client, period.periodStart, period.periodEnd);
    const numbers = reportNumbersOf(client.timezone, results.posts, results);
    const written = await writeSummary(deps, client, period, numbers, row.createdById);
    const built = (error: string | null) =>
      reportDataJson({
        ...numbers,
        state: "BUILT",
        error,
        builtAt: deps.clock.now().toISOString(),
        buildId: null,
      });
    // The summary is replaced only if it is still the one the build started from.
    const whole = await deps.prisma.clientReport.updateMany({
      where: { ...waitingFor(reportId, startedWith), summary: row.summary },
      data: {
        summary: written.summary,
        agentRunId: written.agentRunId,
        data: built(written.error),
      },
    });
    let numbersOnly = { count: 0 };
    if (whole.count === 0) {
      // A teammate edited the summary meanwhile (or the report is no longer this build's): the
      // numbers land, the edit stays and the note says so; for a report no longer waiting for this
      // build nothing is written.
      numbersOnly = await deps.prisma.clientReport.updateMany({
        where: waitingFor(reportId, startedWith),
        data: { data: built(EDIT_KEPT_NOTE) },
      });
    }
    if (whole.count + numbersOnly.count > 0) {
      await entityUpdated(deps, "report", { id: reportId, clientId: client.id });
    }
    return {
      built: whole.count + numbersOnly.count > 0,
      measured: numbers.totals.measured,
      summaryWritten: whole.count > 0 && written.error === null,
    };
  } catch (error) {
    // BullMQ tries again; only the last attempt shows the team a failure.
    if (attempt.isLast) await markFailed(deps, reportId, client.id, startedWith);
    throw error;
  }
}

/** tick.reports: last month's draft for each active client that published in it and has none yet. */
export async function reportsTick(deps: Deps): Promise<{ created: number }> {
  const now = deps.clock.now();
  const clients = await deps.prisma.client.findMany({
    where: { archivedAt: null },
    orderBy: { id: "asc" },
    select: { id: true, name: true, timezone: true },
  });
  let created = 0;
  for (const client of clients) {
    const period = previousMonth(calendarDay(now, client.timezone));
    const range = localWeekRange(
      period.periodStart,
      client.timezone,
      inclusiveDays(period.periodStart, period.periodEnd),
    );
    const published = await deps.prisma.publishJob.count({
      where: {
        status: "PUBLISHED",
        ...measuredJobs(deps),
        publishedAt: { gte: range.start, lt: range.end },
        variant: { post: { clientId: client.id } },
      },
    });
    if (published === 0) continue;
    const { row, fresh } = await claimReport(deps, client, period, null);
    if (!fresh) continue;
    await queueReportBuild(deps, row.id);
    await entityUpdated(deps, "report", { id: row.id, clientId: client.id });
    created += 1;
  }
  return { created };
}
