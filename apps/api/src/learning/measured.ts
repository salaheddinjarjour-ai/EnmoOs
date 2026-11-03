import type { Deps } from "../deps";

/*
 * What counts as a result. A dry-run post was never published, and its metrics are SyntheticMetrics,
 * so where a person or an agent reads performance (alerts, Results, reports, the growth chart, the
 * Analyst), a production server only counts jobs that really went out (Config.SHOW_SIMULATED_RESULTS).
 */
export function measuredJobs(deps: Pick<Deps, "config">): { dryRun?: false } {
  return deps.config.SHOW_SIMULATED_RESULTS ? {} : { dryRun: false };
}

/**
 * The stored baselines a person may read, as a filter on (clientId, platform). A dry-run client's
 * baseline is SyntheticMetrics' simulated account, recorded as "platform history": on a production
 * server it stays hidden until something on that account really went out. The rows stay, because a
 * dry-run score still traces back to them.
 */
export async function readableBaselines(
  deps: Pick<Deps, "prisma" | "config">,
  clientIds?: readonly string[],
): Promise<(clientId: string, platform: string) => boolean> {
  if (deps.config.SHOW_SIMULATED_RESULTS) return () => true;
  const jobs = await deps.prisma.publishJob.findMany({
    where: {
      status: "PUBLISHED",
      dryRun: false,
      ...(clientIds ? { variant: { post: { clientId: { in: [...clientIds] } } } } : {}),
    },
    select: { platform: true, variant: { select: { post: { select: { clientId: true } } } } },
  });
  const real = new Set(jobs.map((job) => `${job.variant.post.clientId}:${job.platform}`));
  return (clientId, platform) => real.has(`${clientId}:${platform}`);
}
