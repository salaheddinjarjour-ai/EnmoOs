import type { DbTransaction, Post } from "@enmo/db";
import { localSlotOf, score, scoringAgesFor, type LocalSlot, type Platform } from "@enmo/shared";
import type { Deps } from "../deps";
import { DAY_MS } from "../lib/clock";
import { EventBatch } from "../orchestrator/events";
import { lockPost } from "../orchestrator/locks";
import { postUpdated, transitionPost } from "../orchestrator/post-status";
import { currentBaseline } from "./baseline";

/*
 * Scoring (DESIGN §F "Scoring"). A variant is scored from its 72h capture and re-scored from its
 * 168h one (an Instagram story from its one 20h capture: scoringAgesFor): score = engagement rate
 * / the client's current baseline on the platform (baseline.ts), stored on the PostVariant
 * (engagementRate, baselineRate, score, scoredAt). A post becomes SCORED once every variant of it
 * that went out is scored (its first scoredAt stays), and the SlotScore of the variant's
 * client-local day and 3-hour bucket (localSlotOf of its PublishJob.publishedAt) learns the score,
 * so the slot optimizer blends it into the next schedule.
 *
 * Each variant counts once towards its SlotScore: a re-score swaps its old score for the new one
 * in the running mean. Everything about one variant happens under its post's row lock, so the
 * 72h and 168h scorings (and the weekly re-score) can run at once and still leave the score of
 * the latest capture, counted once.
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

interface SlotKey {
  clientId: string;
  platform: Platform;
  slot: LocalSlot;
}

/** Folds a variant's score into its slot's SlotScore, under that row's lock. */
async function learnSlot(
  tx: DbTransaction,
  { clientId, platform, slot }: SlotKey,
  next: number,
  previous: number | null,
): Promise<void> {
  const key = { clientId, platform, dayOfWeek: slot.dayOfWeek, hourBucket: slot.hourBucket };
  // ON CONFLICT DO NOTHING: two first scores of one slot can't both create it.
  await tx.slotScore.createMany({
    data: [{ ...key, meanScore: 0, samples: 0 }],
    skipDuplicates: true,
  });
  const [row] = await tx.$queryRaw<{ id: string; meanScore: number; samples: number }[]>`
    SELECT id, "meanScore", samples FROM "SlotScore"
    WHERE "clientId" = ${clientId} AND platform::text = ${platform}
      AND "dayOfWeek" = ${key.dayOfWeek} AND "hourBucket" = ${key.hourBucket}
    FOR NO KEY UPDATE`;
  if (!row) throw new Error(`SlotScore ${JSON.stringify(key)} vanished while it was being scored`);
  await tx.slotScore.update({ where: { id: row.id }, data: slotMeanAfter(row, next, previous) });
}

/** LIVE → SCORED once every variant that went out is scored; null when it isn't (yet). */
async function scoreIfComplete(tx: DbTransaction, postId: string, now: Date): Promise<Post | null> {
  const unscored = await tx.postVariant.count({
    where: { postId, scoredAt: null, publishJob: { is: { status: "PUBLISHED" } } },
  });
  if (unscored > 0) return null;
  const post = await tx.post.findUnique({ where: { id: postId }, select: { status: true } });
  if (post?.status !== "LIVE") return null;
  return transitionPost(tx, postId, "SCORED", { scoredAt: now });
}

/**
 * Scores one variant from its stored capture at `ageHours` (a scoringAgesFor age), or from a
 * later scoring capture when it already has one, so a late 72h job never undoes the 168h
 * re-score. Returns the score, or null when `ageHours` isn't a scoring age or no such capture has
 * an engagement rate. Safe to run twice: a re-run rewrites the same score and counts toward its
 * SlotScore once.
 */
export async function scoreVariant(
  deps: Deps,
  variantId: string,
  ageHours: number,
): Promise<number | null> {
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

  const events = new EventBatch();
  const result = await deps.prisma.$transaction(async (tx) => {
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
    const before = await tx.postVariant.findUniqueOrThrow({
      where: { id: variantId },
      select: { score: true },
    });
    const now = deps.clock.now();
    await tx.postVariant.update({
      where: { id: variantId },
      data: {
        engagementRate: capture.engagementRate,
        baselineRate: baseline.engagementRate,
        score: value,
        scoredAt: now,
      },
    });
    if (publishedAt) {
      const slot = localSlotOf(publishedAt, variant.post.client.timezone);
      await learnSlot(tx, { clientId, platform: variant.platform, slot }, value, before.score);
    }
    const post =
      (await scoreIfComplete(tx, variant.postId, now)) ??
      (await tx.post.findUniqueOrThrow({ where: { id: variant.postId } }));
    postUpdated(events, post);
    return value;
  });
  await events.publish(deps);
  return result;
}

/**
 * Re-scores, from their latest scoring capture, the client's variants published in the trailing
 * config.BASELINE_WINDOW_DAYS that have one, against the baselines refreshBaselines just stored:
 * the weekly Analyst's second step (DESIGN §F "Weekly Analyst" 2). Returns how many it scored.
 */
export async function rescoreClient(deps: Deps, clientId: string): Promise<number> {
  const since = new Date(deps.clock.now().getTime() - deps.config.BASELINE_WINDOW_DAYS * DAY_MS);
  const variants = await deps.prisma.postVariant.findMany({
    where: {
      post: { clientId },
      publishJob: { is: { status: "PUBLISHED", publishedAt: { gte: since } } },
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
  for (const variant of variants) {
    const ages = scoringAgesFor(variant.platform, variant.post.type);
    const captured = new Set(variant.metrics.map((metric) => metric.ageHours));
    const first = ages.find((age) => captured.has(age));
    if (first === undefined) continue;
    if ((await scoreVariant(deps, variant.id, first)) !== null) scored += 1;
  }
  return scored;
}
