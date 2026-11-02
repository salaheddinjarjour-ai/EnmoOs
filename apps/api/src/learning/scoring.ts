import type { DbTransaction, Post } from "@enmo/db";
import { localSlotOf, score, scoringAgesFor, type Platform } from "@enmo/shared";
import type { Deps } from "../deps";
import { DAY_MS } from "../lib/clock";
import { EventBatch } from "../orchestrator/events";
import { lockPost } from "../orchestrator/locks";
import { postUpdated, transitionPost } from "../orchestrator/post-status";
import { currentBaseline } from "./baseline";
import { measuredJobs } from "./measured";

/*
 * Scoring (DESIGN §F "Scoring"). A variant is scored from its 72h capture and re-scored from its
 * 168h one (an Instagram story from its one 20h capture: scoringAgesFor): score = engagement rate
 * / the client's current baseline on the platform (baseline.ts), stored on the PostVariant
 * (engagementRate, baselineRate, score, scoredAt). A post becomes SCORED once all its variants are
 * scored (its first scoredAt stays), and the SlotScore of the variant's client-local day and
 * 3-hour bucket (localSlotOf of its PublishJob.publishedAt) learns the score, so the slot
 * optimizer blends it into the next schedule.
 *
 * Each variant counts once towards one SlotScore, the slot it records (PostVariant.slotDayOfWeek,
 * slotHourBucket): a re-score swaps its old score for the new one in that slot's running mean, and
 * one that finds the variant in another slot (the client's time zone changed) takes it out of the
 * recorded slot and adds it to the new one. Everything about one variant happens under its post's
 * row lock, so the 72h and 168h scorings (and the weekly re-score) can run at once and still leave
 * the score of the latest capture, counted once.
 *
 * Events follow what changed: post.updated when the post became SCORED, scores.updated when only a
 * score moved, nothing when a re-score found the score where it was. The weekly re-score of the
 * whole window sends one scores.updated for the pass, not an event per variant.
 */

/** A SlotScore's running mean and sample count. */
export interface SlotMean {
  meanScore: number;
  samples: number;
}

/**
 * The slot's mean once a variant scored `next`: a new sample, or, when the variant was already
 * counted with `previous`, its old score swapped for the new one.
 */
export function slotMeanAfter(current: SlotMean, next: number, previous: number | null): SlotMean {
  if (previous === null || current.samples <= 0) {
    const samples = Math.max(0, current.samples) + 1;
    return { meanScore: current.meanScore + (next - current.meanScore) / samples, samples };
  }
  return {
    meanScore: current.meanScore + (next - previous) / current.samples,
    samples: current.samples,
  };
}

/** The slot's mean once a variant counted with `previous` has left it. */
export function slotMeanWithout(current: SlotMean, previous: number): SlotMean {
  if (current.samples <= 1) return { meanScore: 0, samples: 0 };
  const samples = current.samples - 1;
  return { meanScore: (current.meanScore * current.samples - previous) / samples, samples };
}

/** A client-local day of the week and 3-hour bucket: one SlotScore per client and platform. */
export interface SlotPlace {
  dayOfWeek: number;
  hourBucket: number;
}

const samePlace = (a: SlotPlace, b: SlotPlace) =>
  a.dayOfWeek === b.dayOfWeek && a.hourBucket === b.hourBucket;

/**
 * Where a variant's score counts now: the slot it recorded, or, for one scored before slots were
 * recorded, the slot its publish time falls in (where it was counted then); null when it counts
 * nowhere yet.
 */
export function countedPlace(
  variant: { score: number | null; slotDayOfWeek: number | null; slotHourBucket: number | null },
  current: SlotPlace,
): SlotPlace | null {
  if (variant.slotDayOfWeek !== null && variant.slotHourBucket !== null) {
    return { dayOfWeek: variant.slotDayOfWeek, hourBucket: variant.slotHourBucket };
  }
  return variant.score === null ? null : current;
}

/** The slot's SlotScore row, created empty when missing, locked for this transaction. */
async function lockSlot(
  tx: DbTransaction,
  clientId: string,
  platform: Platform,
  place: SlotPlace,
): Promise<{ id: string; meanScore: number; samples: number }> {
  const key = { clientId, platform, dayOfWeek: place.dayOfWeek, hourBucket: place.hourBucket };
  // ON CONFLICT DO NOTHING: two first scores of one slot can't both create it.
  await tx.slotScore.createMany({
    data: [{ ...key, meanScore: 0, samples: 0 }],
    skipDuplicates: true,
  });
  const [row] = await tx.$queryRaw<{ id: string; meanScore: number; samples: number }[]>`
    SELECT id, "meanScore", samples FROM "SlotScore"
    WHERE "clientId" = ${clientId} AND platform::text = ${platform}
      AND "dayOfWeek" = ${place.dayOfWeek} AND "hourBucket" = ${place.hourBucket}
    FOR NO KEY UPDATE`;
  if (!row) throw new Error(`SlotScore ${JSON.stringify(key)} vanished while it was being scored`);
  return row;
}

