import { z } from "zod";
import { Platform, PostType } from "../enums";

/*
 * The learning loop's shared vocabulary (DESIGN §C "Strategist", "Analyst"; §F "Weekly Analyst"):
 * what a learning measures, how its evidence is checked, and computeLift, which the orchestrator
 * uses to recompute every lift the Analyst claims from the scores themselves, so a LearningLog's
 * computedLift never rests on the model's arithmetic.
 */

/** How a video opens; the Strategist picks one per post, the Analyst compares them. */
export const HookType = z.enum([
  "question",
  "bold_claim",
  "curiosity_gap",
  "visual_reveal",
  "problem_solution",
  "social_proof",
  "sensory",
  "how_to",
]);
export type HookType = z.infer<typeof HookType>;

export const HOOK_TYPE_LABEL: Readonly<Record<HookType, string>> = {
  question: "Question",
  bold_claim: "Bold claim",
  curiosity_gap: "Curiosity gap",
  visual_reveal: "Visual reveal",
  problem_solution: "Problem → solution",
  social_proof: "Social proof",
  sensory: "Sensory",
  how_to: "How-to",
};

/** The post feature a learning is about (one column of the Analyst's feature table). */
export const LearningMetric = z.enum([
  "hook_sec",
  "hook_type",
  "post_type",
  "pillar",
  "time_bucket",
  "caption_length",
  "hashtag_count",
  "scene_count",
]);
export type LearningMetric = z.infer<typeof LearningMetric>;

export const LEARNING_METRIC_LABEL: Readonly<Record<LearningMetric, string>> = {
  hook_sec: "Hook timing",
  hook_type: "Hook type",
  post_type: "Post type",
  pillar: "Pillar",
  time_bucket: "Time of day",
  caption_length: "Caption length",
  hashtag_count: "Hashtags",
  scene_count: "Scenes",
};

/**
 * Which posts the learning is about, relative to its threshold: `lower` = below it, `higher` = at
 * or above it, `equals` = exactly it (numeric metrics) or one shared category (categorical ones).
 */
export const LearningDirection = z.enum(["higher", "lower", "equals"]);
export type LearningDirection = z.infer<typeof LearningDirection>;

/** Metrics whose value is a number; a learning about one states its threshold. */
export const NUMERIC_LEARNING_METRICS = [
  "hook_sec",
  "time_bucket",
  "caption_length",
  "hashtag_count",
  "scene_count",
] as const satisfies readonly LearningMetric[];

/** Metrics whose value is a category; a learning about one is `equals` with a null threshold. */
export const CATEGORICAL_LEARNING_METRICS = [
  "hook_type",
  "post_type",
  "pillar",
] as const satisfies readonly LearningMetric[];

export function isNumericLearningMetric(metric: LearningMetric): boolean {
  return (NUMERIC_LEARNING_METRICS as readonly LearningMetric[]).includes(metric);
}

/** Where a learning holds (LearningLog.appliesTo): the Strategist only applies it there. */
export const LearningAppliesTo = z.object({
  platforms: z.array(Platform).min(1),
  postTypes: z.array(PostType).min(1),
});
export type LearningAppliesTo = z.infer<typeof LearningAppliesTo>;

/** A learning's scope as the matching helpers read it. */
export interface LearningScope {
  platforms: readonly Platform[];
  postTypes: readonly PostType[];
}

/** A learning's claim about the feature table, without its prose. */
export interface LearningCondition {
  metric: LearningMetric;
  direction: LearningDirection;
  /** The cut-off for numeric metrics; null for categorical ones. */
  threshold: number | null;
}

/** One scored variant as the learning rules read it (the Analyst input's post rows have these). */
export interface LearningFeatureRow {
  postId: string;
  type: PostType;
  platform: Platform;
  hourBucket: number;
  hookSec: number | null;
  hookType: HookType | null;
  pillar: string | null;
  sceneCount: number | null;
  captionLength: number;
  hashtagCount: number;
  score: number;
}

/** The row's value for `metric`; null when the post has none (e.g. no hook timing on a carousel). */
export function learningMetricValue(
  row: LearningFeatureRow,
  metric: LearningMetric,
): number | string | null {
  switch (metric) {
    case "hook_sec":
      return row.hookSec;
    case "hook_type":
      return row.hookType;
    case "post_type":
      return row.type;
    case "pillar":
      return row.pillar;
    case "time_bucket":
      return row.hourBucket;
    case "caption_length":
      return row.captionLength;
    case "hashtag_count":
      return row.hashtagCount;
    case "scene_count":
      return row.sceneCount;
  }
}

/**
 * Whether a numeric row value satisfies the condition (lower: below the threshold; higher: at or
 * above it; equals: exactly it). Null when it can't say: a categorical metric, no threshold, or
 * no value on the row.
 */
export function matchesLearningCondition(
  row: LearningFeatureRow,
  condition: LearningCondition,
): boolean | null {
  if (!isNumericLearningMetric(condition.metric) || condition.threshold === null) return null;
  const value = learningMetricValue(row, condition.metric);
  if (typeof value !== "number") return null;
  switch (condition.direction) {
    case "lower":
      return value < condition.threshold;
    case "higher":
      return value >= condition.threshold;
    case "equals":
      return value === condition.threshold;
  }
}

/** Whether a learning scoped to `appliesTo` holds for a post of `type` on any of `platforms`. */
export function learningAppliesToPost(
  appliesTo: LearningScope,
  post: { type: PostType; platforms: readonly Platform[] },
): boolean {
  return (
    appliesTo.postTypes.includes(post.type) &&
    post.platforms.some((platform) => appliesTo.platforms.includes(platform))
  );
}

/** Whether a learning scoped to `appliesTo` overlaps a brief's platforms and post types. */
export function learningAppliesToBrief(appliesTo: LearningScope, scope: LearningScope): boolean {
  return (
    appliesTo.postTypes.some((type) => scope.postTypes.includes(type)) &&
    appliesTo.platforms.some((platform) => scope.platforms.includes(platform))
  );
}

/** The fewest distinct posts on each side of a lift for it to mean anything. */
export const LIFT_MIN_POSTS_PER_SIDE = 2;

function meanScore(rows: readonly { score: number }[]): number {
  return rows.reduce((sum, row) => sum + row.score, 0) / rows.length;
}

/**
 * The lift a learning's evidence shows, recomputed from the scores (LearningLog.computedLift):
 * the mean score of the variant rows whose post is in `evidencePostIds`, divided by the mean score
 * of every other row. Null when either side has fewer than LIFT_MIN_POSTS_PER_SIDE distinct posts,
 * or the rest scored nothing to divide by. Pure; rows are per variant, so a post on three
 * platforms counts three times toward its side's mean and once toward its size.
 */
export function computeLift(
  rows: readonly { postId: string; score: number }[],
  learning: { evidencePostIds: readonly string[] },
): number | null {
  const evidenceIds = new Set(learning.evidencePostIds);
  const evidence = rows.filter((row) => evidenceIds.has(row.postId));
  const rest = rows.filter((row) => !evidenceIds.has(row.postId));
  const posts = (side: readonly { postId: string }[]) =>
    new Set(side.map((row) => row.postId)).size;
  if (posts(evidence) < LIFT_MIN_POSTS_PER_SIDE || posts(rest) < LIFT_MIN_POSTS_PER_SIDE) {
    return null;
  }
  const restMean = meanScore(rest);
  if (!(restMean > 0)) return null;
  return meanScore(evidence) / restMean;
}
