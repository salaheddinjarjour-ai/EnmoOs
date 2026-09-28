import { analystTick } from "../../learning/analyst";
import type { JobProcessor } from "../types";

/**
 * tick.analyst, on ANALYST_CRON (Mondays 06:00 UTC, DESIGN §D): an analyst.client job per active
 * client for its last full client-local week.
 */
export const tickAnalystProcessor: JobProcessor = (_job, deps) => analystTick(deps);
