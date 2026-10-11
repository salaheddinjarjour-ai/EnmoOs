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

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

function atNoon(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

/** "1 Oct 2026" from a YYYY-MM-DD day, whatever the viewer's zone. */
export function formatDay(date: string): string {
  return DAY.format(atNoon(date));
}

/** "1 Oct to 31 Oct 2026"; the year on both ends when they differ. */
export function formatPeriod(start: string, end: string): string {
  if (start === end) return formatDay(start);
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${SHORT_DAY.format(atNoon(start))} to ${formatDay(end)}`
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
