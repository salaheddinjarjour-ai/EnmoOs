import { z } from "zod";
import { PostType, type Platform } from "./enums";
import { deepFreeze } from "./internal";
import { DAYS_PER_WEEK, SLOT_RULES, SLOT_HOUR_BUCKETS, bestTimePrior } from "./platform-rules";

/*
 * Metrics, scoring and the growth maths (DESIGN §F "Metrics", "Scoring", "Growth dashboard v1").
 * Pure functions shared by the metrics pull, the baseline and scoring code, the Analyst's feature
 * table and the dashboard, so every number the team sees is computed one way.
 */

/** PerformanceMetric.source: who measured it. */
export const MetricsSource = z.enum(["meta", "tiktok", "synthetic"]);
export type MetricsSource = z.infer<typeof MetricsSource>;

/** AccountBaseline.source, most trusted first (see chooseBaseline). */
export const BaselineSource = z.enum(["platform_history", "enmo_history", "default_benchmark"]);
export type BaselineSource = z.infer<typeof BaselineSource>;

/* ─── Capture checkpoints ───────────────────────────────────────────────────────────────────── */

/** Hours after publishing at which a variant's metrics are captured (METRICS_CAPTURE_AGES). */
export const METRIC_CAPTURE_AGES = [24, 72, 168] as const;
/** Instagram stories expire at 24h, so they are captured once, just before. */
export const IG_STORY_CAPTURE_AGES = [20] as const;

/** A variant is scored from its capture at this age… */
export const SCORE_AGE_HOURS = 72;
/** …and re-scored from this one. */
export const RESCORE_AGE_HOURS = 168;

function isInstagramStory(platform: Platform, postType: PostType): boolean {
  return platform === "INSTAGRAM" && postType === "STORY";
}

/** The ages a variant is captured at: `ages` (METRICS_CAPTURE_AGES), or 20h for an IG story. */
export function captureAgesFor(
  platform: Platform,
  postType: PostType,
  ages: readonly number[] = METRIC_CAPTURE_AGES,
): readonly number[] {
  return isInstagramStory(platform, postType) ? IG_STORY_CAPTURE_AGES : ages;
}

/**
 * The captures a variant's score is taken from, in order: 72h then the 168h re-score, or the one
 * 20h capture of an Instagram story (which has no later numbers to re-score from).
 */
