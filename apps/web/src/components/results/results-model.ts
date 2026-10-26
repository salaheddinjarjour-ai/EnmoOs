import { addIsoDays, localSlotOf, type PerformanceSignal, type ReportDto } from "@enmo/shared";
import type { BadgeTone } from "@/components/ui/Badge";

/*
 * What the Results screen, the reports list and the client's report page show, as plain functions
 * (Phase 2, unit E): number and day formats, the quick ranges and where a report stands.
 */

const COUNT = new Intl.NumberFormat("en-US");

/** 12,400; "-" for a number that does not exist yet. */
export function formatCount(value: number | null): string {
  return value === null ? "-" : COUNT.format(value);
}

/**
 * A sum over posts (views, reach, engagements): "-" while none of the posts has numbers yet, since
 * 0 would read as "nobody saw it" on a report that also says the numbers aren't in.
 */
export function formatMeasured(value: number, figures: { measured: number }): string {
  return figures.measured === 0 ? "-" : formatCount(value);
}

/** 0.0421 → "4.2%"; "-" for no rate. */
export function formatRate(rate: number | null): string {
  return rate === null ? "-" : `${(rate * 100).toFixed(1)}%`;
}

/** The ratio to the account's usual rate: "1.8×", where 1× is an ordinary post. */
export function formatVsUsual(ratio: number | null): string {
  return ratio === null ? "-" : `${ratio.toFixed(1)}×`;
}

export type Standing = "above" | "usual" | "below";

/** Within a tenth of the usual rate is "about usual"; the monitor's alerts start further out. */
export function standingOf(ratio: number | null): Standing | null {
  if (ratio === null) return null;
  return ratio > 1.1 ? "above" : ratio < 0.9 ? "below" : "usual";
}

export const STANDING_LABEL: Readonly<Record<Standing, string>> = {
  above: "Above usual",
  usual: "About usual",
  below: "Below usual",
};

/** What the "against usual" figure means, in words a client can use. */
export const VS_USUAL_HELP =
  "Against usual compares a post's engagement rate with this account's usual rate. 1.0× is an ordinary post for the account, 2.0× is twice as engaging as usual.";

/** "18,247 views · 9.4%"; a post whose views were not captured says so instead of showing a dash. */
export function viewsLine(views: number | null, rate: number | null): string {
  const seen = views === null ? "Views not in yet" : `${formatCount(views)} views`;
  return `${seen} · ${formatRate(rate)}`;
}

/** How many numbers the Results tables are built from, in plain words: a post on two platforms counts twice. */
export function measuredLine(measured: number, variants: number): string {
  const posts = (count: number) => `${count} platform ${count === 1 ? "post" : "posts"}`;
  return measured === variants
    ? `${posts(variants)} measured (a post on two platforms counts twice)`
    : `${measured} of ${posts(variants)} have numbers so far`;
}

export const SIGNAL_LABEL: Readonly<Record<PerformanceSignal, string>> = {
  underperforming: "Needs a look",
  outperforming: "Doing very well",
};

export const SIGNAL_TONE: Readonly<Record<PerformanceSignal, BadgeTone>> = {
  underperforming: "warning",
  outperforming: "positive",
};

/* ─── days ──────────────────────────────────────────────────────────────────────────────────── */

export const RANGE_PRESETS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
] as const;

/** The last `days` days of the client's calendar, today included. */
export function presetRange(
  days: number,
  timezone: string,
  now: Date,
): { from: string; to: string } {
  const to = localSlotOf(now, timezone).date;
  return { from: addIsoDays(to, -(days - 1)), to };
}

/** The preset a range is exactly, if it is one. */
export function presetOf(
  range: { from: string; to: string },
  timezone: string,
  now: Date,
): number | null {
  return (
    RANGE_PRESETS.find((preset) => {
      const candidate = presetRange(preset.days, timezone, now);
      return candidate.from === range.from && candidate.to === range.to;
    })?.days ?? null
  );
}

/* Written out, not left to Intl: some browsers say "Sept" and the API's report titles say "Sep". */
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function dayAndMonth(date: string): string {
  return `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
}

/** "1 Oct 2026" from a YYYY-MM-DD day, whatever the viewer's zone. */
export function formatDay(date: string): string {
  return `${dayAndMonth(date)} ${date.slice(0, 4)}`;
}

/** "1 Oct to 31 Oct 2026"; the year on both ends when they differ. */
export function formatPeriod(start: string, end: string): string {
  if (start === end) return formatDay(start);
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${dayAndMonth(start)} to ${formatDay(end)}`
    : `${formatDay(start)} to ${formatDay(end)}`;
}

/* ─── reports ───────────────────────────────────────────────────────────────────────────────── */

export interface ReportState {
  label: string;
  tone: BadgeTone;
  /** Why it is not ready to go, in a sentence; null when nothing is wrong. */
  note: string | null;
}

/** Where a report stands: its status, and what its build left behind. */
export function reportState(report: Pick<ReportDto, "status" | "summary" | "data">): ReportState {
  if (report.status === "SENT") return { label: "Sent", tone: "positive", note: null };
  const { data } = report;
  if (data.state === "QUEUED") {
    return { label: "Building", tone: "muted", note: "The numbers and summary are being built." };
  }
  if (data.state === "FAILED") {
    return { label: "Build failed", tone: "negative", note: data.error };
  }
  if (!report.summary.trim()) {
    return {
      label: "Needs a summary",
      tone: "warning",
      note: data.error ?? "Write the summary before marking the report ready.",
    };
  }
  return report.status === "READY"
    ? { label: "Ready", tone: "positive", note: null }
    : { label: "Draft", tone: "neutral", note: null };
}

/**
 * The second line of a report in the list. The title already carries the period, so this says what
 * the report holds: its posts and views once it is built.
 */
export function reportRowLine(
  report: Pick<ReportDto, "periodStart" | "periodEnd" | "data">,
): string {
  const { data } = report;
  if (data.state !== "BUILT") return formatPeriod(report.periodStart, report.periodEnd);
  const { posts, views } = data.totals;
  if (posts === 0) return "Nothing was published in this period";
  return `${posts} ${posts === 1 ? "post" : "posts"} · ${COUNT.format(views)} views`;
}

export interface ReportActions {
  /** The title and summary can be edited. */
  edit: boolean;
  markReady: boolean;
  backToDraft: boolean;
  markSent: boolean;
  buildAgain: boolean;
  /** The link a client opens is made once the report is ready (a draft shows the client nothing). */
  link: boolean;
}

/** What a person can do with a report now; the API enforces the same rules. */
export function reportActions(
  report: Pick<ReportDto, "status" | "summary" | "data">,
): ReportActions {
  const sent = report.status === "SENT";
  const built = report.data.state === "BUILT";
  return {
    edit: !sent,
    markReady: report.status === "DRAFT" && built && report.summary.trim() !== "",
    backToDraft: report.status === "READY",
    markSent: report.status === "READY",
    buildAgain: !sent,
    link: report.status !== "DRAFT",
  };
}
