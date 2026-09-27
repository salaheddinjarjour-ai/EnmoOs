import { z } from "zod";
import { compileBannedWords, type BannedWordMatcher } from "../banned-words";
import { Confidence, Platform, PostType } from "../enums";
import { Id, IsoDate, IsoDateTime } from "../dto/common";
import { BaselineSource } from "../metrics";
import { SLOT_HOUR_BUCKETS } from "../platform-rules";
import type { Issue } from "./issues";
import {
  HookType,
  LearningAppliesTo,
  LearningDirection,
  LearningMetric,
  isNumericLearningMetric,
  learningMetricValue,
  learningSplit,
  matchesLearningCondition,
} from "./learning";

/*
 * ANALYST.weekly contract (DESIGN §C "Analyst", §F "Weekly Analyst"). Every Monday (or on demand)
 * the Analyst reads one client's feature table for the week: one row per scored variant, with the
 * features a learning can be about and the score (engagement rate / the account's baseline). It
 * writes a summary, up to ANALYST_LIMITS.learningsMax learnings with the posts that show them, and
 * a brief for the Strategist. Code then recomputes each learning's lift over the posts its claim
 * describes in the table (computeLift) and stores both. Output follows the structured-output rules in ./common.ts; the
 * evidence rules live in validateAnalyst.
 */

export const ANALYST_LIMITS = {
  learningsMax: 5,
  /** Distinct posts a learning's evidence must name. */
  evidenceMin: 2,
  /** A client with fewer scored posts in the week is not analysed that week. */
  minScoredPosts: 4,
  priorLearningsMax: 20,
  takeawayMaxChars: 200,
  recommendationMaxChars: 400,
} as const;

/* ─── Input ─────────────────────────────────────────────────────────────────────────────────── */

export const AnalystClient = z.object({
  id: Id,
  name: z.string(),
  /** Days, hours and weeks in the table are the client's local ones. */
  timezone: z.string(),
  /**
   * Never used in anything the Analyst writes: its notes reach the campaign threads, the learnings
   * feed and the Strategist.
   */
  bannedWords: z.array(z.string()),
});
export type AnalystClient = z.infer<typeof AnalystClient>;

/** The account baseline each score was measured against. */
export const AnalystBaseline = z.object({
  platform: Platform,
  engagementRate: z.number().nonnegative(),
  source: BaselineSource,
});
export type AnalystBaseline = z.infer<typeof AnalystBaseline>;

/** One scored variant: a row of the feature table. */
export const AnalystPost = z.object({
  postId: Id,
  ref: z.string(),
  type: PostType,
  platform: Platform,
  publishedAt: IsoDateTime,
  /** Client-local SlotScore bucket, 0 = 00:00–02:59 … 7 = 21:00–23:59. */
  hourBucket: z
    .int()
    .min(0)
    .max(SLOT_HOUR_BUCKETS - 1),
  /** Client-local, 0 = Sunday. */
  dayOfWeek: z.int().min(0).max(6),
  /** When the script's hook lands (videos); null for posts without a script. */
  hookSec: z.number().nonnegative().nullable(),
  /** From the strategy, when the post had one. */
  hookType: HookType.nullable(),
  pillar: z.string().nullable(),
  sceneCount: z.int().nonnegative().nullable(),
  captionLength: z.int().nonnegative(),
  hashtagCount: z.int().nonnegative(),
  /** Engagement rate / baseline; 1.0 = the account's ordinary post. */
  score: z.number().nonnegative(),
  engagementRate: z.number().nonnegative(),
});
export type AnalystPost = z.infer<typeof AnalystPost>;

/** What earlier reports already said, so the Analyst doesn't repeat itself. */
export const PriorLearning = z.object({
  takeaway: z.string(),
  metric: LearningMetric,
  direction: LearningDirection,
  applied: z.boolean(),
});
export type PriorLearning = z.infer<typeof PriorLearning>;

export const AnalystInput = z.object({
  client: AnalystClient,
  /** The client-local Monday the week starts on (AnalystReport.weekOf). */
  weekOf: IsoDate,
  baselines: z.array(AnalystBaseline),
  posts: z.array(AnalystPost),
  priorLearnings: z.array(PriorLearning).max(ANALYST_LIMITS.priorLearningsMax),
});
export type AnalystInput = z.infer<typeof AnalystInput>;

/* ─── Output ────────────────────────────────────────────────────────────────────────────────── */

