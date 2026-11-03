import type { AccountBaseline } from "@enmo/db";
import { AgentEscalation, BudgetExceeded, analystWeekly } from "@enmo/agents";
import {
  ANALYST_LIMITS,
  BaselineSource,
  addIsoDays,
  weekStartOf,
  type AnalystBaseline,
  type AnalystInput,
  type AnalystOutput,
  type AnalystPost,
  type AnalyzeClientBody,
  type AnalyzeClientResponse,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { JOB, enqueueAnalystClient, jobIds, type AnalystClientJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { MINUTE_MS } from "../lib/clock";
import { notFound } from "../lib/errors";
import { afterCommit } from "../orchestrator/after-commit";
import { runAgentFor } from "../orchestrator/agent-run";
import { dateFromIsoDate } from "../orchestrator/context";
import { EventBatch } from "../orchestrator/events";
import type { ServiceUser } from "../services/actor";
import { recordAudit } from "../services/audit";
import { appendAnalystLearnings } from "../services/client-skill";
import { failureDetail, noteAnalystFailure, resolveAnalystFailure } from "./analyst-failures";
import {
  AnalystReportStats,
  announceReport,
  appliedLearningsOf,
  measureLearnings,
  priorLearningsFor,
  reportStats,
  storeReport,
} from "./analyst-report";
import { refreshBaselines } from "./baseline";
import {
  buildFeatureTable,
  analysisRange,
  postCountOf,
  type FeatureTableClient,
  type LocalRange,
} from "./features";
import { captureDueMetrics } from "./metrics";
import { rescoreClient } from "./scoring";
import { measuredJobs } from "./measured";

/*
 * The weekly Analyst (DESIGN §F "Weekly Analyst"). Every ANALYST_CRON (Mondays 06:00 UTC)
 * tick.analyst queues an analyst.client job per active client for its last full week;
 * POST /v1/clients/:id/analyze (analyst.run, MANAGER+) asks for one on demand. For one client and
 * week it:
 *   1. pulls any overdue metrics (metrics.ts captureDueMetrics),
 *   2. refreshes baselines and scores (baseline.ts refreshBaselines, scoring.ts rescoreClient),
 *   3. builds the feature table (features.ts buildFeatureTable),
 *   4. calls ANALYST.weekly (skipped below ANALYST_LIMITS.minScoredPosts scored posts),
 *   5. recomputes each learning's lift from its evidence (computeLift; a learning whose lift can't
 *      be computed, or that the scores don't back, is dropped) and stores the AnalystReport (unique
 *      per client and week) with its LearningLogs (direction and threshold included;
 *      analyst-report.ts),
 *   6. emits learning.created for each new learning, and the Analyst signs a note in the threads
 *      of the campaigns it read.
 * Steps 1–2 run even when the week turns out to have too little to read. Running a week again
 * replaces its report and the learnings no Strategist has applied yet. The run for the latest full
 * week first completes the week before when that week's report left out variants scored since
 * (weekToComplete): posts that went out Friday to Sunday, or a week whose analysis failed. A week
 * whose analysis escalated or ran out of retries stays an open alert until a run of it finishes
 * (analyst-failures.ts).
 */

/** What one tick.analyst pass did. */
export interface AnalystTickReport {
  /** analyst.client jobs queued, one per active client. */
  queued: number;
}

/** A job queued after the daily token budget ran out waits this long past UTC midnight. */
const BUDGET_RESUME_MARGIN_MS = 5 * MINUTE_MS;

/**
 * The week (its client-local Monday, YYYY-MM-DD) the Analyst reads at `now`: the full week before
 * the one `now` falls in, in the client's time zone.
 */
export function analysisWeekOf(now: Date, timezone: string): string {
  return addIsoDays(weekStartOf(now, timezone), -7);
}

/** The Monday on or before `date` (YYYY-MM-DD): the week an on-demand request names. */
export function mondayOf(date: string): string {
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return addIsoDays(date, -((weekday + 6) % 7));
}

/** tick.analyst: an analyst.client job per active client for the week analysisWeekOf names. */
export async function analystTick(deps: Deps): Promise<AnalystTickReport> {
  const now = deps.clock.now();
  const clients = await deps.prisma.client.findMany({
    where: { archivedAt: null },
    orderBy: { id: "asc" },
    select: { id: true, timezone: true },
  });
  for (const client of clients) {
    await enqueueAnalystClient(deps.queues, {
      clientId: client.id,
      weekOf: analysisWeekOf(now, client.timezone),
    });
  }
  return { queued: clients.length };
}

function outcome(
  job: AnalystClientJob,
  status: AnalyzeClientResponse["status"],
  reason: string | null,
): AnalyzeClientResponse {
  return { ...job, status, reportId: null, learningIds: [], reason };
}

function tooFew(count: number, weekOf: string, what: "went live" | "were scored"): string {
  const posts = `${count} post${count === 1 ? "" : "s"}`;
  return `Only ${posts} ${what} in the week of ${weekOf}; the Analyst needs at least ${ANALYST_LIMITS.minScoredPosts} scored posts.`;
}

/** Posts of the client with at least one variant published in `range`. */
function livePostCount(deps: Deps, clientId: string, range: LocalRange): Promise<number> {
  return deps.prisma.post.count({
    where: {
      clientId,
      variants: {
        some: {
          publishJob: {
            status: "PUBLISHED",
            ...measuredJobs(deps),
            publishedAt: { gte: range.start, lt: range.end },
          },
        },
      },
    },
  });
}

/** Why a week can't be analysed before any work is done; null when it can. */
async function precheck(
  deps: Deps,
  job: AnalystClientJob,
  timezone: string,
): Promise<string | null> {
  if (job.weekOf > weekStartOf(deps.clock.now(), timezone)) {
    return `The week of ${job.weekOf} hasn't started yet.`;
  }
  const range = analysisRange(job.weekOf, timezone, deps.config.ANALYST_LOOKBACK_DAYS);
  const live = await livePostCount(deps, job.clientId, range);
  return live < ANALYST_LIMITS.minScoredPosts ? tooFew(live, job.weekOf, "went live") : null;
}

/** The baselines the week's scores were measured against, for the platforms in the table. */
function baselinesOf(rows: readonly AccountBaseline[], posts: readonly AnalystPost[]) {
  const platforms = new Set(posts.map((row) => row.platform));
  return rows.flatMap((row): AnalystBaseline[] => {
    const source = BaselineSource.safeParse(row.source);
    return platforms.has(row.platform) && source.success
      ? [{ platform: row.platform, engagementRate: row.engagementRate, source: source.data }]
      : [];
  });
}

/** The AgentRun that produced the week's report (its successful attempt). */
async function analystRunId(deps: Deps, clientId: string, weekOf: string): Promise<string | null> {
  const run = await deps.prisma.agentRun.findFirst({
    where: {
      clientId,
      agent: "ANALYST",
      action: analystWeekly.action,
      outcome: "OK",
      inputSnapshot: { path: ["weekOf"], equals: weekOf },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  return run?.id ?? null;
}

/**
 * The daily token budget is spent: the week is queued again for after UTC midnight (a new job id
 * per day, so a second overrun defers again) and the team is told once per client and day.
 */
async function deferOnBudget(
  deps: Deps,
  job: AnalystClientJob,
  error: BudgetExceeded,
): Promise<AnalyzeClientResponse> {
  const resumeDay = addIsoDays(error.day, 1);
  const resumeAt = Date.parse(`${resumeDay}T00:00:00.000Z`) + BUDGET_RESUME_MARGIN_MS;
  await deps.queues.add(JOB.analystClient, job, {
    jobId: jobIds.analystClient(job, `budget-${resumeDay}`),
    delayMs: Math.max(0, resumeAt - deps.clock.now().getTime()),
  });
  const reason = `The daily token budget is spent (${error.used.toLocaleString("en-US")}/${error.cap.toLocaleString("en-US")} tokens on ${error.day}); the Analyst reads the week of ${job.weekOf} after UTC midnight.`;
  await afterCommit(deps, "announcing the deferred Analyst run", () =>
    new EventBatch()
      .alert({
        kind: "budget",
        entityType: "Client",
        entityId: job.clientId,
        message: reason,
        clientId: job.clientId,
        campaignId: null,
      })
      .publish(deps),
  );
  return outcome(job, "queued", reason);
}

/**
 * The Analyst couldn't produce a report the contract accepts: the week's failure is kept, so the
 * Command Center lists it until a run of the week finishes, and the team hears why now.
 */
async function escalate(
  deps: Deps,
  job: AnalystClientJob,
  error: AgentEscalation,
): Promise<AnalyzeClientResponse> {
  const detail = error.issues[0]?.message ?? error.message;
  const reason = `The Analyst couldn't write a valid report for the week of ${job.weekOf} (${error.reason}): ${detail} A manager can ask for the analysis again.`;
  deps.logger.warn(
    { clientId: job.clientId, weekOf: job.weekOf, reason: error.reason, issues: error.issues },
    "weekly analysis escalated",
  );
  await noteAnalystFailure(deps, {
    clientId: job.clientId,
    weekOf: job.weekOf,
    kind: "escalated",
    reason,
  });
  return outcome(job, "skipped", reason);
}

/**
 * analyst.client: steps 1–6 above for one client and week. "analyzed" with the report and its
 * learnings; "skipped" with the reason (an archived client, a week not started, too few scored
 * posts, an Analyst that escalated); "queued" when the token budget defers it to tomorrow.
 * Transport errors throw for BullMQ to retry; every step is safe to run again. Once the last try
 * has failed, the week's failure is kept for the Command Center's alerts (analyst-failures.ts).
 */
export async function runAnalyst(
  deps: Deps,
  job: AnalystClientJob,
  attempt: RunAttempt,
): Promise<AnalyzeClientResponse> {
  const client = await deps.prisma.client.findUnique({
    where: { id: job.clientId },
    select: { id: true, name: true, timezone: true, bannedWords: true, archivedAt: true },
  });
  if (!client || client.archivedAt) {
    return outcome(job, "skipped", "The client is archived or no longer exists.");
  }
  const reading: Reading = { weekOf: job.weekOf };
  try {
    return await analyzeJob(deps, client, job, reading);
  } catch (error) {
    if (attempt.isLast) {
      await noteAnalystFailure(deps, {
        clientId: client.id,
        weekOf: reading.weekOf,
        kind: "failed",
        reason: `The weekly analysis of the week of ${reading.weekOf} failed on every try (${failureDetail(error)}). A manager can ask for the analysis again.`,
      });
    }
    throw error;
  }
}

/**
 * The week a run is reading, so a failure is kept against that week: the job's own, or the week
 * before it while weekToComplete has the run complete that one first.
 */
interface Reading {
  weekOf: string;
}

async function analyzeJob(
  deps: Deps,
  client: AnalystSubject,
  job: AnalystClientJob,
  reading: Reading,
): Promise<AnalyzeClientResponse> {
  // Steps 1–2 whatever the week holds: they cost little when nothing is due, and a checkpoint
  // tick.metrics gave up on is left to this capture (metrics.ts), also for a client too quiet to
  // analyse.
  await captureDueMetrics(deps, client.id);
  const baselines = await refreshBaselines(deps, client.id);
  await rescoreClient(deps, client.id);

  const completes = await weekToComplete(deps, client, job.weekOf);
  const blocked = await precheck(deps, job, client.timezone);
  // The week before first, so this week's Analyst reads what it learned as prior learnings.
  if (completes) {
    reading.weekOf = completes;
    await analyzeWeek(deps, client, completes, baselines);
    reading.weekOf = job.weekOf;
  }
  if (blocked) {
    await resolveAnalystFailure(deps, client.id, job.weekOf);
    return outcome(job, "skipped", blocked);
  }
  return analyzeWeek(deps, client, job.weekOf, baselines);
}

/** Scored variants of the client published in the client-local week of `weekOf`. */
function scoredVariantCount(
  deps: Deps,
  client: FeatureTableClient,
  weekOf: string,
): Promise<number> {
  const range = analysisRange(weekOf, client.timezone, deps.config.ANALYST_LOOKBACK_DAYS);
  return deps.prisma.postVariant.count({
    where: {
      score: { not: null },
      engagementRate: { not: null },
      post: { clientId: client.id },
      publishJob: {
        status: "PUBLISHED",
        ...measuredJobs(deps),
        publishedAt: { gte: range.start, lt: range.end },
      },
    },
  });
}

/**
 * The week before `weekOf` when the run for `weekOf` should complete it, else null. A post that
 * goes out late in a week (Friday to Sunday, client-local) has no 72h score yet at the Monday tick
 * that reads that week, so its report leaves it out; a week whose posts all went out late has no
 * report at all. The run for the latest full week (the Monday tick's, or Run analysis now's) reads
 * the week before again when more of its variants are scored now than its report counted: once,
 * since the new report counts them. An older week is left to a manager naming it.
 */
async function weekToComplete(
  deps: Deps,
  client: FeatureTableClient,
  weekOf: string,
): Promise<string | null> {
  if (weekOf !== analysisWeekOf(deps.clock.now(), client.timezone)) return null;
  const before = addIsoDays(weekOf, -7);
  const scored = await scoredVariantCount(deps, client, before);
  if (scored < ANALYST_LIMITS.minScoredPosts) return null;
  const report = await deps.prisma.analystReport.findUnique({
    where: { clientId_weekOf: { clientId: client.id, weekOf: dateFromIsoDate(before) } },
    select: { stats: true },
  });
  const counted = report
    ? (AnalystReportStats.safeParse(report.stats).data?.scoredVariants ?? 0)
    : 0;
  return scored > counted ? before : null;
}

/** The client as the Analyst reads it. */
export interface AnalystSubject {
  id: string;
  name: string;
  timezone: string;
  bannedWords: string[];
}

/**
 * Steps 3–6 for one client and week, once its metrics, baselines and scores are current:
 * `baselines` are the rows the scores were just measured against.
 */
export async function analyzeWeek(
  deps: Deps,
  client: AnalystSubject,
  weekOf: string,
  baselines: readonly AccountBaseline[],
): Promise<AnalyzeClientResponse> {
  const job: AnalystClientJob = { clientId: client.id, weekOf };
  const posts = await buildFeatureTable(deps, client, job.weekOf);
  const scored = postCountOf(posts);
  if (scored < ANALYST_LIMITS.minScoredPosts) {
    await resolveAnalystFailure(deps, client.id, job.weekOf);
    return outcome(job, "skipped", tooFew(scored, job.weekOf, "were scored"));
  }

  const input: AnalystInput = {
    client: {
      id: client.id,
      name: client.name,
      timezone: client.timezone,
      bannedWords: client.bannedWords,
    },
    weekOf: job.weekOf,
    baselines: baselinesOf(baselines, posts),
    posts,
    priorLearnings: await priorLearningsFor(
      deps.prisma,
      client.id,
      job.weekOf,
      ANALYST_LIMITS.priorLearningsMax,
    ),
  };

  let output: AnalystOutput;
  try {
    ({ output } = await runAgentFor(deps, "ANALYST.weekly", input, {
      taskId: null,
      campaignId: null,
      clientId: client.id,
    }));
  } catch (error) {
    if (error instanceof BudgetExceeded) return deferOnBudget(deps, job, error);
    if (error instanceof AgentEscalation) return escalate(deps, job, error);
    throw error;
  }

  const { kept: learnings, dropped } = measureLearnings(
    posts,
    output.learnings,
    await appliedLearningsOf(deps.prisma, client.id),
  );
  if (dropped.length > 0) {
    deps.logger.warn(
      {
        clientId: client.id,
        weekOf: job.weekOf,
        dropped: dropped.map(({ learning, computedLift, reason }) => ({
          takeaway: learning.takeaway,
          claimedLift: learning.claimedLift,
          computedLift,
          reason,
        })),
      },
      "weekly analysis: learnings the scores don't back, or already applied, were left out",
    );
  }
  const stats = reportStats(
    input,
    output.learnings.length,
    learnings.length,
    analystWeekly.promptVersion,
  );
  const stored = await storeReport(deps, {
    clientId: client.id,
    weekOf: job.weekOf,
    output,
    learnings,
    stats,
    agentRunId: await analystRunId(deps, client.id, job.weekOf),
  });
  // What the scores backed goes into the client's skill file, where every agent reads it.
  await appendAnalystLearnings(deps, client.id, {
    clientName: client.name,
    weekOf: job.weekOf,
    takeaways: learnings.map((learning) => learning.takeaway),
  });
  await afterCommit(deps, "announcing the Analyst's report", () =>
    announceReport(deps, {
      clientId: client.id,
      weekOf: job.weekOf,
      posts,
      stats,
      learnings,
      stored,
    }),
  );
  deps.logger.info(
    { clientId: client.id, weekOf: job.weekOf, learnings: stored.learnings.length },
    "weekly analysis stored",
  );
  return {
    ...job,
    status: "analyzed",
    reportId: stored.reportId,
    learningIds: stored.learnings.map((learning) => learning.id),
    reason: null,
  };
}

/**
 * POST /v1/clients/:id/analyze: the Analyst for one client now, for the week `body.weekOf` falls
 * in (its Monday) or the week analysisWeekOf names. A week that hasn't started, or in which too
 * few posts went live, is answered at once as "skipped", unless the run would still complete the
 * week before (weekToComplete), as the Monday tick's does; otherwise the run is queued (a new job
 * each time a teammate asks, so a week can be read again once more of its posts are scored).
 * NOT_FOUND for an unknown or archived client.
 */
export async function analyzeClient(
  deps: Deps,
  user: ServiceUser,
  clientId: string,
  body: AnalyzeClientBody,
): Promise<AnalyzeClientResponse> {
  const client = await deps.prisma.client.findFirst({
    where: { id: clientId, archivedAt: null },
    select: { id: true, timezone: true },
  });
  if (!client) throw notFound("Client");
  const now = deps.clock.now();
  const job: AnalystClientJob = {
    clientId: client.id,
    weekOf: body.weekOf ? mondayOf(body.weekOf) : analysisWeekOf(now, client.timezone),
  };
  const blocked = await precheck(deps, job, client.timezone);
  const completes = blocked ? await weekToComplete(deps, client, job.weekOf) : null;
  if (blocked && !completes) return outcome(job, "skipped", blocked);

  await enqueueAnalystClient(deps.queues, job, { requeue: `run-${now.getTime()}` });
  await recordAudit(deps.prisma, {
    actorId: user.id,
    ip: user.ip,
    action: "analyst.run",
    entityType: "Client",
    entityId: client.id,
    data: { weekOf: job.weekOf },
  });
  return outcome(
    job,
    "queued",
    completes
      ? `${blocked} The Analyst reads the week of ${completes} again, with the posts scored since its report.`
      : null,
  );
}
