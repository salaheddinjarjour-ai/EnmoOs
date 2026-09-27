import {
  ANALYST_LIMITS,
  HOOK_TYPE_LABEL,
  PLATFORM_LABEL,
  Platform,
  PostType,
  SLOT_RULES,
  compileBannedWords,
  computeLift,
  learningMetricValue,
  learningSplit,
  median,
  type AnalystInput,
  type AnalystLearning,
  type AnalystOutput,
  type AnalystPost,
  type Confidence,
  type HookType,
  type LearningAppliesTo,
  type LearningCondition,
  type LearningMetric,
} from "@enmo/shared";
import { joinList } from "./text";

/*
 * analyst.weekly for MockLlm: a real, if simple, analysis. It splits the week's posts every way
 * the feature table allows (hook timing at a few round thresholds, hook type, post type, pillar,
 * time bucket, caption length, hashtags, scenes), cites exactly the posts the code will measure
 * (learningSplit) and the lift it will recompute (computeLift), and reports the strongest split
 * per metric, strongest first, skipping what earlier reports already said. On SyntheticMetrics
 * data the hook-timing split under 1.2s comes out on top, as it should, and it holds for every
 * video type and platform the week measured a hook on, not only the ones its evidence happened to
 * be.
 */

/** Round thresholds a hook-timing learning may name, in seconds. */
const HOOK_THRESHOLDS = [0.8, 1, 1.2, 1.5, 2, 2.5] as const;
/** Weaker splits aren't worth the Strategist's attention. */
const MIN_REPORTED_LIFT = 1.3;
/** At most this many learnings a week, so the strongest ones stand out. */
const MAX_REPORTED = 3;

interface Candidate extends LearningCondition {
  /** The category an `equals` split on a categorical metric groups by. */
  category: string | null;
}

