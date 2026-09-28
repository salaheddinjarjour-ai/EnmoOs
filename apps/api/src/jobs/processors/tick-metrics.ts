import { metricsTick } from "../../learning/metrics";
import type { JobProcessor } from "../types";

/**
 * tick.metrics, hourly (DESIGN §D): every published variant due a capture checkpoint
 * (METRICS_CAPTURE_AGES after publishedAt; 20h for Instagram stories) gets a metrics.pull.
 */
export const tickMetricsProcessor: JobProcessor = (_job, deps) => metricsTick(deps);
