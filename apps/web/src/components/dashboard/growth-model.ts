import { isArabic, t } from "@/i18n";
import { SCORE_BASELINE, type GrowthDto, type WeeklyScoreDto } from "@enmo/shared";
import { formatCalendarDay } from "@/components/post/format";
import { formatVsUsual } from "@/components/results/results-model";

/*
 * The growth tiles and the weekly score chart (DESIGN §F "Growth dashboard v1", MASTER_PLAN §09
 * "North Star"), as plain data: number formats, and the chart's geometry in SVG user units, so
 * the components only draw and the maths is unit-tested.
 */

/** MASTER_PLAN §09: a 12-post campaign goes from brief to live in under 48 hours. */
export const BRIEF_TO_LIVE_TARGET_HOURS = 48;

const HOURS_PER_DAY = 24;
/** From here on a duration reads better in days. */
const DAYS_FROM_HOURS = 72;

const EMPTY = "—";

function oneDecimalUnder10(value: number): string {
  return value < 10 ? value.toFixed(1).replace(/\.0$/, "") : String(Math.round(value));
}

const minutesOf = (hours: number) => Math.max(1, Math.round(hours * 60));

/** 0.2 → "12 min", 4.5 → "4.5 h", 36.2 → "36 h", 100 → "4.2 d"; null → "—". */
export function formatDuration(hours: number | null): string {
  if (hours === null) return EMPTY;
  if (hours >= DAYS_FROM_HOURS)
    return t("{count} d", { count: (hours / HOURS_PER_DAY).toFixed(1) });
  if (hours < 1) return t("{count} min", { count: minutesOf(hours) });
  return t("{count} h", { count: oneDecimalUnder10(hours) });
}

/** The same duration in words, for screen readers and titles. */
export function describeDuration(hours: number | null): string {
  if (hours === null) return t("not measured yet");
  if (hours >= DAYS_FROM_HOURS)
    return t("{count} days", { count: (hours / HOURS_PER_DAY).toFixed(1) });
  if (hours < 1) return t("{count} minutes", { count: minutesOf(hours) });
  return t("{count} hours", { count: oneDecimalUnder10(hours) });
}

/** 0.8333 → "83%"; null → "—". */
export function formatPercent(fraction: number | null): string {
  return fraction === null ? EMPTY : `${Math.round(fraction * 100)}%`;
}

/** An engagement rate: 0.0482 → "4.8%", 0.00042 → "0.04%"; null → "—". */
export function formatRate(rate: number | null): string {
  if (rate === null) return EMPTY;
  const percent = rate * 100;
  return `${percent >= 0.1 ? percent.toFixed(1) : percent.toFixed(2)}%`;
}

/** A score (engagement rate over the baseline), as Results writes it: 1.4163 → "1.4×"; null → "—". */
export function formatScore(score: number | null): string {
  return score === null ? EMPTY : formatVsUsual(score);
}

/** Hours saved: 4.5 → "4.5 h", 42.3 → "42 h". */
export function formatHoursSaved(hours: number): string {
  return t("{count} h", { count: oneDecimalUnder10(hours) });
}

/** The same for screen readers: "about 42 hours, an estimate". */
export function describeHoursSaved(hours: number): string {
  return t("about {count} hours, an estimate", { count: oneDecimalUnder10(hours) });
}

/** "5 Oct", the Monday a week starts on. */
export function formatWeek(weekOf: string): string {
  return formatCalendarDay(weekOf);
}

/** Whether anything has been measured yet (a campaign, an approval, a score, an hour saved). */
export function hasGrowthHistory(growth: GrowthDto): boolean {
  return (
    growth.campaignsLive > 0 ||
    growth.campaignsReady > 0 ||
    growth.approvedPosts > 0 ||
    growth.hoursSaved.value > 0 ||
    growth.weeklyScores.some((week) => week.meanScore !== null)
  );
}

/** The weeks that have a score, oldest first. */
export function scoredWeeks(weeks: readonly WeeklyScoreDto[]): WeeklyScoreDto[] {
  return weeks.filter((week) => week.meanScore !== null);
}

/**
 * One sentence that says what the chart shows, for its role="img" label: the first and latest
 * scored weeks against the baseline, and the change between them.
 */
export function scoreSummary(weeks: readonly WeeklyScoreDto[]): string {
  const scored = scoredWeeks(weeks);
  const baseline = formatScore(SCORE_BASELINE);
  const first = scored[0];
  const last = scored.at(-1);
  if (!first || !last)
    return t("Weekly mean score against the account baseline ({baseline}): no scored weeks yet.", {
      baseline,
    });
  if (first === last) {
    return t(
      "Weekly mean score against the account baseline ({baseline}): {score} in the week of {week}, the only scored week so far.",
      { baseline, score: formatScore(first.meanScore), week: formatWeek(first.weekOf) },
    );
  }
  const change = last.meanScore! / first.meanScore! - 1;
  const values = {
    baseline,
    first: formatScore(first.meanScore),
    firstWeek: formatWeek(first.weekOf),
    last: formatScore(last.meanScore),
    lastWeek: formatWeek(last.weekOf),
    percent: Math.round(Math.abs(change) * 100),
    count: scored.length,
  };
  if (Math.abs(change) < 0.005)
    return t(
      "Weekly mean score against the account baseline ({baseline}): {first} in the week of {firstWeek}, {last} in the week of {lastWeek}; it held level over {count} scored weeks.",
      values,
    );
  return change > 0
    ? t(
        "Weekly mean score against the account baseline ({baseline}): {first} in the week of {firstWeek}, {last} in the week of {lastWeek}; it rose {percent}% over {count} scored weeks.",
        values,
      )
    : t(
        "Weekly mean score against the account baseline ({baseline}): {first} in the week of {firstWeek}, {last} in the week of {lastWeek}; it fell {percent}% over {count} scored weeks.",
        values,
      );
}

