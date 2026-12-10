import { Prisma } from "@enmo/db";
import {
  addIsoDays,
  approvalPassRate,
  AUDIT_ACTIONS,
  BaselineSource,
  DAYS_PER_WEEK,
  GROWTH_WEEKS,
  hoursSaved,
  median,
  Platform,
  weekStartOf,
  type DashboardQuery,
  type GrowthBaselineDto,
  type GrowthDto,
  type WeeklyScoreDto,
} from "@enmo/shared";
import type { Deps } from "../../deps";
import { HOUR_MS } from "../../lib/clock";
import { parseStored } from "../../lib/stored";
import type { ServiceUser } from "../actor";
import { clientScope, postHistoryScope } from "./scope";
import { measuredJobs, readableBaselines } from "../../learning/measured";
import { viewerOf } from "../client-access";
import type { ScopedQuery } from "./scope";

/*
 * GET /v1/dashboard/growth (DESIGN §F "Growth dashboard v1"; Phase 6 unit U3): the North Star
 * tiles, over the history of one client or every active one (archived campaigns included: what
 * they published still happened).
 *   - Brief→Live: per campaign whose every post is live, briefAt → its last post's liveAt.
 *   - Brief→Ready: per campaign whose every post is approved and slotted (each variant has a
 *     publish job that isn't cancelled, or the post is live), briefAt → the moment its last post
 *     was: the later of its approval and its variants' PublishJob.slottedAt (a variant the
 *     Publisher found no slot for, placed by a teammate days later, counts from then; a job
 *     slotted before slottedAt was kept counts from its post's approval).
 *   Both as medians over those campaigns, in hours.
 *   - The approval pass rate: approved posts approved in round 1 with no human edit ÷ all
 *     approved posts (approvalPassRate). The round a scheduler opens approved for a post brought in
 *     by the client import (its decision is linked to the publish.schedule audit row) is no review:
 *     it counts neither as a pass nor as a round opened.
 *   - Weekly scores: for each of the last GROWTH_WEEKS client-local weeks (weekStartOf the
 *     variant's publishedAt, as the Analyst's feature table buckets them), the mean score of the
 *     variants scored so far, their mean engagement rate and the mean baseline they were scored
 *     against. Oldest first, a week without scored variants included as nulls.
 *   - The current baselines: each platform's newest AccountBaseline; across several clients the
 *     mean of theirs, labelled with the least trusted source among them.
 *   - Hours saved (hoursSaved): Σ MANUAL_MINUTES over LIVE and SCORED posts minus review time per
 *     approval round opened, always flagged an estimate.
 */

/** The widest UTC offset (+14:00): no client-local week starts before its Monday UTC minus this. */
const MAX_UTC_OFFSET_MS = 14 * HOUR_MS;

const hoursBetween = (from: Date, to: Date) => Math.max(0, to.getTime() - from.getTime()) / HOUR_MS;

function latest(dates: readonly Date[]): Date {
  return new Date(Math.max(...dates.map((date) => date.getTime())));
}

/* ─── Brief→Live and Brief→Ready ────────────────────────────────────────────────────────────── */

interface CampaignSpeed {
  briefToLive: number[];
  briefToReady: number[];
}

async function campaignSpeed(deps: Deps, query: DashboardQuery): Promise<CampaignSpeed> {
  // Only a campaign whose every post is approved can be ready (and so live).
  const campaigns = await deps.prisma.campaign.findMany({
    where: {
      client: { is: clientScope(query) },
      posts: { some: {}, every: { approvedAt: { not: null } } },
    },
    select: {
      briefAt: true,
      posts: {
        select: {
          approvedAt: true,
          liveAt: true,
          variants: { select: { publishJob: { select: { status: true, slottedAt: true } } } },
        },
      },
    },
  });
  const speed: CampaignSpeed = { briefToLive: [], briefToReady: [] };
  for (const campaign of campaigns) {
    const { posts } = campaign;
    const slotted = posts.every(
      (post) =>
        post.liveAt !== null ||
        (post.variants.length > 0 &&
          post.variants.every(
            (variant) => variant.publishJob !== null && variant.publishJob.status !== "CANCELLED",
          )),
    );
    if (!slotted) continue;
    const ready = posts.flatMap((post) => [
      ...(post.approvedAt ? [post.approvedAt] : []),
      ...post.variants.flatMap(({ publishJob }) =>
        publishJob?.slottedAt && publishJob.status !== "CANCELLED" ? [publishJob.slottedAt] : [],
      ),
    ]);
    speed.briefToReady.push(hoursBetween(campaign.briefAt, latest(ready)));
    const lives = posts.flatMap((post) => (post.liveAt ? [post.liveAt] : []));
    if (lives.length === posts.length) {
      speed.briefToLive.push(hoursBetween(campaign.briefAt, latest(lives)));
    }
  }
  return speed;
}

