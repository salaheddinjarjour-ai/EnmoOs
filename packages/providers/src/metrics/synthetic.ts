import {
  COPY_SHAPE_BY_POST_TYPE,
  DEFAULT_BENCHMARK_ER,
  isBestTimeBucket,
  localSlotOf,
  type Platform,
} from "@enmo/shared";
import type {
  AccountHistory,
  AccountHistoryRequest,
  MetricsProvider,
  MetricsRequest,
  NormalizedMetrics,
} from "./types";

/*
 * SyntheticMetrics: what dry-run posts "earn" (DESIGN §F "Metrics"). Deterministic from the
 * variant id and the capture age, with a known, learnable bias so the learning loop can be shown
 * to close without live accounts:
 *   - a hook that lands before SYNTHETIC_BIAS.fastHookSec earns fastHookFactor× the engagement rate;
 *   - a post in one of its platform's best-time buckets (a peak hour of the slot optimizer's
 *     priors, client-local) earns bestBucketFactor× on top;
 *   - everything else earns the account's organic rate, give or take `noise`.
 * Reach and every count grow with age (24h < 72h < 168h) while the rate stays nearly flat, and
 * each platform reports only the fields its real API does (TikTok: no reach or saves; Facebook:
 * no saves). accountHistory() reports that same organic rate as the account's media history, so
 * a dry-run client's baseline stays put from week to week and scores stay comparable.
 */

export const SYNTHETIC_BIAS = {
  /** Hooks landing strictly before this many seconds… */
  fastHookSec: 1.2,
  /** …earn this many times the engagement rate. */
  fastHookFactor: 3,
  /** A best-time bucket's lift. */
  bestBucketFactor: 1.2,
  /** Per-variant spread around the expected rate: ±10%. */
  noise: 0.1,
} as const;

/** The organic rate is the platform benchmark times a per-client factor in this range. */
const CLIENT_FACTOR = { min: 0.85, max: 1.15 } as const;
const FOLLOWERS = { min: 5_000, max: 50_000 } as const;
/** Share of followers a post reaches by 168h; videos reach further (non-followers). */
const REACH_SHARE = { min: 0.2, max: 0.45, videoBoost: 1.5 } as const;
/** Views per account reached. */
const VIEWS_PER_REACH = { still: 1.4, video: 2.2 } as const;
/** Reach approaches its 168h level along 1 − e^(−age/τ). */
const GROWTH_TAU_HOURS = 48;
const FULL_AGE_HOURS = 168;
/** Capture-to-capture jitter on reach, small enough that counts always grow with age. */
const AGE_JITTER = 0.03;
/** Media the synthetic account "posted" in its history window. */
const HISTORY_SAMPLE = 30;

/** How a platform's engagements split across the counts it reports (the rest are likes). */
const SPLIT: Readonly<
  Record<Platform, { comments: number; shares: number; saves: number | null }>
> = {
  INSTAGRAM: { comments: 0.06, shares: 0.1, saves: 0.12 },
  FACEBOOK: { comments: 0.1, shares: 0.1, saves: null },
  TIKTOK: { comments: 0.07, shares: 0.08, saves: null },
};

/** FNV-1a then one mulberry32 step: a uniform number in [0, 1) per seed string. */
function unit(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  let t = (hash + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function between(seed: string, min: number, max: number): number {
  return min + unit(seed) * (max - min);
}

/** The synthetic account's organic engagement rate: the benchmark, per client ±15%. */
export function syntheticOrganicRate(clientId: string, platform: Platform): number {
  return (
    DEFAULT_BENCHMARK_ER[platform] *
    between(`${clientId}:${platform}:organic`, CLIENT_FACTOR.min, CLIENT_FACTOR.max)
  );
}

function syntheticFollowers(clientId: string, platform: Platform): number {
  return Math.round(between(`${clientId}:${platform}:followers`, FOLLOWERS.min, FOLLOWERS.max));
}

/** Share of the 168h reach a post has at `ageHours`. */
function growth(ageHours: number): number {
  const curve = (hours: number) => 1 - Math.exp(-Math.max(0, hours) / GROWTH_TAU_HOURS);
  return curve(ageHours) / curve(FULL_AGE_HOURS);
}

/** The factors behind a variant's rate; exported so tests can state the bias exactly. */
export interface SyntheticFactors {
  hook: number;
  slot: number;
  noise: number;
  age: number;
}

export function syntheticFactors(request: MetricsRequest): SyntheticFactors {
  const slot = localSlotOf(request.publishedAt, request.timezone);
  const fastHook = request.hookSec !== null && request.hookSec < SYNTHETIC_BIAS.fastHookSec;
  return {
    hook: fastHook ? SYNTHETIC_BIAS.fastHookFactor : 1,
    slot: isBestTimeBucket(request.platform, slot.dayOfWeek, slot.hourBucket)
      ? SYNTHETIC_BIAS.bestBucketFactor
      : 1,
    noise: 1 + SYNTHETIC_BIAS.noise * (2 * unit(`${request.variantId}:noise`) - 1),
    // Engagement keeps trickling in a little after reach levels off.
    age: 0.95 + 0.05 * Math.min(1, growth(request.ageHours)),
  };
}

/** The capture SyntheticMetrics reports for `request` (pure; fetch() wraps it). */
export function syntheticCapture(request: MetricsRequest): NormalizedMetrics {
  const { variantId, clientId, platform, ageHours } = request;
  const factors = syntheticFactors(request);
  const organicRate = syntheticOrganicRate(clientId, platform);
  const rate = organicRate * factors.hook * factors.slot * factors.noise * factors.age;

  const followers = syntheticFollowers(clientId, platform);
  const isVideo = COPY_SHAPE_BY_POST_TYPE[request.postType] === "script";
  const share =
    between(`${variantId}:reach`, REACH_SHARE.min, REACH_SHARE.max) *
    (isVideo ? REACH_SHARE.videoBoost : 1);
  const jitter = 1 + AGE_JITTER * (2 * unit(`${variantId}:${ageHours}:jitter`) - 1);
  const reach = Math.max(1, Math.round(followers * share * growth(ageHours) * jitter));
  const views = Math.round(reach * (isVideo ? VIEWS_PER_REACH.video : VIEWS_PER_REACH.still));

  // Each platform divides by what its API reports: TikTok has views but no reach.
  const denominator = platform === "TIKTOK" ? views : reach;
  const engagements = Math.round(denominator * rate);
  const split = SPLIT[platform];
  const comments = Math.floor(engagements * split.comments);
  const shares = Math.floor(engagements * split.shares);
  const saves = split.saves === null ? null : Math.floor(engagements * split.saves);
  const likes = engagements - comments - shares - (saves ?? 0);

  return {
    views: platform === "FACEBOOK" && !isVideo ? null : views,
    reach: platform === "TIKTOK" ? null : reach,
    likes,
    comments,
    shares,
    saves,
    followers,
    raw: {
      synthetic: true,
      model: "synthetic-metrics.v1",
      ageHours,
      organicRate,
      factors,
      localSlot: localSlotOf(request.publishedAt, request.timezone),
    },
  };
}

export class SyntheticMetrics implements MetricsProvider {
  readonly source = "synthetic" as const;

  fetch(request: MetricsRequest): Promise<NormalizedMetrics> {
    return Promise.resolve(syntheticCapture(request));
  }

  accountHistory(request: AccountHistoryRequest): Promise<AccountHistory> {
    return Promise.resolve({
      engagementRate: syntheticOrganicRate(request.clientId, request.platform),
      sampleSize: HISTORY_SAMPLE,
      windowDays: request.windowDays,
    });
  }
}