export function scoringAgesFor(platform: Platform, postType: PostType): readonly number[] {
  return isInstagramStory(platform, postType)
    ? IG_STORY_CAPTURE_AGES
    : [SCORE_AGE_HOURS, RESCORE_AGE_HOURS];
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * The capture ages due for a variant published at `publishedAt`: every age whose moment has come
 * by `now` and that hasn't been captured yet, oldest first. A late tick catches up on all of them
 * (the Analyst pulls overdue ones before it reads the week).
 */
export function dueCaptureAges(
  target: { platform: Platform; postType: PostType; publishedAt: Date },
  now: Date,
  captured: Iterable<number>,
  ages: readonly number[] = METRIC_CAPTURE_AGES,
): number[] {
  const done = new Set(captured);
  const elapsedHours = (now.getTime() - target.publishedAt.getTime()) / HOUR_MS;
  return [...captureAgesFor(target.platform, target.postType, ages)]
    .sort((a, b) => a - b)
    .filter((age) => age <= elapsedHours && !done.has(age));
}

/* ─── Engagement and score ──────────────────────────────────────────────────────────────────── */

/** A capture's counts; null where the platform doesn't report one for this media. */
export interface EngagementCounts {
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  /** The account's followers at capture time. */
  followers: number | null;
}

/** likes + comments + shares + saves; a count the platform doesn't report counts as 0. */
export function engagementsOf(counts: EngagementCounts): number {
  return (counts.likes ?? 0) + (counts.comments ?? 0) + (counts.shares ?? 0) + (counts.saves ?? 0);
}

export type EngagementDenominator = "reach" | "views" | "followers";

/** What the engagement rate divides by: reach, else views, else followers (the first above 0). */
export function engagementDenominator(
  counts: EngagementCounts,
): { kind: EngagementDenominator; value: number } | null {
  for (const kind of ["reach", "views", "followers"] as const) {
    const value = counts[kind];
    if (value !== null && value > 0) return { kind, value };
  }
  return null;
}

/** engagements / reach (falling back to views, then followers); null with nothing to divide by. */
export function engagementRate(counts: EngagementCounts): number | null {
  const denominator = engagementDenominator(counts);
  return denominator ? engagementsOf(counts) / denominator.value : null;
}

/** On the score scale an ordinary post, one that matches its account's baseline, scores 1. */
export const SCORE_BASELINE = 1;

/** score = engagement rate / the account's baseline rate; null when either is missing or 0. */
export function score(rate: number | null, baselineRate: number | null): number | null {
  if (rate === null || baselineRate === null || !(baselineRate > 0)) return null;
  return rate / baselineRate;
}

/* ─── Baselines ─────────────────────────────────────────────────────────────────────────────── */

/**
 * Industry-typical engagement rates (engagements per account reached; TikTok per view), used as
 * a baseline until an account has history of its own. Starting points, not measurements.
 */
export const DEFAULT_BENCHMARK_ER: Readonly<Record<Platform, number>> = deepFreeze({
  INSTAGRAM: 0.04,
  FACEBOOK: 0.025,
  TIKTOK: 0.05,
});

/** The trailing window a baseline averages over (BASELINE_WINDOW_DAYS). */
export const BASELINE_WINDOW_DAYS = 90;
/** ENMO's own scored variants only count as a baseline from this many on. */
export const BASELINE_MIN_ENMO_SAMPLES = 5;

export interface BaselineEvidence {
  engagementRate: number;
  sampleSize: number;
}

export interface ResolvedBaseline extends BaselineEvidence {
  source: BaselineSource;
}

/**
 * DESIGN §F precedence: the platform's own media history when it reports one, else ENMO's scored
 * variants once there are BASELINE_MIN_ENMO_SAMPLES of them, else the default benchmark.
 */
export function chooseBaseline(
  platform: Platform,
  evidence: { platformHistory: BaselineEvidence | null; enmoHistory: BaselineEvidence | null },
): ResolvedBaseline {
  const { platformHistory, enmoHistory } = evidence;
  if (platformHistory && platformHistory.sampleSize > 0 && platformHistory.engagementRate > 0) {
    return { ...platformHistory, source: "platform_history" };
  }
  if (
    enmoHistory &&
    enmoHistory.sampleSize >= BASELINE_MIN_ENMO_SAMPLES &&
    enmoHistory.engagementRate > 0
  ) {
    return { ...enmoHistory, source: "enmo_history" };
  }
  return {
    engagementRate: DEFAULT_BENCHMARK_ER[platform],
    sampleSize: 0,
    source: "default_benchmark",
  };
}

/* ─── Client-local time ─────────────────────────────────────────────────────────────────────── */

/** Where an instant falls in a client's week (SlotScore's day and bucket). */
export interface LocalSlot {
  /** The client-local calendar day, YYYY-MM-DD. */
  date: string;
  /** 0 = Sunday … 6 = Saturday. */
  dayOfWeek: number;
  hour: number;
  /** 0 = 00:00–02:59 … 7 = 21:00–23:59 (SLOT_RULES.bucketHours wide). */
  hourBucket: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** The client-local day, weekday, hour and bucket of `instant` in the IANA `timeZone`. */
export function localSlotOf(instant: Date, timeZone: string): LocalSlot {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  const hour = Number(part("hour")) % 24;
  return {
    date: `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`,
    dayOfWeek: WEEKDAYS.indexOf(part("weekday") as (typeof WEEKDAYS)[number]),
    hour,
    hourBucket: Math.floor(hour / SLOT_RULES.bucketHours),
  };
}

/** YYYY-MM-DD plus `days` (negative to go back). */
export function addIsoDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days)).toISOString().slice(0, 10);
}