/* ─── approvals and hours saved ─────────────────────────────────────────────────────────────── */

async function approvalStats(deps: Deps, query: DashboardQuery) {
  const posts = await deps.prisma.post.findMany({
    where: {
      ...postHistoryScope(query),
      OR: [{ approvedAt: { not: null } }, { status: { in: ["LIVE", "SCORED"] } }],
    },
    select: {
      type: true,
      status: true,
      approvedAt: true,
      humanEditCount: true,
      variants: { select: { publishJob: { select: { dryRun: true } } } },
      approvalRequests: {
        // Reviews only: not the scheduler's approval of an imported post.
        where: {
          decisions: { none: { auditLog: { action: AUDIT_ACTIONS.publishSchedule } } },
        },
        select: { round: true, status: true },
      },
    },
  });
  const approved = posts
    .filter((post) => post.approvedAt !== null)
    .map((post) => ({
      approvedRound: Math.max(
        0,
        ...post.approvalRequests
          .filter((request) => request.status === "APPROVED")
          .map((request) => request.round),
      ),
      humanEditCount: post.humanEditCount,
    }));
  const published = posts
    .filter((post) => post.status === "LIVE" || post.status === "SCORED")
    // A dry run saved nobody any publishing work on a server that reports real results.
    .filter(
      (post) =>
        deps.config.SHOW_SIMULATED_RESULTS ||
        post.variants.some((variant) => variant.publishJob?.dryRun === false),
    )
    .map((post) => ({ type: post.type, approvalRounds: post.approvalRequests.length }));
  return {
    approvalPassRate: approvalPassRate(approved),
    approvedPosts: approved.length,
    hoursSaved: hoursSaved(published),
  };
}

/* ─── weekly scores ─────────────────────────────────────────────────────────────────────────── */

/** The last GROWTH_WEEKS Mondays, oldest first, ending with the newest current week in scope. */
function growthWeeks(now: Date, timezones: readonly string[]): string[] {
  const current = (timezones.length > 0 ? timezones : ["UTC"])
    .map((timezone) => weekStartOf(now, timezone))
    .sort()
    .at(-1)!;
  return Array.from({ length: GROWTH_WEEKS }, (_, index) =>
    addIsoDays(current, -DAYS_PER_WEEK * (GROWTH_WEEKS - 1 - index)),
  );
}

interface WeekSums {
  variants: number;
  score: number;
  rates: number;
  rate: number;
  baselines: number;
  baseline: number;
  posts: Set<string>;
}

const mean = (sum: number, count: number) => (count > 0 ? sum / count : null);

async function weeklyScores(
  deps: Deps,
  query: DashboardQuery,
  weeks: readonly string[],
  timezoneOf: ReadonlyMap<string, string>,
): Promise<WeeklyScoreDto[]> {
  const from = new Date(Date.parse(`${weeks[0]}T00:00:00.000Z`) - MAX_UTC_OFFSET_MS);
  const variants = await deps.prisma.postVariant.findMany({
    where: {
      score: { not: null },
      post: postHistoryScope(query),
      publishJob: {
        is: { status: "PUBLISHED", ...measuredJobs(deps), publishedAt: { gte: from } },
      },
    },
    select: {
      postId: true,
      score: true,
      engagementRate: true,
      baselineRate: true,
      post: { select: { clientId: true } },
      publishJob: { select: { publishedAt: true } },
    },
  });
  const sums = new Map<string, WeekSums>(
    weeks.map((week) => [
      week,
      { variants: 0, score: 0, rates: 0, rate: 0, baselines: 0, baseline: 0, posts: new Set() },
    ]),
  );
  for (const variant of variants) {
    const publishedAt = variant.publishJob?.publishedAt;
    const timezone = timezoneOf.get(variant.post.clientId);
    if (!publishedAt || !timezone || variant.score === null) continue;
    const week = sums.get(weekStartOf(publishedAt, timezone));
    if (!week) continue;
    week.variants += 1;
    week.score += variant.score;
    week.posts.add(variant.postId);
    if (variant.engagementRate !== null) {
      week.rates += 1;
      week.rate += variant.engagementRate;
    }
    if (variant.baselineRate !== null) {
      week.baselines += 1;
      week.baseline += variant.baselineRate;
    }
  }
  return weeks.map((weekOf) => {
    const week = sums.get(weekOf)!;
    return {
      weekOf,
      meanScore: mean(week.score, week.variants),
      meanEngagementRate: mean(week.rate, week.rates),
      baseline: mean(week.baseline, week.baselines),
      posts: week.posts.size,
    };
  });
}

