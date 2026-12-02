import { t, tPlural } from "@/i18n";
import {
  SLOT_RULES,
  isNumericLearningMetric,
  isStrategyLearningMetric,
  type AnalyzeClientResponse,
  type LearningDto,
} from "@enmo/shared";
import { LEARNING_METRIC_LABEL } from "@/i18n/shared";
import { formatVsUsual } from "@/components/results/results-model";
import { formatWeek } from "./growth-model";

/*
 * The learnings feed as plain data: how a learning's condition, lift and standing read, and what
 * "Run analysis now" reports back. Pure, so it is unit-tested.
 */

/** 2.9437 → "2.9×": a ratio is written as Results writes it, everywhere. */
export function formatLift(lift: number): string {
  return formatVsUsual(lift);
}

/**
 * How far the Analyst's claim is from what the scores show (the lift recomputed in code). Past
 * this share either way the feed says so: the claim is the model's, the measured lift is ours.
 */
export const LIFT_TOLERANCE = 0.1;

export type LiftCheck = "matches" | "overstated" | "understated";

export function liftCheck(learning: Pick<LearningDto, "claimedLift" | "computedLift">): LiftCheck {
  const { claimedLift, computedLift } = learning;
  if (computedLift < claimedLift * (1 - LIFT_TOLERANCE)) return "overstated";
  if (computedLift > claimedLift * (1 + LIFT_TOLERANCE)) return "understated";
  return "matches";
}

const pad = (hour: number) => String(hour).padStart(2, "0");

/** A time bucket as the hours it covers: 6 → "18:00–20:59". */
export function bucketHours(bucket: number): string {
  const from = bucket * SLOT_RULES.bucketHours;
  return `${pad(from)}:00–${pad(from + SLOT_RULES.bucketHours - 1)}:59`;
}

const NUMERIC_UNIT: Partial<Record<LearningDto["metric"], string>> = {
  hook_sec: " s",
  caption_length: " characters",
  hashtag_count: " hashtags",
  scene_count: " scenes",
};

/**
 * The condition as a short tag: "Hook timing under 1.2 s", "Time of day 18:00–20:59",
 * "Hashtags 5 hashtags or more". Categorical learnings name their category in the takeaway, so
 * their tag is the metric alone.
 */
export function conditionLabel(
  learning: Pick<LearningDto, "metric" | "direction" | "threshold">,
): string {
  const label = LEARNING_METRIC_LABEL[learning.metric];
  const { threshold } = learning;
  if (!isNumericLearningMetric(learning.metric) || threshold === null) return label;
  if (learning.metric === "time_bucket") return `${label} ${bucketHours(threshold)}`;
  const value = `${threshold}${NUMERIC_UNIT[learning.metric] ?? ""}`;
  switch (learning.direction) {
    case "lower":
      return t("{label} under {value}", { label, value });
    case "higher":
      return t("{label} {value} or more", { label, value });
    case "equals":
      return `${label} ${value}`;
  }
}

/**
 * Where a learning stands: applied by a Strategist, waiting for the next brief's (what a post's
 * strategy sets: hook timing, hook type, pillar), or the team's to weigh, since the Strategist
 * never sets what it is about and so never applies it.
 */
export type LearningStanding =
  { kind: "applied" } | { kind: "waiting" } | { kind: "team"; note: string };

export function learningStanding(
  learning: Pick<LearningDto, "applied" | "metric">,
): LearningStanding {
  if (learning.applied) return { kind: "applied" };
  if (isStrategyLearningMetric(learning.metric)) return { kind: "waiting" };
  switch (learning.metric) {
    case "post_type":
      return {
        kind: "team",
        note: t("Post types are the plan's call: weigh it in the next brief."),
      };
    case "time_bucket":
      return {
        kind: "team",
        note: t("The scheduler learns posting times from the scores itself."),
      };
    case "caption_length":
    case "hashtag_count":
    case "scene_count":
      return {
        kind: "team",
        note: t("The Strategist doesn't set {metric}: weigh it when briefing or editing.", {
          metric: LEARNING_METRIC_LABEL[learning.metric].toLowerCase(),
        }),
      };
  }
}

