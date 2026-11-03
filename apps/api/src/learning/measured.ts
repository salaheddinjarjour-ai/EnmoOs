import { Prisma } from "@enmo/db";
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
 * The first time something on each account really went out, keyed `clientId:platform`. Before it,
 * a baseline can only be the simulated account's.
 */
export async function firstRealPublishes(
  deps: Pick<Deps, "prisma">,
  clientIds?: readonly string[],
): Promise<Map<string, Date>> {
  const rows = await deps.prisma.$queryRaw<{ clientId: string; platform: string; first: Date }[]>`
    SELECT p."clientId", j.platform::text AS platform, MIN(j."publishedAt") AS first
    FROM "PublishJob" j
    JOIN "PostVariant" v ON v.id = j."variantId"
    JOIN "Post" p ON p.id = v."postId"
    WHERE j.status = 'PUBLISHED' AND j."dryRun" = false AND j."publishedAt" IS NOT NULL
      ${clientIds ? Prisma.sql`AND p."clientId" IN (${Prisma.join([...clientIds])})` : Prisma.empty}
    GROUP BY p."clientId", j.platform`;
  return new Map(rows.map((row) => [`${row.clientId}:${row.platform}`, row.first]));
}

/**
 * The stored baselines a person may read, as a filter on (clientId, platform, computedAt). A
 * dry-run client's baseline is SyntheticMetrics' simulated account, recorded as "platform history":
 * on a production server a row only counts when it was computed after something on that account
 * really went out. The rows stay, because a dry-run score still traces back to them.
 */
export async function readableBaselines(
  deps: Pick<Deps, "prisma" | "config">,
  clientIds?: readonly string[],
): Promise<(clientId: string, platform: string, computedAt: Date) => boolean> {
  if (deps.config.SHOW_SIMULATED_RESULTS) return () => true;
  const first = await firstRealPublishes(deps, clientIds);
  return (clientId, platform, computedAt) => {
    const since = first.get(`${clientId}:${platform}`);
    return since !== undefined && computedAt >= since;
  };
}