/* ─── Chart geometry ────────────────────────────────────────────────────────────────────────── */

export interface ChartSize {
  width: number;
  height: number;
}

export const SCORE_CHART_SIZE: ChartSize = { width: 640, height: 232 };
/** On a phone the chart is drawn at about the size it is shown, so its labels keep theirs. */
export const PHONE_SCORE_CHART_SIZE: ChartSize = { width: 340, height: 212 };

/** Room for the y ticks on the left, the end label on the right and the weeks below. */
const PADDING = { top: 16, right: 56, bottom: 28, left: 40 } as const;

/** The y axis always shows the baseline with headroom above it. */
const MIN_Y_MAX = 1.5;
const HEADROOM = 1.1;
const MAX_TICKS = 5;
/** More weeks than this and their dates would touch: the axis names every other one. */
const MAX_WEEK_LABELS = 6;
/** Arabic writes its months in full, so a phone's axis holds fewer dates. */
const MAX_WEEK_LABELS_ARABIC_PHONE = 4;
const TICK_STEPS = [0.25, 0.5, 1, 2, 5, 10, 20] as const;

export interface ChartPoint {
  index: number;
  week: WeeklyScoreDto;
  x: number;
  /** Null for a week without scored variants: the line breaks there. */
  y: number | null;
  /** Whether the x axis names this week: every other one when there are many, always the newest scored. */
  labelled: boolean;
}

export interface ChartTick {
  value: number;
  y: number;
  label: string;
}

export interface ScoreChartModel {
  size: ChartSize;
  plot: { left: number; right: number; top: number; bottom: number };
  points: ChartPoint[];
  /** One SVG path per run of consecutive scored weeks (a lone week is only a marker). */
  segments: string[];
  baselineY: number;
  ticks: ChartTick[];
  yMax: number;
  /** The newest scored week, labelled at the line's end. */
  latest: ChartPoint | null;
}

/** A round axis top above the data, and the tick step that divides it into at most 5 bands. */
export function yScale(maxScore: number): { yMax: number; step: number } {
  const raw = Math.max(MIN_Y_MAX, maxScore * HEADROOM);
  const step = TICK_STEPS.find((candidate) => raw / candidate <= MAX_TICKS) ?? TICK_STEPS.at(-1)!;
  return { yMax: Math.ceil(raw / step - 1e-9) * step, step };
}

const round1 = (value: number) => Math.round(value * 10) / 10;

export function scoreChartModel(
  weeks: readonly WeeklyScoreDto[],
  size: ChartSize = SCORE_CHART_SIZE,
): ScoreChartModel {
  const plot = {
    left: PADDING.left,
    right: size.width - PADDING.right,
    top: PADDING.top,
    bottom: size.height - PADDING.bottom,
  };
  const maxScore = Math.max(0, ...scoredWeeks(weeks).map((week) => week.meanScore!));
  const { yMax, step } = yScale(maxScore);
  const yOf = (value: number) =>
    round1(plot.bottom - (Math.min(value, yMax) / yMax) * (plot.bottom - plot.top));
  const xOf = (index: number) =>
    weeks.length <= 1
      ? round1((plot.left + plot.right) / 2)
      : round1(plot.left + (index * (plot.right - plot.left)) / (weeks.length - 1));

  const labelEvery =
    isArabic() && size.width < SCORE_CHART_SIZE.width
      ? Math.ceil(weeks.length / MAX_WEEK_LABELS_ARABIC_PHONE)
      : weeks.length > MAX_WEEK_LABELS
        ? 2
        : 1;
  // Counted back from the newest scored week, so the latest data point always has its date.
  const anchor = weeks.findLastIndex((week) => week.meanScore !== null);
  const labelFrom = anchor >= 0 ? anchor : weeks.length - 1;
  const points = weeks.map((week, index): ChartPoint => ({
    index,
    week,
    x: xOf(index),
    y: week.meanScore === null ? null : yOf(week.meanScore),
    labelled: Math.abs(labelFrom - index) % labelEvery === 0,
  }));

  const segments: string[] = [];
  let run: ChartPoint[] = [];
  const closeRun = () => {
    if (run.length > 1) {
      segments.push(run.map((point, i) => `${i === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" "));
    }
    run = [];
  };
  for (const point of points) {
    if (point.y === null) closeRun();
    else run.push(point);
  }
  closeRun();

  const ticks: ChartTick[] = [];
  for (let value = 0; value <= yMax + 1e-9; value += step) {
    const rounded = Math.round(value * 100) / 100;
    ticks.push({ value: rounded, y: yOf(rounded), label: `${rounded}×` });
  }

  return {
    size,
    plot,
    points,
    segments,
    baselineY: yOf(SCORE_BASELINE),
    ticks,
    yMax,
    latest: points.findLast((point) => point.y !== null) ?? null,
  };
}

/** The week nearest a pointer at `x` (SVG units): readers aim at a date, never at a 2px line. */
export function nearestPoint(model: ScoreChartModel, x: number): ChartPoint | null {
  let best: ChartPoint | null = null;
  for (const point of model.points) {
    if (!best || Math.abs(point.x - x) < Math.abs(best.x - x)) best = point;
  }
  return best;
}
