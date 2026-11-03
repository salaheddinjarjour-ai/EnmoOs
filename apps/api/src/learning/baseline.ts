import type { AccountBaseline } from "@enmo/db";
import type { AccountHistory, MetricsTargetMode } from "@enmo/providers";
import { Platform, chooseBaseline, type BaselineEvidence } from "@enmo/shared";
import type { Deps } from "../deps";
import { DAY_MS } from "../lib/clock";
import { activeAccountOf, publishesLive } from "../publishing/context";
import { metricsAccount, metricsProviderFor } from "./accounts";
import { firstRealPublishes, measuredJobs } from "./measured";

/*
 * Account baselines (DESIGN §F "Scoring"): the engagement rate an ordinary post of the client's
 * account earns on a platform, averaged over the trailing config.BASELINE_WINDOW_DAYS.
 * chooseBaseline (@enmo/shared metrics.ts) picks the source: the platform's own media history
 * (MetricsProvider.accountHistory, from the provider the client's posts there are measured with;
 * SyntheticMetrics reports the simulated account's organic rate, which keeps a dry-run client's
 * baseline steady from week to week), else ENMO's scored variants published in the window once
 * there are enough, else the default benchmark. Every refresh is stored as a new AccountBaseline
 * row, so a variant's score can always be traced to the baseline it was measured against.
 */

/** A stored baseline older than this is refreshed before a score is measured against it. */
export const BASELINE_MAX_AGE_MS = DAY_MS;

function windowStart(deps: Deps, now: Date): Date {
  return new Date(now.getTime() - deps.config.BASELINE_WINDOW_DAYS * DAY_MS);
}

/**
 * How the client's posts on the platform are measured: like its latest published job (a dry
 * run's numbers are simulated, so its baseline must be too), or, before any, like its next one.
 */
async function historyTarget(
  deps: Deps,
  clientId: string,
  platform: Platform,
): Promise<{ target: MetricsTargetMode; accountId: string | null }> {
  const latest = await deps.prisma.publishJob.findFirst({
    where: { platform, status: "PUBLISHED", variant: { post: { clientId } } },
    orderBy: { publishedAt: "desc" },
    select: { dryRun: true, socialAccountId: true },
  });
  if (latest) {
    return {
      target: { dryRun: latest.dryRun, hasAccount: latest.socialAccountId !== null },
      accountId: latest.socialAccountId,
    };
  }
  const account = await activeAccountOf(deps.prisma, clientId, platform);
  return {
    target: { dryRun: !publishesLive(deps, platform), hasAccount: account !== null },
    accountId: account?.id ?? null,
  };
}

/** The account's own media history, when its platform reports one; null otherwise. */
async function platformHistory(
  deps: Deps,
  client: { id: string; timezone: string },
  platform: Platform,
  now: Date,
): Promise<AccountHistory | null> {
  const { target, accountId } = await historyTarget(deps, client.id, platform);
  // A live account that can't be read any more has no history to offer, not a simulated one.
  const provider = metricsProviderFor(deps, platform, target);
  if (!provider) return null;
  const account =
    provider.source === "synthetic" ? null : await metricsAccount(deps, accountId, platform);
  if (provider.source !== "synthetic" && !account) return null;
  try {
    return await provider.accountHistory(
      {
        clientId: client.id,
        platform,
        timezone: client.timezone,
        windowDays: deps.config.BASELINE_WINDOW_DAYS,
        until: now,
      },
      account,
    );
  } catch (error) {
    // Without it the baseline falls back to ENMO's history; the next refresh asks again.
    deps.logger.warn(
      { err: error, clientId: client.id, platform },
      "could not read the account's media history for its baseline",
    );
    return null;
  }
}

/** The mean engagement rate of the client's variants scored on the platform in the window. */
async function enmoHistory(
  deps: Deps,
  clientId: string,
  platform: Platform,
  now: Date,
): Promise<BaselineEvidence | null> {
  const stats = await deps.prisma.postVariant.aggregate({
    where: {
      platform,
      scoredAt: { not: null },
      engagementRate: { not: null },
      post: { clientId },
      publishJob: {
        is: {
          status: "PUBLISHED",
          ...measuredJobs(deps),
          publishedAt: { gte: windowStart(deps, now), lte: now },
        },
      },
    },
    _avg: { engagementRate: true },
    _count: { engagementRate: true },
  });
  const rate = stats._avg.engagementRate;
  return rate === null ? null : { engagementRate: rate, sampleSize: stats._count.engagementRate };
}

/** Recomputes and stores the client's baseline on `platform`; returns the new row. */
export async function refreshBaseline(
  deps: Deps,
  clientId: string,
  platform: Platform,
): Promise<AccountBaseline> {
  const now = deps.clock.now();
  const client = await deps.prisma.client.findUniqueOrThrow({
    where: { id: clientId },
    select: { id: true, timezone: true },
  });
  const history = await platformHistory(deps, client, platform, now);
  const resolved = chooseBaseline(platform, {
    platformHistory: history,
    enmoHistory: await enmoHistory(deps, clientId, platform, now),
  });
  return deps.prisma.accountBaseline.create({
    data: {
      clientId,
      platform,
      computedAt: now,
      windowDays: deps.config.BASELINE_WINDOW_DAYS,
      engagementRate: resolved.engagementRate,
      sampleSize: resolved.sampleSize,
      source: resolved.source,
    },
  });
}

/** A real post must not be scored against the simulated account's baseline, however fresh. */
async function predatesFirstRealPost(
  deps: Deps,
  clientId: string,
  platform: Platform,
  computedAt: Date,
): Promise<boolean> {
  if (deps.config.SHOW_SIMULATED_RESULTS) return false;
  const first = (await firstRealPublishes(deps, [clientId])).get(`${clientId}:${platform}`);
  return first !== undefined && computedAt < first;
}

/**
 * The baseline a score is measured against now: the newest stored row for the client and
 * platform, refreshed first when there is none or it is older than BASELINE_MAX_AGE_MS.
 */
export async function currentBaseline(
  deps: Deps,
  clientId: string,
  platform: Platform,
): Promise<AccountBaseline> {
  const newest = await deps.prisma.accountBaseline.findFirst({
    where: { clientId, platform },
    orderBy: [{ computedAt: "desc" }, { id: "desc" }],
  });
  const now = deps.clock.now().getTime();
  if (
    newest &&
    now - newest.computedAt.getTime() <= BASELINE_MAX_AGE_MS &&
    !(await predatesFirstRealPost(deps, clientId, platform, newest.computedAt))
  ) {
    return newest;
  }
  return refreshBaseline(deps, clientId, platform);
}

/**
 * refreshBaseline for every platform the client has published on: the weekly Analyst's second
 * step (DESIGN §F "Weekly Analyst" 2). Returns the new rows, one per platform.
 */
export async function refreshBaselines(deps: Deps, clientId: string): Promise<AccountBaseline[]> {
  const published = await deps.prisma.publishJob.findMany({
    where: { status: "PUBLISHED", variant: { post: { clientId } } },
    distinct: ["platform"],
    select: { platform: true },
  });
  const platforms = new Set(published.map((job) => job.platform));
  const rows: AccountBaseline[] = [];
  for (const platform of Platform.options) {
    if (platforms.has(platform)) rows.push(await refreshBaseline(deps, clientId, platform));
  }
  return rows;
}
