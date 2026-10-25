import { reportsTick } from "../../services/report-build";
import type { JobProcessor } from "../types";

/**
 * tick.reports (daily, Phase 2 unit E): last month's report, as a draft with a report.build
 * queued, for every active client that published in it and has none yet.
 */
export const tickReportsProcessor: JobProcessor = (_job, deps) => reportsTick(deps);
