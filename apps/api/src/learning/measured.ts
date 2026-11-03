import type { Deps } from "../deps";

/*
 * What counts as a result. A dry-run post was never published, and its metrics are SyntheticMetrics,
 * so where a person or an agent reads performance (alerts, Results, reports, the growth chart, the
 * Analyst), a production server only counts jobs that really went out (Config.SHOW_SIMULATED_RESULTS).
 */
export function measuredJobs(deps: Pick<Deps, "config">): { dryRun?: false } {
  return deps.config.SHOW_SIMULATED_RESULTS ? {} : { dryRun: false };
}
