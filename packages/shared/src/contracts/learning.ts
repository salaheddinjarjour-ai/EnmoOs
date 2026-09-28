import { z } from "zod";
import { Platform, PostType } from "../enums";

/*
 * The learning loop's shared vocabulary (DESIGN §C "Strategist", "Analyst"; §F "Weekly Analyst"):
 * what a learning measures, how its evidence is checked, and computeLift, which the orchestrator
 * uses to recompute every lift the Analyst claims from the scores themselves, so a LearningLog's
 * computedLift never rests on the model's arithmetic or on which posts it chose to cite, and a
 * claim the scores don't back (liftBacksClaim) is never stored or acted on.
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

/**
 * The metrics a post's strategy sets, and so the only learnings the Strategist is offered and can
 * apply (DESIGN §F "Applied learnings"): hook timing through a video's targetHookSec, hook type
 * through its hookType, pillar through its pillar. The rest describe what the Strategist doesn't
 * decide: the post type is the approved plan's, the time of day the Publisher's (SlotScore learns
 * it from the scores themselves), caption length, hashtags and scenes the Copywriter's craft. Those
 * stay in the learnings feed for the team and are never offered to the Strategist nor marked
 * applied, so no insight is used up without a post changing because of it.
 */
export const StrategyLearningMetric = LearningMetric.extract(["hook_sec", "hook_type", "pillar"]);
export type StrategyLearningMetric = z.infer<typeof StrategyLearningMetric>;

export function isStrategyLearningMetric(metric: LearningMetric): metric is StrategyLearningMetric {
  return (StrategyLearningMetric.options as readonly LearningMetric[]).includes(metric);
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

/**
 * A learning as the code measures it: its condition, where it holds, and the posts it cites (which
 * name the category of a categorical learning: the one value they share).
 */
export interface LearningClaim extends LearningCondition {
  appliesTo: LearningScope;
  evidencePostIds: readonly string[];
}

/**
 * Whether a row takes part in a learning's comparison: it has the feature, on one of the
 * learning's platforms and of one of its post types. A post-type learning compares its type with
 * the other types on those platforms, so the type filter doesn't narrow its comparison.
 */
export function inLearningScope(
  row: LearningFeatureRow,
  learning: LearningCondition & { appliesTo: LearningScope },
): boolean {
  if (learningMetricValue(row, learning.metric) === null) return false;
  if (!learning.appliesTo.platforms.includes(row.platform)) return false;
  return learning.metric === "post_type" || learning.appliesTo.postTypes.includes(row.type);
}

/**
 * The category a categorical learning is about: the one value its cited posts' rows share
 * (LearningLog.category, stored with the learning so the Strategist can act on it). Null for a
 * numeric learning, or when the cited rows don't share exactly one non-null value.
 */
export function learningCategory(
  rows: readonly LearningFeatureRow[],
  learning: LearningClaim,
): string | null {
  if (isNumericLearningMetric(learning.metric)) return null;
  const cited = new Set(learning.evidencePostIds);
  const values = new Set(
    rows
      .filter((row) => cited.has(row.postId))
      .map((row) => learningMetricValue(row, learning.metric)),
  );
  const [value] = values;
  return values.size === 1 && typeof value === "string" ? value : null;
}

/** The two sides of a learning's comparison over a feature table. */
export interface LearningSplit<Row> {
  /** The rows (variants) the learning describes, in table order. */
  evidence: Row[];
  /** Every other row in the learning's scope. */
  rest: Row[];
  /** The distinct posts of `evidence`, in table order: what the evidence has to cite. */
  evidencePostIds: string[];
}

/**
 * Splits the rows in the learning's scope (inLearningScope) into those its condition describes
 * (numeric: matchesLearningCondition; categorical: its category) and the rest. The split is read
 * off the table, never off the posts the learning cites, so a lift can't be steered by citing only
 * the best matches. Null when the condition can't be judged: a numeric metric without a
 * threshold, a categorical one that isn't `equals` with a null threshold, or cited posts that
 * don't share one category.
 */
export function learningSplit<Row extends LearningFeatureRow>(
  rows: readonly Row[],
  learning: LearningClaim,
): LearningSplit<Row> | null {
  const numeric = isNumericLearningMetric(learning.metric);
  if (numeric && learning.threshold === null) return null;
  if (!numeric && (learning.direction !== "equals" || learning.threshold !== null)) return null;
  const category = learningCategory(rows, learning);
  if (!numeric && category === null) return null;
  const fits = (row: Row) =>
    numeric
      ? matchesLearningCondition(row, learning) === true
      : learningMetricValue(row, learning.metric) === category;
  const evidence: Row[] = [];
  const rest: Row[] = [];
  for (const row of rows) {
    if (!inLearningScope(row, learning)) continue;
    (fits(row) ? evidence : rest).push(row);
  }
  return { evidence, rest, evidencePostIds: [...new Set(evidence.map((row) => row.postId))] };
}

/** The fewest distinct posts on each side of a lift for it to mean anything. */
export const LIFT_MIN_POSTS_PER_SIDE = 2;

function meanScore(rows: readonly { score: number }[]): number {
  return rows.reduce((sum, row) => sum + row.score, 0) / rows.length;
}

const postCount = (side: readonly { postId: string }[]) =>
  new Set(side.map((row) => row.postId)).size;

/**
 * The lift a learning shows, recomputed from the scores (LearningLog.computedLift): over its
 * learningSplit, the mean score of the rows it describes divided by the mean score of the other
 * rows in its scope (fast-hook videos against slow-hook videos, not against carousels). Null when
 * the split can't be made, either side has fewer than LIFT_MIN_POSTS_PER_SIDE distinct posts, or
 * the rest scored nothing to divide by. Pure; rows are per variant, so a post on three platforms
 * counts three times toward its side's mean and once toward its size.
 */
export function computeLift(
  rows: readonly LearningFeatureRow[],
  learning: LearningClaim,
): number | null {
  const split = learningSplit(rows, learning);
  if (!split) return null;
  const { evidence, rest } = split;
  if (postCount(evidence) < LIFT_MIN_POSTS_PER_SIDE || postCount(rest) < LIFT_MIN_POSTS_PER_SIDE) {
    return null;
  }
  const restMean = meanScore(rest);
  if (!(restMean > 0)) return null;
  return meanScore(evidence) / restMean;
}

/**
 * The least recomputed lift a learning is kept and acted on with: the posts it describes scored at
 * least 10% above the rest of its scope. A learning tells the Strategist to make more posts like its
 * evidence (a hook-timing one is enforced through targetHookSec), so one whose posts did no better,
 * or worse, would push the next campaign away from what the scores show performs.
 */
export const LEARNING_MIN_LIFT = 1.1;

/**
 * Whether the scores back a learning: the Analyst claimed its posts did better than the rest
 * (claimedLift above 1) and the lift recomputed from the table (computeLift) agrees, by at least
 * LEARNING_MIN_LIFT. A claim the scores contradict, or a gap too small to act on, is not stored and
 * never reaches the Strategist; an overstated one that still holds is kept with both numbers.
 */
export function liftBacksClaim(claimedLift: number, computedLift: number): boolean {
  return claimedLift > 1 && computedLift >= LEARNING_MIN_LIFT;
}
