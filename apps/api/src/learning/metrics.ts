import type { Deps } from "../deps";
import type { MetricsPullJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";

/*
 * Metrics pull (DESIGN §F "Metrics"; Phase 6 unit U1). tick.metrics finds every PUBLISHED
 * variant due a capture checkpoint (dueCaptureAges over config.METRICS_CAPTURE_AGES and the
 * PerformanceMetric rows it already has, against deps.clock) and queues a metrics.pull for each;
 * metrics.pull asks the variant's MetricsProvider (deps.metricsProviders, from its PublishJob's
 * dryRun and account) for the numbers at that age, stores them as a PerformanceMetric (upsert on
 * [variantId, ageHours]; engagements, engagementRate and source from @enmo/shared metrics.ts), and
 * scores the variant (scoring.ts) when the age is one of scoringAgesFor.
 *
 * Phase 6 Step A stub: the signatures are final, U1 fills the bodies.
 */

/** What one tick.metrics pass did. */
export interface MetricsTickReport {
  /** metrics.pull jobs queued for checkpoints that came due. */
  queued: number;
  /** Checkpoints whose earlier capture failed for good, queued again with a requeue token. */
  requeued: number;
}

/** tick.metrics (hourly): a metrics.pull for every capture checkpoint that has come due. */
export function metricsTick(_deps: Deps): Promise<MetricsTickReport> {
  // Nothing is captured until U1 lands; the hourly tick stays quiet meanwhile.
  return Promise.resolve({ queued: 0, requeued: 0 });
}

/**
 * metrics.pull: captures one checkpoint of one variant, stores it, and scores the variant when the
 * checkpoint is a scoring one. Safe to run twice. A provider failure throws for BullMQ to retry;
 * on the last attempt the checkpoint is left for tick.metrics to queue again.
 */
export function pullMetrics(_deps: Deps, job: MetricsPullJob, _attempt: RunAttempt): Promise<void> {
  return Promise.reject(
    new Error(
      `pullMetrics (variant ${job.variantId}, ${job.ageHours}h) is not implemented yet (Phase 6 U1)`,
    ),
  );
}

/**
 * Captures, inline, every checkpoint of the client's published variants that is due by now and
 * not captured yet, scoring as it goes: the weekly Analyst's first step (DESIGN §F "Weekly
 * Analyst" 1), so its table never misses a number a late tick hasn't fetched. Returns how many
 * captures it stored.
 */
export function captureDueMetrics(_deps: Deps, clientId: string): Promise<number> {
  return Promise.reject(
    new Error(`captureDueMetrics (client ${clientId}) is not implemented yet (Phase 6 U1)`),
  );
}