interface SlotLesson {
  clientId: string;
  platform: Platform;
  /** Where the variant counted, with `previous`; null when it counted nowhere. */
  from: SlotPlace | null;
  previous: number | null;
  /** Where it counts now, with `next`. */
  to: SlotPlace;
  next: number;
}

/** Folds a variant's score into its slot's SlotScore, moving it there from another slot if need be. */
async function learnSlot(tx: DbTransaction, lesson: SlotLesson): Promise<void> {
  const { clientId, platform, from, to } = lesson;
  if (from === null || lesson.previous === null || samePlace(from, to)) {
    const row = await lockSlot(tx, clientId, platform, to);
    const previous = from === null ? null : lesson.previous;
    await tx.slotScore.update({
      where: { id: row.id },
      data: slotMeanAfter(row, lesson.next, previous),
    });
    return;
  }
  // Both rows, locked in one order: two variants moving between the same slots can't deadlock.
  const order = (a: SlotPlace, b: SlotPlace) =>
    a.dayOfWeek - b.dayOfWeek || a.hourBucket - b.hourBucket;
  const rows = new Map<SlotPlace, { id: string; meanScore: number; samples: number }>();
  for (const place of [from, to].sort(order)) {
    rows.set(place, await lockSlot(tx, clientId, platform, place));
  }
  const left = rows.get(from)!;
  const joined = rows.get(to)!;
  await tx.slotScore.update({
    where: { id: left.id },
    data: slotMeanWithout(left, lesson.previous),
  });
  await tx.slotScore.update({
    where: { id: joined.id },
    data: slotMeanAfter(joined, lesson.next, null),
  });
}

/**
 * LIVE → SCORED once every variant of the post is scored; null when it isn't (yet). A variant whose
 * platform the team dropped (its job CANCELLED) doesn't count, but one nothing was scheduled for
 * yet does: the post stays LIVE, and can still be put on a day, until that platform goes out and
 * is scored too, or is dropped.
 */
export async function scoreIfComplete(
  tx: DbTransaction,
  postId: string,
  now: Date,
): Promise<Post | null> {
  const unscored = await tx.postVariant.count({
    where: {
      postId,
      scoredAt: null,
      OR: [{ publishJob: { is: null } }, { publishJob: { is: { status: { not: "CANCELLED" } } } }],
    },
  });
  if (unscored > 0) return null;
  const post = await tx.post.findUnique({ where: { id: postId }, select: { status: true } });
  if (post?.status !== "LIVE") return null;
  return transitionPost(tx, postId, "SCORED", { scoredAt: now });
}

/** Scores that differ by less than this are the same score (float noise from the division). */
const SCORE_EPSILON = 1e-9;

/** What scoring one variant did. */
interface VariantScoring {
  clientId: string;
  score: number;
  /** The post, when this scoring made it SCORED. */
  scoredPost: Post | null;
  /** Whether the variant's score is new or moved. */
  moved: boolean;
}

/**
 * Scores one variant from its stored capture at `ageHours` (a scoringAgesFor age), or from a
 * later scoring capture when it already has one, so a late 72h job never undoes the 168h
 * re-score. Returns the score, or null when `ageHours` isn't a scoring age or no such capture has
 * an engagement rate. Safe to run twice: a re-run rewrites the same score and counts toward its
 * SlotScore once, and announces nothing.
 */
export async function scoreVariant(
  deps: Deps,
  variantId: string,
  ageHours: number,
): Promise<number | null> {
  const scoring = await scoreVariantQuietly(deps, variantId, ageHours);
  if (!scoring) return null;
  const events = new EventBatch();
  if (scoring.scoredPost) postUpdated(events, scoring.scoredPost);
  else if (scoring.moved) {
    events.global("scores.updated", { clientId: scoring.clientId, variants: 1 });
  }
  await events.publish(deps);
  return scoring.score;
}

