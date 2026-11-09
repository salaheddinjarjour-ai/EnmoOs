import type { Prisma } from "@enmo/db";
import {
  BaselineSource,
  MetricsSource,
  RESULTS_DEFAULT_DAYS,
  addIsoDays,
  type ResultsQuery,
  type ResultsResponse,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { localWeekRange } from "../learning/features";
import { calendarDay } from "../lib/clock";
import { notFound } from "../lib/errors";
import { parseStored } from "../lib/stored";
import {
  newestBaselines,
  postRowOf,
  summarize,
  type BaselineRow,
  type PublishedVariant,
} from "./results-model";
import { measuredJobs, readableBaselines } from "../learning/measured";

/*
 * Results (Phase 2, unit E; docs/PHASE_2_PLAN.md): how the posts a client published in a range of
 * its own days did. Nothing is collected here: a variant's numbers are its latest
 * PerformanceMetric (the capture with the highest age), its baseline the account's newest
 * AccountBaseline, and the days are the client's (its time zone). results-model.ts does the sums.
 */

/** A variant with its post, publish job and latest capture: the rows Results and the monitor read. */
export const PUBLISHED_VARIANT_SELECT = {
  id: true,
  platform: true,
  post: {
    select: {
      id: true,
      ref: true,
      type: true,
      hook: true,
      angle: true,
      campaignId: true,
      clientId: true,
      campaign: { select: { name: true } },
    },
  },
  publishJob: { select: { publishedAt: true, liveUrl: true, dryRun: true } },
  metrics: {
    orderBy: { ageHours: "desc" },
    take: 1,
    select: {
      capturedAt: true,
      ageHours: true,
      source: true,
      views: true,
      reach: true,
      likes: true,
      comments: true,
      shares: true,
      saves: true,
      engagements: true,
      engagementRate: true,
    },
  },
} as const satisfies Prisma.PostVariantSelect;

export type PublishedVariantRow = Prisma.PostVariantGetPayload<{
  select: typeof PUBLISHED_VARIANT_SELECT;
}>;

/** The row as the model reads it; null for a variant that was never published. */
export function publishedVariantOf(row: PublishedVariantRow): PublishedVariant | null {
  const publishedAt = row.publishJob?.publishedAt;
  if (!publishedAt) return null;
  return {
    variantId: row.id,
    postId: row.post.id,
    campaignId: row.post.campaignId,
    campaignName: row.post.campaign.name,
    ref: row.post.ref,
    hook: row.post.hook,
    angle: row.post.angle,
    type: row.post.type,
    platform: row.platform,
    publishedAt,
    liveUrl: row.publishJob?.liveUrl ?? null,
    dryRun: row.publishJob?.dryRun ?? false,
    capture: row.metrics[0]
      ? {
          ...row.metrics[0],
          source: parseStored(
            MetricsSource,
            row.metrics[0].source,
            `PerformanceMetric of ${row.id}`,
          ),
        }
      : null,
  };
}

/** The newest baseline of each platform for the clients: what a variant is measured against now. */
export async function baselinesOf(
  deps: Pick<Deps, "prisma" | "config">,
  clientIds: readonly string[],
): Promise<Map<string, Map<BaselineRow["platform"], BaselineRow>>> {
  const readable = await readableBaselines(deps, clientIds);
  const rows = await deps.prisma.accountBaseline.findMany({
    where: { clientId: { in: [...clientIds] } },
    orderBy: [{ computedAt: "desc" }, { id: "desc" }],
    select: {
      clientId: true,
      platform: true,
      engagementRate: true,
      source: true,
      computedAt: true,
    },
  });
  const grouped = new Map<string, BaselineRow[]>();
  for (const { clientId, source, ...row } of rows) {
    if (!readable(clientId, row.platform, row.computedAt)) continue;
    grouped.set(clientId, [
      ...(grouped.get(clientId) ?? []),
      { ...row, source: parseStored(BaselineSource, source, "AccountBaseline.source") },
    ]);
  }
  return new Map(clientIds.map((id) => [id, newestBaselines(grouped.get(id) ?? [])]));
}

export interface ResultsClient {
  id: string;
  name: string;
  timezone: string;
}

/** The client, unless it is gone or archived (an archived client is never shown, even by id). */
export async function activeClient(
  deps: Pick<Deps, "prisma">,
  clientId: string,
): Promise<ResultsClient & { bannedWords: string[] }> {
  const client = await deps.prisma.client.findFirst({
    where: { id: clientId, archivedAt: null },
    select: { id: true, name: true, timezone: true, bannedWords: true },
  });
  if (!client) throw notFound("Client");
  return client;
}

/** Days from `from` to `to`, both included. */
export function inclusiveDays(from: string, to: string): number {
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

/**
 * The results of `client` for the client-local days `from` to `to`, both included; only
 * `campaign`'s posts when one is given (milestone 7).
 */
export async function resultsFor(
  deps: Pick<Deps, "prisma" | "config">,
  client: ResultsClient,
  from: string,
  to: string,
  campaign: { id: string; name: string } | null = null,
): Promise<ResultsResponse> {
  const range = localWeekRange(from, client.timezone, inclusiveDays(from, to));
  const [rows, baselines] = await Promise.all([
    deps.prisma.postVariant.findMany({
      where: {
        post: { clientId: client.id, ...(campaign ? { campaignId: campaign.id } : {}) },
        publishJob: {
          is: {
            status: "PUBLISHED",
            ...measuredJobs(deps),
            publishedAt: { gte: range.start, lt: range.end },
          },
        },
      },
      select: PUBLISHED_VARIANT_SELECT,
    }),
    baselinesOf(deps, [client.id]),
  ]);
  const newest = baselines.get(client.id) ?? new Map();
  const posts = rows.flatMap((row) => {
    const variant = publishedVariantOf(row);
    return variant ? [postRowOf(variant, newest)] : [];
  });
  const captured = posts.flatMap((post) => (post.capturedAt ? [post.capturedAt] : []));
  return {
    client: { id: client.id, name: client.name },
    campaign,
    testPosts: posts.filter((post) => post.source === "synthetic" || post.dryRun).length,
    lastCapturedAt: captured.length > 0 ? captured.sort().at(-1)! : null,
    timezone: client.timezone,
    from,
    to,
    ...summarize(posts, newest),
  };
}

/** GET /v1/results: without a range, the client's last RESULTS_DEFAULT_DAYS days, today included. */
export async function getResults(
  deps: Pick<Deps, "prisma" | "clock" | "config">,
  query: ResultsQuery,
): Promise<ResultsResponse> {
  const client = await activeClient(deps, query.clientId);
  const to = query.to ?? calendarDay(deps.clock.now(), client.timezone);
  const from = query.from ?? addIsoDays(to, -(RESULTS_DEFAULT_DAYS - 1));
  const campaign = query.campaignId
    ? await deps.prisma.campaign.findFirst({
        where: { id: query.campaignId, clientId: client.id },
        select: { id: true, name: true },
      })
    : null;
  if (query.campaignId && !campaign) throw notFound("Campaign");
  return resultsFor(deps, client, from, to, campaign);
}