interface Split extends Candidate {
  appliesTo: LearningAppliesTo;
  evidencePostIds: string[];
  lift: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function candidateSplits(rows: readonly AnalystPost[]): Candidate[] {
  const candidates: Candidate[] = [];
  const numeric = (metric: LearningMetric, thresholds: readonly number[]) => {
    for (const threshold of thresholds) {
      for (const direction of ["lower", "higher"] as const) {
        candidates.push({ metric, direction, threshold, category: null });
      }
    }
  };
  const categorical = (metric: LearningMetric) => {
    for (const value of new Set(rows.map((row) => learningMetricValue(row, metric)))) {
      if (value === null) continue;
      candidates.push({
        metric,
        direction: "equals",
        threshold: null,
        category: String(value),
      });
    }
  };
  const medianOf = (metric: LearningMetric) => {
    const values = rows
      .map((row) => learningMetricValue(row, metric))
      .filter((value): value is number => typeof value === "number");
    const middle = median(values);
    return middle === null ? [] : [Math.round(middle)];
  };

  numeric("hook_sec", HOOK_THRESHOLDS);
  categorical("hook_type");
  categorical("post_type");
  categorical("pillar");
  for (const bucket of new Set(rows.map((row) => row.hourBucket))) {
    candidates.push({
      metric: "time_bucket",
      direction: "equals",
      threshold: bucket,
      category: null,
    });
  }
  numeric("caption_length", medianOf("caption_length"));
  numeric("hashtag_count", medianOf("hashtag_count"));
  numeric("scene_count", medianOf("scene_count"));
  return candidates;
}

function hours(bucket: number): string {
  const from = bucket * SLOT_RULES.bucketHours;
  const pad = (hour: number) => String(hour).padStart(2, "0");
  return `${pad(from)}:00–${pad(from + SLOT_RULES.bucketHours - 1)}:59`;
}

function side(split: Split, unit: string): string {
  return split.direction === "lower"
    ? `under ${split.threshold}${unit}`
    : `of ${split.threshold}${unit} or more`;
}

function describe(split: Split, lift: string): { takeaway: string; recommendation: string } {
  switch (split.metric) {
    case "hook_sec": {
      const aim =
        split.direction === "lower"
          ? `before ${split.threshold}s (about ${Math.min(1, Math.round((split.threshold! - 0.2) * 10) / 10)}s)`
          : `at ${split.threshold}s or later`;
      return {
        takeaway: `Hooks landing ${split.direction === "lower" ? "under" : "at or after"} ${split.threshold}s scored ${lift}× the rest.`,
        recommendation: `Land every video's hook ${aim}.`,
      };
    }
    case "hook_type": {
      const label = HOOK_TYPE_LABEL[split.category as HookType] ?? split.category;
      return {
        takeaway: `${label} hooks scored ${lift}× the rest.`,
        recommendation: `Lead with ${label.toLowerCase()} hooks where they fit the angle.`,
      };
    }
    case "post_type":
      return {
        takeaway: `${split.category} posts scored ${lift}× the rest.`,
        recommendation: `Give ${split.category} posts the campaign's strongest ideas.`,
      };
    case "pillar":
      return {
        takeaway: `The "${split.category}" pillar scored ${lift}× the rest.`,
        recommendation: `Weight the next campaign toward the "${split.category}" pillar.`,
      };
    case "time_bucket":
      return {
        takeaway: `Posts going out ${hours(split.threshold!)} scored ${lift}× the rest.`,
        recommendation: `Favour the ${hours(split.threshold!)} window when scheduling.`,
      };
    case "caption_length":
      return {
        takeaway: `Captions ${side(split, " characters")} scored ${lift}× the rest.`,
        recommendation: `Keep captions ${side(split, " characters")}.`,
      };
    case "hashtag_count":
      return {
        takeaway: `Posts with hashtag counts ${side(split, "")} scored ${lift}× the rest.`,
        recommendation: `Use hashtag counts ${side(split, "")}.`,
      };
    case "scene_count":
      return {
        takeaway: `Videos with scene counts ${side(split, "")} scored ${lift}× the rest.`,
        recommendation: `Script videos with scene counts ${side(split, "")}.`,
      };
  }
}

function confidenceOf(lift: number, evidencePosts: number): Confidence {
  if (lift >= 2 && evidencePosts >= 3) return "HIGH";
  if (lift >= 1.5) return "MEDIUM";
  return "LOW";
}

/**
 * Where a candidate holds. A post type's finding is about that type where it ran; a time bucket's
 * about the platforms it was seen on, for any type; any other feature's about every post that has
 * it (hook timing and scenes are a video's). The lift then compares exactly the rows in that scope.
 */
function scopeOf(candidate: Candidate, rows: readonly AnalystPost[]): LearningAppliesTo {
  const seenOn = (fits: (row: AnalystPost) => boolean) =>
    new Set(rows.filter(fits).map((row) => row.platform));
  const scoped = (() => {
    switch (candidate.metric) {
      case "post_type":
        return rows.filter((row) => row.type === candidate.category);
      case "time_bucket": {
        const platforms = seenOn((row) => row.hourBucket === candidate.threshold);
        return rows.filter((row) => platforms.has(row.platform));
      }
      case "hook_sec":
      case "hook_type":
      case "pillar":
      case "caption_length":
      case "hashtag_count":
      case "scene_count":
        return rows.filter((row) => learningMetricValue(row, candidate.metric) !== null);
    }
  })();
  return {
    platforms: Platform.options.filter((platform) =>
      scoped.some((row) => row.platform === platform),
    ),
    postTypes: PostType.options.filter((type) => scoped.some((row) => row.type === type)),
  };
}

/** The candidate measured as the code will measure it: its evidence and lift, or null. */
function measure(candidate: Candidate, rows: readonly AnalystPost[]): Split | null {
  const appliesTo = scopeOf(candidate, rows);
  if (appliesTo.platforms.length === 0 || appliesTo.postTypes.length === 0) return null;
  // A categorical claim names its category through the posts it cites.
  const claimed = {
    ...candidate,
    appliesTo,
    evidencePostIds:
      candidate.category === null
        ? []
        : rows
            .filter((row) => learningMetricValue(row, candidate.metric) === candidate.category)
            .map((row) => row.postId),
  };
  const split = learningSplit(rows, claimed);
  if (!split) return null;
  const evidence = { ...claimed, evidencePostIds: split.evidencePostIds };
  const lift = computeLift(rows, evidence);
  return lift === null ? null : { ...evidence, lift };
}

function toLearning(split: Split): AnalystLearning {
  const { takeaway, recommendation } = describe(split, split.lift.toFixed(1));
  return {
    takeaway,
    metric: split.metric,
    direction: split.direction,
    threshold: split.threshold,
    claimedLift: round2(split.lift),
    evidencePostIds: split.evidencePostIds,
    appliesTo: split.appliesTo,
    recommendation,
    confidence: confidenceOf(split.lift, split.evidencePostIds.length),
  };
}

/** One client's week, however often it is re-run. */
export function analystSubject(input: AnalystInput): unknown {
  return { clientId: input.client.id, weekOf: input.weekOf };
}

export function mockAnalysis(input: AnalystInput): AnalystOutput {
  const rows = input.posts;
  const said = new Set(input.priorLearnings.map((prior) => `${prior.metric}:${prior.direction}`));

  const strongest = new Map<LearningMetric, Split>();
  for (const candidate of candidateSplits(rows)) {
    if (said.has(`${candidate.metric}:${candidate.direction}`)) continue;
    const split = measure(candidate, rows);
    if (!split || split.evidencePostIds.length < ANALYST_LIMITS.evidenceMin) continue;
    if (split.lift < MIN_REPORTED_LIFT) continue;
    const best = strongest.get(split.metric);
    if (!best || split.lift > best.lift) strongest.set(split.metric, split);
  }
  // A finding it can't put without one of the client's banned words (a pillar's name, say) is left
  // unsaid rather than failing the week's report.
  const banned = compileBannedWords(input.client.bannedWords);
  const sayable = (learning: AnalystLearning) =>
    banned.find(`${learning.takeaway} ${learning.recommendation}`).length === 0;
  const learnings = [...strongest.values()]
    .sort((a, b) => b.lift - a.lift)
    .map(toLearning)
    .filter(sayable)
    .slice(0, MAX_REPORTED);

  const postCount = new Set(rows.map((row) => row.postId)).size;
  const meanScore =
    rows.length > 0 ? rows.reduce((sum, row) => sum + row.score, 0) / rows.length : null;
  const platforms = joinList(
    [...new Set(rows.map((row) => row.platform))].map((platform) => PLATFORM_LABEL[platform]),
  );
  const summary = [
    `${postCount} posts (${rows.length} platform variants${platforms ? ` on ${platforms}` : ""}) were scored for the week of ${input.weekOf}.`,
    meanScore === null
      ? "Nothing was scored this week."
      : `The mean score was ${meanScore.toFixed(2)} against the account baseline of 1.00.`,
    learnings.length > 0
      ? `Strongest pattern: ${learnings[0]!.takeaway}`
      : "No pattern was strong enough to report; keep varying hooks and formats.",
  ].join(" ");
  const strategistBrief =
    learnings.length > 0
      ? `Act on: ${learnings.map((learning) => learning.recommendation).join(" ")} Keep testing everything else.`
      : "No clear winner yet: keep hooks, formats and pillars varied so next week's table can tell them apart.";

  return { summary, learnings, strategistBrief };
}
