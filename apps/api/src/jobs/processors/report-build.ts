import { buildReport } from "../../services/report-build";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * report.build (agents queue, Phase 2 unit E). Parses ReportBuildJob; for that report: the
 * period's numbers (ReportData) and ANALYST.report's summary, stored on the draft. A report
 * already sent is left as it went out (services/report-build.ts).
 */
export const reportBuildProcessor: JobProcessor = (job, deps) =>
  buildReport(deps, parseJobData(JOB.reportBuild, job.data).reportId, runAttempt(job));
