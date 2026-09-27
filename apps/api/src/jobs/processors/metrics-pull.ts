import { pullMetrics } from "../../learning/metrics";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * metrics.pull (ops queue, DESIGN §F "Metrics"). Parses MetricsPullJob; captures the variant's
 * metrics at `ageHours` through its MetricsProvider (live, or SyntheticMetrics for a dry run),
 * stores the PerformanceMetric once per checkpoint, and scores the variant at a scoring age
 * (learning/metrics.ts, learning/scoring.ts).
 */
export const metricsPullProcessor: JobProcessor = (job, deps) =>
  pullMetrics(deps, parseJobData(JOB.metricsPull, job.data), runAttempt(job));