/** scoreVariant without its events: the caller announces what changed. */
async function scoreVariantQuietly(
  deps: Deps,
  variantId: string,
  ageHours: number,
): Promise<VariantScoring | null> {
  const variant = await deps.prisma.postVariant.findUnique({
    where: { id: variantId },
    select: {
      platform: true,
      postId: true,
      post: { select: { clientId: true, type: true, client: { select: { timezone: true } } } },
      publishJob: { select: { publishedAt: true } },
    },
  });
  if (!variant) return null;
  const ages = scoringAgesFor(variant.platform, variant.post.type);
  if (!ages.includes(ageHours)) return null;
  const { clientId } = variant.post;
  const baseline = await currentBaseline(deps, clientId, variant.platform);
  const publishedAt = variant.publishJob?.publishedAt ?? null;

  return deps.prisma.$transaction(async (tx): Promise<VariantScoring | null> => {
    await lockPost(tx, variant.postId);
    const capture = await tx.performanceMetric.findFirst({
      where: {
        variantId,
        ageHours: { in: ages.filter((age) => age >= ageHours) },
        engagementRate: { not: null },
      },
      orderBy: { ageHours: "desc" },
      select: { engagementRate: true },
    });
    const value = score(capture?.engagementRate ?? null, baseline.engagementRate);
    if (value === null || !capture) return null;
    // A dry run's invented rate must not rank real publishing slots (SlotScore).
    if (!deps.config.SHOW_SIMULATED_RESULTS) {
      const job = await tx.publishJob.findUnique({
        where: { variantId },
        select: { dryRun: true },
      });
      if (job?.dryRun) return null;
    }
    const before = await tx.postVariant.findUniqueOrThrow({
      where: { id: variantId },
      select: { score: true, slotDayOfWeek: true, slotHourBucket: true },
    });
    const now = deps.clock.now();
    const local = publishedAt ? localSlotOf(publishedAt, variant.post.client.timezone) : null;
    const slot = local && { dayOfWeek: local.dayOfWeek, hourBucket: local.hourBucket };
    await tx.postVariant.update({
      where: { id: variantId },
      data: {
        engagementRate: capture.engagementRate,
        baselineRate: baseline.engagementRate,
        score: value,
        scoredAt: now,
        ...(slot ? { slotDayOfWeek: slot.dayOfWeek, slotHourBucket: slot.hourBucket } : {}),
      },
    });
    if (slot) {
      await learnSlot(tx, {
        clientId,
        platform: variant.platform,
        from: countedPlace(before, slot),
        previous: before.score,
        to: slot,
        next: value,
      });
    }
    return {
      clientId,
      score: value,
      scoredPost: await scoreIfComplete(tx, variant.postId, now),
      moved: before.score === null || Math.abs(before.score - value) > SCORE_EPSILON,
    };
  });
}

/**
 * Re-scores, from their latest scoring capture, the client's variants published in the trailing
 * config.BASELINE_WINDOW_DAYS that have one, against the baselines refreshBaselines just stored:
 * the weekly Analyst's second step (DESIGN §F "Weekly Analyst" 2). Returns how many it scored.
 * Announces a post.updated for each post it made SCORED and a single scores.updated for all the
 * scores that moved, so the pass over a quarter's variants isn't a burst of identical events; what
 * committed is announced even when a later variant's scoring throws.
 */
export async function rescoreClient(deps: Deps, clientId: string): Promise<number> {
  const since = new Date(deps.clock.now().getTime() - deps.config.BASELINE_WINDOW_DAYS * DAY_MS);
  const variants = await deps.prisma.postVariant.findMany({
    where: {
      post: { clientId },
      publishJob: {
        is: { status: "PUBLISHED", ...measuredJobs(deps), publishedAt: { gte: since } },
      },
      metrics: { some: { engagementRate: { not: null } } },
    },
    select: {
      id: true,
      platform: true,
      post: { select: { type: true } },
      metrics: { select: { ageHours: true } },
    },
    orderBy: { id: "asc" },
  });
  let scored = 0;
  let moved = 0;
  const events = new EventBatch();
  try {
    for (const variant of variants) {
      const ages = scoringAgesFor(variant.platform, variant.post.type);
      const captured = new Set(variant.metrics.map((metric) => metric.ageHours));
      const first = ages.find((age) => captured.has(age));
      if (first === undefined) continue;
      const scoring = await scoreVariantQuietly(deps, variant.id, first);
      if (!scoring) continue;
      scored += 1;
      if (scoring.scoredPost) postUpdated(events, scoring.scoredPost);
      else if (scoring.moved) moved += 1;
    }
  } finally {
    if (moved > 0) events.global("scores.updated", { clientId, variants: moved });
    await events.publish(deps);
  }
  return scored;
}