/* ─── current baselines ─────────────────────────────────────────────────────────────────────── */

interface BaselineRow {
  id: string;
  clientId: string;
  platform: string;
  engagementRate: number;
  source: string;
  computedAt: Date;
}

async function currentBaselines(deps: Deps, query: DashboardQuery): Promise<GrowthBaselineDto[]> {
  // The newest row per client and platform, off the (clientId, platform, computedAt) index.
  const readable = await readableBaselines(deps, query.clientId ? [query.clientId] : undefined);
  const stored = await deps.prisma.$queryRaw<BaselineRow[]>`
    SELECT DISTINCT ON (b."clientId", b.platform)
      b.id, b."clientId", b.platform::text AS platform, b."engagementRate", b.source, b."computedAt"
    FROM "AccountBaseline" b
    JOIN "Client" c ON c.id = b."clientId"
    WHERE c."archivedAt" IS NULL
      ${query.clientId ? Prisma.sql`AND b."clientId" = ${query.clientId}` : Prisma.empty}
    ORDER BY b."clientId", b.platform, b."computedAt" DESC, b.id DESC`;
  const rows = stored.filter((row) => readable(row.clientId, row.platform, row.computedAt));
  return Platform.options.flatMap((platform): GrowthBaselineDto[] => {
    const current = rows.filter((row) => row.platform === platform);
    if (current.length === 0) return [];
    const sources = current.map((row) =>
      parseStored(BaselineSource, row.source, `AccountBaseline ${row.id}.source`),
    );
    return [
      {
        platform,
        engagementRate: current.reduce((sum, row) => sum + row.engagementRate, 0) / current.length,
        source:
          BaselineSource.options[
            Math.max(...sources.map((source) => BaselineSource.options.indexOf(source)))
          ]!,
        computedAt: latest(current.map((row) => row.computedAt)).toISOString(),
      },
    ];
  });
}

/* ─── the tiles ─────────────────────────────────────────────────────────────────────────────── */

export async function getGrowth(
  deps: Deps,
  user: ServiceUser,
  query: DashboardQuery & ScopedQuery,
): Promise<GrowthDto> {
  query = { ...query, viewer: await viewerOf(deps.prisma, user) };
  const clients = await deps.prisma.client.findMany({
    where: clientScope(query),
    select: { id: true, timezone: true },
  });
  const weeks = growthWeeks(
    deps.clock.now(),
    clients.map((client) => client.timezone),
  );
  const timezoneOf = new Map(clients.map((client) => [client.id, client.timezone]));
  const [speed, approvals, weekly, baselines] = await Promise.all([
    campaignSpeed(deps, query),
    approvalStats(deps, query),
    weeklyScores(deps, query, weeks, timezoneOf),
    currentBaselines(deps, query),
  ]);
  return {
    briefToLiveMedianHours: median(speed.briefToLive),
    briefToReadyMedianHours: median(speed.briefToReady),
    campaignsLive: speed.briefToLive.length,
    campaignsReady: speed.briefToReady.length,
    approvalPassRate: approvals.approvalPassRate,
    approvedPosts: approvals.approvedPosts,
    weeklyScores: weekly,
    baselines,
    hoursSaved: { ...approvals.hoursSaved, isEstimate: true },
  };
}