export const AnalystLearning = z.object({
  /** One line the team reads, e.g. "Hooks under 1.2s scored 3× the rest." */
  takeaway: z.string().min(1).max(ANALYST_LIMITS.takeawayMaxChars),
  metric: LearningMetric,
  direction: LearningDirection,
  /** The cut-off for numeric metrics (e.g. 1.2 for hook_sec); null for categorical ones. */
  threshold: z.number().nullable(),
  /**
   * Mean score of the evidence posts ÷ mean score of the other posts with the feature within
   * appliesTo, as the Analyst read it.
   */
  claimedLift: z.number().min(0),
  /** Every post in the table the learning describes within appliesTo, and only those (postIds). */
  evidencePostIds: z.array(z.string()).min(ANALYST_LIMITS.evidenceMin),
  appliesTo: LearningAppliesTo,
  /** What the Strategist should do about it. */
  recommendation: z.string().min(1).max(ANALYST_LIMITS.recommendationMaxChars),
  confidence: Confidence,
});
export type AnalystLearning = z.infer<typeof AnalystLearning>;

export const AnalystOutput = z.object({
  summary: z.string().min(1),
  learnings: z.array(AnalystLearning).max(ANALYST_LIMITS.learningsMax),
  /** Read by the next Strategist call for this client. */
  strategistBrief: z.string(),
});
export type AnalystOutput = z.infer<typeof AnalystOutput>;

/* ─── Validation ────────────────────────────────────────────────────────────────────────────── */

function describe(metric: LearningMetric, value: number | string | null): string {
  return value === null ? `no ${metric}` : `${metric} ${value}`;
}

/** Why a learning's condition can't be judged at all; the evidence checks wait until it can. */
function conditionIssues(
  learning: AnalystLearning,
  cited: readonly AnalystPost[],
  path: string,
): Issue[] {
  const { metric } = learning;
  if (!isNumericLearningMetric(metric)) {
    if (learning.direction !== "equals" || learning.threshold !== null) {
      return [
        {
          path: `${path}.direction`,
          message: `${metric} is a category: use direction "equals" with threshold null, and let the evidence posts share the category.`,
        },
      ];
    }
    const values = new Set(cited.map((row) => learningMetricValue(row, metric)));
    if (values.has(null) || values.size !== 1) {
      return [
        {
          path: `${path}.evidencePostIds`,
          message: `The evidence posts must share one ${metric}; these have ${[...values].map((value) => value ?? "none").join(", ")}.`,
        },
      ];
    }
    return [];
  }
  if (learning.threshold === null) {
    return [
      {
        path: `${path}.threshold`,
        message: `${metric} is numeric: give the threshold the learning is about.`,
      },
    ];
  }
  if (metric === "time_bucket" && learning.direction === "equals") {
    const bucket = learning.threshold;
    if (!Number.isInteger(bucket) || bucket < 0 || bucket >= SLOT_HOUR_BUCKETS) {
      return [
        {
          path: `${path}.threshold`,
          message: `A time bucket is an integer from 0 to ${SLOT_HOUR_BUCKETS - 1}.`,
        },
      ];
    }
  }
  return [];
}

/**
 * The cited posts against the table: each must have a variant that fits the claim (for a numeric
 * metric: on the stated side of the threshold), within appliesTo, and every post with such a
 * variant must be cited, since the code measures the lift over all of them (learningSplit).
 */
function evidenceIssues(
  learning: AnalystLearning,
  table: readonly AnalystPost[],
  citedIds: ReadonlySet<string>,
  path: string,
): Issue[] {
  const split = learningSplit(table, learning);
  if (!split) return [];
  const issues: Issue[] = [];
  const { metric } = learning;
  const cited = table.filter((row) => citedIds.has(row.postId));
  // A categorical learning's cited rows all share its category (conditionIssues), so all fit.
  const fits = (row: AnalystPost) =>
    !isNumericLearningMetric(metric) || matchesLearningCondition(row, learning) === true;

  const misfits = new Set<string>();
  const outside: string[] = [];
  const measured = new Set(split.evidencePostIds);
  for (const postId of citedIds) {
    const rows = cited.filter((row) => row.postId === postId);
    if (!rows.some(fits)) {
      for (const row of rows) {
        misfits.add(`${postId} (${describe(metric, learningMetricValue(row, metric))})`);
      }
    } else if (
      !measured.has(postId) &&
      rows.some((row) => metric === "post_type" || learning.appliesTo.postTypes.includes(row.type))
    ) {
      // Its type is covered (or doesn't matter): none of its fitting variants is on a listed platform.
      outside.push(postId);
    }
  }
  if (misfits.size > 0) {
    const side =
      learning.direction === "lower"
        ? `below ${learning.threshold}`
        : learning.direction === "higher"
          ? `at or above ${learning.threshold}`
          : `equal to ${learning.threshold}`;
    issues.push({
      path: `${path}.evidencePostIds`,
      message: `Evidence must have ${metric} ${side}; these don't: ${[...misfits].join(", ")}.`,
    });
  }
  if (outside.length > 0) {
    issues.push({
      path: `${path}.appliesTo.platforms`,
      message: `${outside.join(", ")} fit the finding only on platforms appliesTo doesn't list; add those platforms or leave the posts out.`,
    });
  }
  const leftOut = split.evidencePostIds.filter((postId) => !citedIds.has(postId));
  if (leftOut.length > 0) {
    issues.push({
      path: `${path}.evidencePostIds`,
      message: `The lift is measured over every post the finding describes within appliesTo; these fit it too and must be cited: ${leftOut.join(", ")}.`,
    });
  }
  return issues;
}

