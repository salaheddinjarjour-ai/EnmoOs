import { TZDate } from "@date-fns/tz";
import {
  CopywriterOutput,
  HookType,
  Platform,
  addIsoDays,
  localSlotOf,
  type AnalystPost,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { refNumber } from "../orchestrator/progress";
import { measuredJobs } from "./measured";

/*
 * The weekly Analyst's feature table (DESIGN §F "Weekly Analyst" 3): one AnalystPost row per
 * scored variant of the client published in the client-local days the week of `weekOf` looks back
 * over (analysisRange: config.ANALYST_LOOKBACK_DAYS ending with its Sunday, so the week itself by
 * default), with the features a learning can be about: hourBucket and
 * dayOfWeek from localSlotOf(publishedAt, timezone), hookSec and the scene count from the copy's
 * script, Post.hookType and pillar, the variant caption's length, the copy's hashtag count, and the
 * variant's score and engagement rate.
 */

export interface FeatureTableClient {
  id: string;
  /** Days, hours and weeks in the table are the client's local ones. */
  timezone: string;
}

/** A client-local span of days as instants: [start, end). */
export interface LocalRange {
  start: Date;
  end: Date;
}

function localMidnight(date: string, timezone: string): Date {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(new TZDate(year, month - 1, day, 0, timezone).getTime());
}

/** The client-local days from `weekOf` (a Monday, YYYY-MM-DD) for `days` days, as instants. */
export function localWeekRange(weekOf: string, timezone: string, days: number): LocalRange {
  return {
    start: localMidnight(weekOf, timezone),
    end: localMidnight(addIsoDays(weekOf, days), timezone),
  };
}

/**
 * The client-local days the analysis of the week of `weekOf` reads: the `lookbackDays` days that end
 * with the week's Sunday. Seven is the week itself; more reach back into earlier weeks (never into
 * the week after, which isn't over when the Monday run reads this one).
 */
export function analysisRange(weekOf: string, timezone: string, lookbackDays: number): LocalRange {
  return localWeekRange(addIsoDays(weekOf, 7 - lookbackDays), timezone, lookbackDays);
}

/** The variants of the client published in `range` whose metrics have been scored. */
function scoredVariantsIn(deps: Deps, clientId: string, range: LocalRange) {
  return deps.prisma.postVariant.findMany({
    where: {
      score: { not: null },
      engagementRate: { not: null },
      post: { clientId },
      publishJob: {
        status: "PUBLISHED",
        ...measuredJobs(deps),
        publishedAt: { gte: range.start, lt: range.end },
      },
    },
    select: {
      platform: true,
      caption: true,
      hashtags: true,
      score: true,
      engagementRate: true,
      publishJob: { select: { publishedAt: true } },
      post: {
        select: { id: true, ref: true, type: true, pillar: true, hookType: true, copy: true },
      },
    },
  });
}

type ScoredVariant = Awaited<ReturnType<typeof scoredVariantsIn>>[number];

/**
 * The copy as stored; null when the post has none or it doesn't read as copy (the post then shows
 * no hook timing or scenes rather than keeping the week from being analysed).
 */
function copyOf(deps: Deps, post: ScoredVariant["post"]): CopywriterOutput | null {
  if (post.copy === null) return null;
  const parsed = CopywriterOutput.safeParse(post.copy);
  if (parsed.success) return parsed.data;
  deps.logger.warn(
    { postId: post.id },
    "feature table: stored copy doesn't parse; features left out",
  );
  return null;
}

function featureRow(
  deps: Deps,
  variant: ScoredVariant,
  timezone: string,
  copies: Map<string, CopywriterOutput | null>,
): AnalystPost | null {
  const publishedAt = variant.publishJob?.publishedAt;
  if (!publishedAt || variant.score === null || variant.engagementRate === null) return null;
  const { post } = variant;
  if (!copies.has(post.id)) copies.set(post.id, copyOf(deps, post));
  const copy = copies.get(post.id) ?? null;
  const slot = localSlotOf(publishedAt, timezone);
  const hookType = HookType.safeParse(post.hookType);
  return {
    postId: post.id,
    ref: post.ref,
    type: post.type,
    platform: variant.platform,
    publishedAt: publishedAt.toISOString(),
    hourBucket: slot.hourBucket,
    dayOfWeek: slot.dayOfWeek,
    hookSec: copy?.script?.hookTimestampSec ?? null,
    hookType: hookType.success ? hookType.data : null,
    pillar: post.pillar,
    sceneCount: copy?.script ? copy.script.scenes.length : null,
    captionLength: variant.caption.length,
    hashtagCount: copy ? copy.hashtags.length : variant.hashtags.length,
    score: Math.max(0, variant.score),
    engagementRate: Math.max(0, variant.engagementRate),
  };
}

/** Oldest first; a post's platforms in the platforms' own order. */
function byPublication(a: AnalystPost, b: AnalystPost): number {
  return (
    a.publishedAt.localeCompare(b.publishedAt) ||
    refNumber(a.ref) - refNumber(b.ref) ||
    a.postId.localeCompare(b.postId) ||
    Platform.options.indexOf(a.platform) - Platform.options.indexOf(b.platform)
  );
}

/** The client's scored variants of the week starting `weekOf` (YYYY-MM-DD, a Monday). */
export async function buildFeatureTable(
  deps: Deps,
  client: FeatureTableClient,
  weekOf: string,
): Promise<AnalystPost[]> {
  const range = analysisRange(weekOf, client.timezone, deps.config.ANALYST_LOOKBACK_DAYS);
  const variants = await scoredVariantsIn(deps, client.id, range);
  const copies = new Map<string, CopywriterOutput | null>();
  return variants
    .map((variant) => featureRow(deps, variant, client.timezone, copies))
    .filter((row): row is AnalystPost => row !== null)
    .sort(byPublication);
}

/** Distinct posts among the table's rows. */
export function postCountOf(rows: readonly { postId: string }[]): number {
  return new Set(rows.map((row) => row.postId)).size;
}