/** Learnings that arrived after the feed first loaded (a new weekly report, or analysis now). */
export function arrivedSince(
  seen: ReadonlySet<string> | null,
  learnings: readonly Pick<LearningDto, "id">[],
): Set<string> {
  if (!seen) return new Set();
  return new Set(learnings.filter((learning) => !seen.has(learning.id)).map(({ id }) => id));
}

export interface AnalysisNotice {
  tone: "success" | "info";
  title: string;
  description: string;
}

const ISO_DAY = /\b\d{4}-\d{2}-\d{2}\b/g;

/** A sentence from the API with its ISO dates in the feed's own format: "2027-03-01" → "1 Mar". */
export function readableDates(text: string): string {
  return text.replace(ISO_DAY, (day) => formatWeek(day));
}

/** The week as people say it, Monday to Sunday: "1–7 Mar", or "29 Mar–4 Apr" across months. */
export function formatWeekSpan(weekOf: string): string {
  const sunday = new Date(`${weekOf}T00:00:00.000Z`);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  const from = formatWeek(weekOf);
  const to = formatWeek(sunday.toISOString().slice(0, 10));
  const month = (day: string) => day.replace(/^\d+\s*/, "");
  return month(from) === month(to) ? `${from.replace(/\s.*$/, "")}–${to}` : `${from}–${to}`;
}

/** The API's "too few" reason (learning/analyst.ts tooFew), to say it in one voice. */
const TOO_FEW =
  /^Only (\d+) posts? (went live|were scored) in the week of \d{4}-\d{2}-\d{2}; the Analyst needs at least (\d+) scored posts\.$/;

/** Which week the Analyst reads, and why: the toast says it so a date two weeks back is no puzzle. */
const WHICH_WEEK = t(
  "The Analyst reads the last full week, Monday to Sunday, once its posts have had time to be scored.",
);

function skippedDescription(reason: string | null): string {
  if (!reason) return t("There are not enough scored posts yet. {WHICH_WEEK}", { WHICH_WEEK });
  const match = TOO_FEW.exec(reason);
  if (!match) return readableDates(reason);
  const count = Number(match[1]);
  const posts = tPlural(count, { one: "{count} post", other: "{count} posts" });
  const happened =
    match[2] === "went live"
      ? t("{posts} went live that week", { posts })
      : tPlural(
          count,
          { one: "{posts} was scored that week", other: "{posts} were scored that week" },
          { posts },
        );
  return t(
    "Only {happened}; the Analyst needs at least {match} scored posts, and a post is scored a day or more after it goes live. {WHICH_WEEK}",
    { happened, match: match[3], WHICH_WEEK },
  );
}

/** What the team is told after "Run analysis now". */
export function analysisNotice(result: AnalyzeClientResponse): AnalysisNotice {
  const week = t("the week of {weekSpan}", { weekSpan: formatWeekSpan(result.weekOf) });
  switch (result.status) {
    case "analyzed": {
      const count = result.learningIds.length;
      return {
        tone: "success",
        title: t("Analysis written for {week}", { week }),
        description:
          count === 0
            ? t("Nothing new stood out this week.")
            : tPlural(count, {
                one: "{count} new learning for the next brief.",
                other: "{count} new learnings for the next brief.",
              }),
      };
    }
    case "skipped":
      return {
        tone: "info",
        title: t("Nothing to analyse for {week}", { week }),
        description: skippedDescription(result.reason),
      };
    case "queued":
      return {
        tone: "info",
        title: t("The Analyst is reading {week}", { week }),
        // The run may still find too little scored to read, or fail: say so up front.
        description: result.reason
          ? readableDates(result.reason)
          : t(
              "New learnings land in this feed once its report is written. A week without enough scored posts yet waits for a later run; a run that fails shows in Alerts.",
            ),
      };
  }
}
