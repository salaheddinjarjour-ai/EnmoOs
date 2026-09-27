import type { Prisma } from "@enmo/db";
import { isMetricsError } from "@enmo/providers";
import { IG_STORY_CAPTURE_AGES, dueCaptureAges } from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../deps";
import {
  JOB,
  JOB_QUEUE,
  enqueueMetricsPull,
  jobIds,
  type MetricsPullJob,
  type RequeueToken,
} from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { DAY_MS, HOUR_MS } from "../lib/clock";
import { metricsProviderFor } from "./accounts";
import { captureCheckpoint, type CaptureOutcome } from "./capture";
import { clearMetricsFailure, noteMetricsFailure } from "./metrics-failures";
import { scoreVariant } from "./scoring";

/*
 * Metrics pull (DESIGN §F "Metrics"). tick.metrics finds every PUBLISHED variant due a capture
 * checkpoint (dueCaptureAges over config.METRICS_CAPTURE_AGES and the PerformanceMetric rows it
 * already has, against deps.clock) and queues a metrics.pull for each; metrics.pull captures the
 * checkpoint (capture.ts) and scores the variant (scoring.ts) when the age is one of
 * scoringAgesFor. The Analyst's captureDueMetrics does the same inline for one client.
 *
 * A checkpoint's job id is deterministic, and BullMQ keeps a failed one for a week (ignoring a
 * re-add), so a capture that failed for good is queued again under a requeue token: at most
 * CAPTURE_RETRY_TOKENS.length times, one per tick, after which it is left to the weekly Analyst's
 * inline capture. Checkpoints stop being looked for CAPTURE_GRACE_MS after the last one came due.
 * A read that fails for good is kept on its variant and alerted on (metrics-failures.ts).
 */

/** What one tick.metrics pass did. */
export interface MetricsTickReport {
  /** metrics.pull jobs queued for checkpoints that came due. */
  queued: number;
  /** Checkpoints whose earlier capture failed for good, queued again with a requeue token. */
  requeued: number;
}

/** How long after its last checkpoint came due a variant's missing captures are still taken. */
export const CAPTURE_GRACE_MS = 7 * DAY_MS;

/** The requeue tokens of a checkpoint's later tries, in order. */
export const CAPTURE_RETRY_TOKENS = [
  "retry1",
  "retry2",
  "retry3",
] as const satisfies readonly RequeueToken[];

/**
 * The publishedAt range whose variants may have a checkpoint due at `now`: from the oldest
 * checkpoint (plus the grace) back to the youngest (IG stories' 20h included).
 */
export function captureWindow(ages: readonly number[], now: Date): { from: Date; to: Date } {
  const all = [...ages, ...IG_STORY_CAPTURE_AGES];
  const oldest = Math.max(...all) * HOUR_MS + CAPTURE_GRACE_MS;
  const youngest = Math.min(...all) * HOUR_MS;
  return { from: new Date(now.getTime() - oldest), to: new Date(now.getTime() - youngest) };
}

/** BullMQ's state of a job id, or null when the queue holds no such job. */
export type CaptureJobState = string | null;

export type NextCaptureTry =
  | { kind: "queue"; requeue: RequeueToken | null }
  /** A try is waiting or running. */
  | { kind: "pending" }
  /** Every try failed (or ended without a capture). */
  | { kind: "exhausted" };

/**
 * The next try of a checkpoint, from its tries' states in order (the plain job id, then each
 * requeue token): the first one never queued, unless an earlier one is still pending.
 */
export async function nextCaptureTry(
  stateOf: (requeue: RequeueToken | null) => Promise<CaptureJobState>,
): Promise<NextCaptureTry> {
  for (const requeue of [null, ...CAPTURE_RETRY_TOKENS]) {
    const state = await stateOf(requeue);
    if (state === null) return { kind: "queue", requeue };
    if (state !== "failed" && state !== "completed") return { kind: "pending" };
  }
  return { kind: "exhausted" };
}

const PUBLISHED_SELECT = {
  variantId: true,
  platform: true,
  dryRun: true,
  socialAccountId: true,
  publishedAt: true,
  socialAccount: { select: { status: true } },
  variant: {
    select: { post: { select: { type: true } }, metrics: { select: { ageHours: true } } },
  },
} as const satisfies Prisma.PublishJobSelect;

type PublishedJob = Prisma.PublishJobGetPayload<{ select: typeof PUBLISHED_SELECT }>;

/** PUBLISHED jobs of active clients (of one, when given) that may have a checkpoint due. */
function publishedInWindow(deps: Deps, now: Date, clientId?: string): Promise<PublishedJob[]> {
  const window = captureWindow(deps.config.METRICS_CAPTURE_AGES, now);
  return deps.prisma.publishJob.findMany({
    where: {
      status: "PUBLISHED",
      publishedAt: { gte: window.from, lte: window.to },
      variant: { post: { client: { archivedAt: null }, ...(clientId ? { clientId } : {}) } },
    },
    select: PUBLISHED_SELECT,
    orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
  });
}

