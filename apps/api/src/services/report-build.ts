import { AgentEscalation, BudgetExceeded } from "@enmo/agents";
import type { ReportInput, ReportNumbers } from "@enmo/shared";
import type { Deps } from "../deps";
import type { RunAttempt } from "../jobs/types";
import { calendarDay } from "../lib/clock";
import { localWeekRange } from "../learning/features";
import { isoDate } from "../orchestrator/context";
import { runAgentFor } from "../orchestrator/agent-run";
import { entityUpdated } from "../realtime/entity";
import { claimReport, queueReportBuild, reportDataJson, reportDataOf } from "./reports";
import { inclusiveDays, resultsFor, type ResultsClient } from "./results";
import { previousMonth, reportNumbersOf } from "./results-model";

/*
 * report.build and tick.reports (Phase 2, unit E). The build snapshots a period's numbers
 * (ReportData) and has ANALYST.report write the summary. A period with nothing measured gets a
 * plain sentence instead of a model call. A refresh never rewrites a report already sent.
 * tick.reports (daily) makes last month's draft for every active client that published in it,
 * once: the report's unique period is what makes "once" hold however often it runs.
 */

export const BUDGET_SPENT_NOTE =
  "Today's agent budget is spent, so the summary wasn't written. Build the report again after midnight UTC, or write the summary yourself.";
export const SUMMARY_FAILED_NOTE =
  "The Analyst couldn't write a summary that passed its checks. Build the report again, or write the summary yourself.";
export const BUILD_FAILED_NOTE = "The report couldn't be built. Try again in a moment.";

/** The summary of a period with nothing measured: said plainly, not asked of a model. */
export function unmeasuredSummary(
  clientName: string,
  period: { periodStart: string; periodEnd: string },
  numbers: ReportNumbers,
): string {
  const { posts, variants } = numbers.totals;
  const days = `between ${period.periodStart} and ${period.periodEnd}`;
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
): Promise<Written> {
  if (numbers.totals.measured === 0) {
    return {
      summary: unmeasuredSummary(client.name, period, numbers),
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
    const { output } = await runAgentFor(deps, "ANALYST.report", input, {
      taskId: null,
      campaignId: null,
      clientId: client.id,
    });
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

/** Marks the report's build as failed (nothing sent is touched) and tells open screens. */
async function markFailed(deps: Deps, reportId: string, clientId: string): Promise<void> {
  const row = await deps.prisma.clientReport.findUnique({
    where: { id: reportId },
    select: { id: true, data: true, status: true },
  });
  if (!row || row.status === "SENT") return;
  await deps.prisma.clientReport.updateMany({
    where: { id: reportId, status: { not: "SENT" } },
    data: {
      data: reportDataJson({ ...reportDataOf(row), state: "FAILED", error: BUILD_FAILED_NOTE }),
    },
  });
  await entityUpdated(deps, "report", { id: reportId, clientId });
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

  const { client } = row;
  const period = { periodStart: isoDate(row.periodStart), periodEnd: isoDate(row.periodEnd) };
  try {
    const results = await resultsFor(deps, client, period.periodStart, period.periodEnd);
    const numbers = reportNumbersOf(client.timezone, results.posts, results);
    const written = await writeSummary(deps, client, period, numbers);
    const stored = await deps.prisma.clientReport.updateMany({
      where: { id: reportId, status: { not: "SENT" } },
      data: {
        summary: written.summary,
        agentRunId: written.agentRunId,
        data: reportDataJson({
          ...numbers,
          state: "BUILT",
          error: written.error,
          builtAt: deps.clock.now().toISOString(),
        }),
      },
    });
    await entityUpdated(deps, "report", { id: reportId, clientId: client.id });
    return {
      built: stored.count > 0,
      measured: numbers.totals.measured,
      summaryWritten: written.error === null,
    };
  } catch (error) {
    // BullMQ tries again; only the last attempt shows the team a failure.
    if (attempt.isLast) await markFailed(deps, reportId, client.id);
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