/** The client's banned words in anything the Analyst wrote. */
function bannedWordIssues(output: AnalystOutput, matcher: BannedWordMatcher): Issue[] {
  const issues: Issue[] = [];
  const check = (path: string, text: string) => {
    for (const hit of matcher.find(text)) {
      const as = hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`;
      issues.push({
        path,
        message: `Uses the banned word "${hit.term}"${as}. Rewrite without it.`,
      });
    }
  };
  check("summary", output.summary);
  output.learnings.forEach((learning, l) => {
    check(`learnings[${l}].takeaway`, learning.takeaway);
    check(`learnings[${l}].recommendation`, learning.recommendation);
  });
  check("strategistBrief", output.strategistBrief);
  return issues;
}

/**
 * ANALYST.weekly business rules; [] when the report can be stored. Each learning's evidence names
 * at least ANALYST_LIMITS.evidenceMin distinct posts of the input, and exactly those with a variant
 * the claim describes within its appliesTo (for a numeric metric: the value is on the stated side
 * of the threshold; for a categorical one: they share one category, direction "equals", threshold
 * null), the same posts computeLift measures; its appliesTo lists no duplicates and covers the
 * evidence posts' types. Nothing it writes uses the client's banned words.
 */
export function validateAnalyst(input: AnalystInput, output: AnalystOutput): Issue[] {
  const issues: Issue[] = [];
  const rowsByPost = new Map<string, AnalystPost[]>();
  for (const row of input.posts) {
    rowsByPost.set(row.postId, [...(rowsByPost.get(row.postId) ?? []), row]);
  }

  output.learnings.forEach((learning, l) => {
    const path = `learnings[${l}]`;
    const evidence: AnalystPost[] = [];
    const seen = new Set<string>();
    let unknown = false;
    learning.evidencePostIds.forEach((id, e) => {
      const rows = rowsByPost.get(id);
      if (!rows) {
        unknown = true;
        issues.push({
          path: `${path}.evidencePostIds[${e}]`,
          message: `There is no post "${id}" in the table; cite postId values from the input.`,
        });
        return;
      }
      if (seen.has(id)) {
        issues.push({
          path: `${path}.evidencePostIds[${e}]`,
          message: `Post ${id} is listed twice.`,
        });
        return;
      }
      seen.add(id);
      evidence.push(...rows);
    });
    if (!unknown && seen.size < ANALYST_LIMITS.evidenceMin) {
      issues.push({
        path: `${path}.evidencePostIds`,
        message: `A learning needs at least ${ANALYST_LIMITS.evidenceMin} distinct posts as evidence.`,
      });
    }
    if (evidence.length > 0) {
      const condition = conditionIssues(learning, evidence, path);
      issues.push(
        ...(condition.length > 0 ? condition : evidenceIssues(learning, input.posts, seen, path)),
      );
    }

    const { platforms, postTypes } = learning.appliesTo;
    if (new Set(platforms).size !== platforms.length) {
      issues.push({ path: `${path}.appliesTo.platforms`, message: "List each platform once." });
    }
    if (new Set(postTypes).size !== postTypes.length) {
      issues.push({ path: `${path}.appliesTo.postTypes`, message: "List each post type once." });
    }
    const uncovered = [...new Set(evidence.map((row) => row.type))].filter(
      (type) => !postTypes.includes(type),
    );
    if (uncovered.length > 0) {
      issues.push({
        path: `${path}.appliesTo.postTypes`,
        message: `The evidence includes ${uncovered.join(", ")} posts; include their types.`,
      });
    }
  });
  issues.push(...bannedWordIssues(output, compileBannedWords(input.client.bannedWords)));
  return issues;
}