/**
 * The job's checkpoints due by `now` and not captured yet, oldest first. A live job whose
 * account left ACTIVE has none until someone reconnects it, and one that can't be measured at all
 * (metricsProviderFor) has none.
 */
function dueAges(deps: Deps, job: PublishedJob, now: Date): number[] {
  if (!job.publishedAt) return [];
  const provider = metricsProviderFor(deps, job.platform, {
    dryRun: job.dryRun,
    hasAccount: job.socialAccountId !== null,
  });
  if (!provider) return [];
  const live = provider.source !== "synthetic";
  if (live && job.socialAccount?.status !== "ACTIVE") return [];
  return dueCaptureAges(
    { platform: job.platform, postType: job.variant.post.type, publishedAt: job.publishedAt },
    now,
    job.variant.metrics.map((metric) => metric.ageHours),
    deps.config.METRICS_CAPTURE_AGES,
  );
}

async function captured(deps: Deps, { variantId, ageHours }: MetricsPullJob): Promise<boolean> {
  const row = await deps.prisma.performanceMetric.findUnique({
    where: { variantId_ageHours: { variantId, ageHours } },
    select: { id: true },
  });
  return row !== null;
}

/** tick.metrics (hourly): a metrics.pull for every capture checkpoint that has come due. */
export async function metricsTick(deps: Deps): Promise<MetricsTickReport> {
  const report: MetricsTickReport = { queued: 0, requeued: 0 };
  const now = deps.clock.now();
  const queue = deps.queues.queue(JOB_QUEUE[JOB.metricsPull]);
  const stateOf = async (id: string): Promise<CaptureJobState> => {
    const job = await queue.getJob(id);
    if (!job) return null;
    const state = await job.getState();
    return state === "unknown" ? null : state;
  };
  for (const job of await publishedInWindow(deps, now)) {
    for (const ageHours of dueAges(deps, job, now)) {
      const data: MetricsPullJob = { variantId: job.variantId, ageHours };
      const next = await nextCaptureTry((requeue) => stateOf(jobIds.metricsPull(data, requeue)));
      if (next.kind !== "queue") continue;
      // A try that finished after the captures were read above may have stored it after all.
      if (next.requeue && (await captured(deps, data))) continue;
      await enqueueMetricsPull(deps.queues, data, { requeue: next.requeue });
      if (next.requeue) report.requeued += 1;
      else report.queued += 1;
    }
  }
  return report;
}

async function captureAndScore(
  deps: Deps,
  variantId: string,
  ageHours: number,
): Promise<CaptureOutcome> {
  const { outcome, scoring } = await captureCheckpoint(deps, variantId, ageHours);
  if (outcome === "stored") await clearMetricsFailure(deps, variantId);
  // Also for a capture already stored: a run that stopped between storing and scoring is healed.
  if (scoring) await scoreVariant(deps, variantId, ageHours);
  return outcome;
}

/** A refusal no retry gets past: the platform won't give these numbers until someone acts. */
function refusal(error: unknown): boolean {
  return isMetricsError(error) && !error.retryable;
}

/**
 * metrics.pull: captures one checkpoint of one variant, stores it, and scores the variant when the
 * checkpoint is a scoring one. Safe to run twice. A provider failure throws for BullMQ to retry
 * (a refusal no retry gets past fails the job at once); after the last attempt the checkpoint is
 * left for tick.metrics to queue again. A refusal, or a failure on the last attempt, is kept on
 * the variant with an alert (metrics-failures.ts), since the post can't be scored without it.
 */
export async function pullMetrics(
  deps: Deps,
  job: MetricsPullJob,
  attempt: RunAttempt,
): Promise<void> {
  try {
    await captureAndScore(deps, job.variantId, job.ageHours);
  } catch (error) {
    const refused = refusal(error);
    if (refused || attempt.isLast) {
      await noteMetricsFailure(deps, job.variantId, error, attempt.isLast);
    }
    if (refused) throw new UnrecoverableError((error as Error).message);
    throw error;
  }
}

/**
 * Captures, inline, every checkpoint of the client's published variants that is due by now and
 * not captured yet, scoring as it goes: the weekly Analyst's first step (DESIGN §F "Weekly
 * Analyst" 1), so its table never misses a number a late tick hasn't fetched. A checkpoint that
 * can't be captured is logged and left for tick.metrics. Returns how many captures it stored.
 */
export async function captureDueMetrics(deps: Deps, clientId: string): Promise<number> {
  const now = deps.clock.now();
  let stored = 0;
  for (const job of await publishedInWindow(deps, now, clientId)) {
    for (const ageHours of dueAges(deps, job, now)) {
      try {
        if ((await captureAndScore(deps, job.variantId, ageHours)) === "stored") stored += 1;
      } catch (error) {
        deps.logger.warn(
          { err: error, variantId: job.variantId, ageHours },
          "could not capture a due metrics checkpoint; tick.metrics tries it again",
        );
        if (refusal(error)) await noteMetricsFailure(deps, job.variantId, error, false);
      }
    }
  }
  return stored;
}