/**
 * The Monday (YYYY-MM-DD) that starts the client-local week `instant` falls in: AnalystReport.
 * weekOf and the growth dashboard's weekly buckets.
 */
export function weekStartOf(instant: Date, timeZone: string): string {
  const slot = localSlotOf(instant, timeZone);
  return addIsoDays(slot.date, -((slot.dayOfWeek + DAYS_PER_WEEK - 1) % DAYS_PER_WEEK));
}

/** A prior at or above this marks a platform's peak hour (the slot optimizer's "peak hour"). */
export const PEAK_PRIOR_MIN = 1.2;

/** Whether a client-local day and hour bucket holds one of the platform's best-time peak hours. */
export function isBestTimeBucket(
  platform: Platform,
  dayOfWeek: number,
  hourBucket: number,
): boolean {
  if (!Number.isInteger(hourBucket) || hourBucket < 0 || hourBucket >= SLOT_HOUR_BUCKETS) {
    throw new RangeError(`hourBucket must be an integer from 0 to ${SLOT_HOUR_BUCKETS - 1}`);
  }
  const first = hourBucket * SLOT_RULES.bucketHours;
  for (let hour = first; hour < first + SLOT_RULES.bucketHours; hour++) {
    if (bestTimePrior(platform, dayOfWeek, hour) >= PEAK_PRIOR_MIN) return true;
  }
  return false;
}

/* ─── Growth maths ──────────────────────────────────────────────────────────────────────────── */

/** Minutes a person would spend making one post of each type by hand (the hours-saved estimate). */
export const MANUAL_MINUTES: Readonly<Record<PostType, number>> = deepFreeze({
  REEL: 180,
  TIKTOK: 150,
  CAROUSEL: 120,
  STATIC: 60,
  STORY: 30,
});

/** Minutes a reviewer spends on one approval round. */
export const APPROVAL_ROUND_MINUTES = 10;

export interface HoursSavedPost {
  type: PostType;
  /** Approval rounds the post went through (0 before its first). */
  approvalRounds: number;
}

export interface HoursSaved {
  value: number;
  perType: { type: PostType; posts: number; hours: number }[];
}

/**
 * Σ MANUAL_MINUTES[type] minus APPROVAL_ROUND_MINUTES per approval round, in hours; a post never
 * counts below zero. An estimate, and labelled as one wherever it is shown. perType lists the
 * types that have posts, in PostType order.
 */
export function hoursSaved(posts: readonly HoursSavedPost[]): HoursSaved {
  const minutes = new Map<PostType, { posts: number; minutes: number }>();
  for (const post of posts) {
    const saved = Math.max(
      0,
      MANUAL_MINUTES[post.type] - APPROVAL_ROUND_MINUTES * Math.max(0, post.approvalRounds),
    );
    const entry = minutes.get(post.type) ?? { posts: 0, minutes: 0 };
    entry.posts += 1;
    entry.minutes += saved;
    minutes.set(post.type, entry);
  }
  const perType = PostType.options
    .filter((type) => minutes.has(type))
    .map((type) => {
      const entry = minutes.get(type)!;
      return { type, posts: entry.posts, hours: entry.minutes / 60 };
    });
  return { value: perType.reduce((sum, entry) => sum + entry.hours, 0), perType };
}

/**
 * Approved posts that passed first time (approved in round 1 with no human copy edit) divided by
 * all approved posts; null before any post is approved.
 */
export function approvalPassRate(
  approved: readonly { approvedRound: number; humanEditCount: number }[],
): number | null {
  if (approved.length === 0) return null;
  const passed = approved.filter((post) => post.approvedRound === 1 && post.humanEditCount === 0);
  return passed.length / approved.length;
}

/** The median of `values`; null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
