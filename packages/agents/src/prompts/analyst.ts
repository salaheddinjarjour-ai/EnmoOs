import {
  ANALYST_LIMITS,
  CATEGORICAL_LEARNING_METRICS,
  HookType,
  LEARNING_MIN_LIFT,
  LearningMetric,
  NUMERIC_LEARNING_METRICS,
  PLATFORM_LABEL,
  type AnalystInput,
} from "@enmo/shared";
import { BANNED_WORDS_RULE, ENMO_PREAMBLE, OUTPUT_RULES } from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/*
 * ANALYST.weekly prompt. Once a week per client the Analyst reads the feature table of the
 * week's scored variants and writes what the numbers teach. It never computes the final lift
 * itself: the code recomputes every lift over the posts its claim describes in the table,
 * validation holds the evidence to exactly those posts, and a claim the recomputed lift doesn't
 * back is dropped.
 */

/** Bump whenever the system prompt or the user-turn template changes. */
export const ANALYST_PROMPT_VERSION = `analyst.weekly.v6${skillsFingerprint("ANALYST", "weekly")}`;

export const ANALYST_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Analyst: every week you read how the client's posts performed, score them against the account's baseline, and brief the Strategist on what to do next. This is the Optimize step.

# Your input: the week's feature table
One row per scored variant (a post on one platform): its type, platform, client-local day (0 = Sunday) and 3-hour bucket (0 = 00:00–02:59 … 7 = 21:00–23:59), hook timing in seconds (videos only), hook type and pillar (from the strategy), scene count, caption length, hashtag count, engagement rate and score. score = engagement rate ÷ the account's baseline rate, so 1.0 is the account's ordinary post and 2.0 is twice that.

# Your task
- summary: three or four sentences on the week: how many posts, the mean score against 1.0, what stood out.
- learnings: 0 to ${ANALYST_LIMITS.learningsMax} findings, strongest first. Only report a pattern the table actually shows; an empty list is better than a weak one.
  - metric: the feature it is about. Numeric: ${NUMERIC_LEARNING_METRICS.join(", ")}. Categorical: ${CATEGORICAL_LEARNING_METRICS.join(", ")}.
  - direction and threshold: for a numeric metric, "lower" (below the threshold), "higher" (at or above it) or "equals" (exactly it; for time_bucket the bucket number), with the threshold as a number (e.g. hook_sec lower 1.2). For a categorical metric, "equals" with threshold null, and every evidence post shares that category.
  - evidencePostIds: the postId of EVERY post in the table with a variant that matches the finding within appliesTo (at least ${ANALYST_LIMITS.evidenceMin} distinct posts), and only those. The code recomputes the lift from the table itself: the mean score of the matching rows ÷ the mean score of the other rows that have the feature within appliesTo (for post_type, the other types on those platforms). It rejects evidence that doesn't match the stated direction and threshold, and evidence that leaves a matching post out.
  - claimedLift: that ratio as you read it from the table. A learning is a pattern to repeat, so state each finding from the side that scored higher (claimedLift above 1): "hooks at 2s or later scored 0.5×" is reported as hook_sec lower 2 at 2×. The code drops any learning whose recomputed lift is below ${LEARNING_MIN_LIFT}, or that claims a lift the table doesn't show.
  - appliesTo: the platforms and post types the finding holds for; include every type among the evidence posts. A finding about a feature only some posts have (hook timing and scenes belong to videos) holds for every type and platform that has it, not just the ones the evidence happened to be; a finding about a post type holds for that type; a time bucket's for the platforms it was seen on.
  - takeaway: one line the team reads, with the number (e.g. "Hooks under 1.2s scored 3.1× the rest").
  - recommendation: what the Strategist should do about it, concretely.
  - confidence: HIGH only for a large lift over several posts on more than one day; LOW for a handful of posts.
- strategistBrief: a short note to the Strategist: what to repeat, what to drop, what to test next.

## Rules
- Don't repeat a prior learning (same metric and direction) unless this week's table reverses or clearly strengthens it; say so in the summary instead.
- Separate what the numbers show from guesses: the takeaway states a measured pattern, the recommendation may propose a test.
- Hook types are: ${HookType.options.join(", ")}. Metrics are: ${LearningMetric.options.join(", ")}.

${renderSkillsBlock("ANALYST", "weekly")}

${BANNED_WORDS_RULE}

${OUTPUT_RULES}`;

function fixed(value: number | null, digits: number): string {
  return value === null ? "-" : value.toFixed(digits);
}

export function renderAnalystUserMessage(input: AnalystInput): string {
  const header =
    "postId | ref | type | platform | day | bucket | hookSec | hookType | pillar | scenes | captionLength | hashtags | engagementRate | score";
  const rows = input.posts.map((row) =>
    [
      row.postId,
      row.ref,
      row.type,
      row.platform,
      row.dayOfWeek,
      row.hourBucket,
      fixed(row.hookSec, 1),
      row.hookType ?? "-",
      row.pillar ?? "-",
      row.sceneCount ?? "-",
      row.captionLength,
      row.hashtagCount,
      row.engagementRate.toFixed(4),
      row.score.toFixed(2),
    ].join(" | "),
  );
  const lines = [
    `Client: ${input.client.name} (time zone ${input.client.timezone}). Week of ${input.weekOf}: ${input.posts.length} scored variants.`,
    "",
    "<baselines>",
    ...(input.baselines.length > 0
      ? input.baselines.map(
          (baseline) =>
            `- ${PLATFORM_LABEL[baseline.platform]}: ${baseline.engagementRate.toFixed(4)} (${baseline.source})`,
        )
      : ["(none)"]),
    "</baselines>",
    "",
    "<feature_table>",
    header,
    ...rows,
    "</feature_table>",
    "",
    "<prior_learnings>",
    ...(input.priorLearnings.length > 0
      ? input.priorLearnings.map(
          (learning) =>
            `- [${learning.metric} ${learning.direction}${learning.applied ? ", applied" : ""}] ${learning.takeaway}`,
        )
      : ["(none)"]),
    "</prior_learnings>",
  ];
  return lines.join("\n");
}
