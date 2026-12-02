import { intlLocale, isArabic, t, tMessage, tPlural } from "@/i18n";
import {
  addIsoDays,
  localSlotOf,
  type MetricsSource,
  type PerformanceSignal,
  type ReportDto,
  type ResultsPostDto,
} from "@enmo/shared";
import type { BadgeTone } from "@/components/ui/Badge";
import { CLIENT_PARAM } from "@/lib/client-param";

/*
 * What the Results screen, the reports list and the client's report page show, as plain functions
 * (Phase 2, unit E): number and day formats, the quick ranges and where a report stands.
 */

const COUNT = new Intl.NumberFormat(intlLocale("en-US"));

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

const LRI = String.fromCharCode(0x2066);
const PDI = String.fromCharCode(0x2069);

/**
 * A ratio against the usual rate (1× is an ordinary post), written the same everywhere: one decimal
 * from 1× up (1.16 → "1.2×"), two below (0.54 → "0.54×"), where one decimal would hide a real
 * difference. In an Arabic line the × would move to the number's other side, so it is kept apart.
 */
export function formatVsUsual(ratio: number | null): string {
  if (ratio === null) return "-";
  const text = `${ratio < 1 ? ratio.toFixed(2) : ratio.toFixed(1)}×`;
  return isArabic() ? `${LRI}${text}${PDI}` : text;
}

export type Standing = "above" | "usual" | "below";

/** Within a tenth of the usual rate is "about usual"; the monitor's alerts start further out. */
export function standingOf(ratio: number | null): Standing | null {
  if (ratio === null) return null;
  return ratio > 1.1 ? "above" : ratio < 0.9 ? "below" : "usual";
}

export const STANDING_LABEL: Readonly<Record<Standing, string>> = {
  above: t("Above usual"),
  usual: t("About usual"),
  below: t("Below usual"),
};

/** What the "against usual" figure means, in words a client can use. */
export const VS_USUAL_HELP = t(
  "Against usual compares a post's engagement rate with this account's usual rate. 1.0× is an ordinary post for the account, 2.0× is twice as engaging as usual.",
);

/** "18,247 views · 9.4%"; a post whose views were not captured says so instead of showing a dash. */
export function viewsLine(views: number | null, rate: number | null): string {
  const seen =
    views === null
      ? t("Views not in yet")
      : t("{number} views", { number: formatCount(views), count: views });
  return `${seen} · ${formatRate(rate)}`;
}

/** How many numbers the Results tables are built from, in plain words: a post on two platforms counts twice. */
export function measuredLine(measured: number, variants: number): string {
  return measured === variants
    ? tPlural(variants, {
        one: "{count} platform post measured (a post on two platforms counts twice)",
        other: "{count} platform posts measured (a post on two platforms counts twice)",
      })
    : tPlural(
        variants,
        {
          one: "{measured} of {count} platform post have numbers so far",
          other: "{measured} of {count} platform posts have numbers so far",
        },
        { measured },
      );
}

export const SIGNAL_LABEL: Readonly<Record<PerformanceSignal, string>> = {
  underperforming: t("Needs a look"),
  outperforming: t("Doing very well"),
};

export const SIGNAL_TONE: Readonly<Record<PerformanceSignal, BadgeTone>> = {
  underperforming: "warning",
  outperforming: "positive",
};

/* ─── days ──────────────────────────────────────────────────────────────────────────────────── */

export const RANGE_PRESETS = [
  { days: 7, label: t("Last 7 days") },
  { days: 30, label: t("Last 30 days") },
  { days: 90, label: t("Last 90 days") },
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
  t("Jan"),
  t("Feb"),
  t("Mar"),
  t("Apr"),
  t("May"),
  t("Jun"),
  t("Jul"),
  t("Aug"),
  t("Sep"),
  t("Oct"),
  t("Nov"),
  t("Dec"),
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
    ? t("{from} to {to}", { from: dayAndMonth(start), to: formatDay(end) })
    : t("{from} to {to}", { from: formatDay(start), to: formatDay(end) });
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
  if (report.status === "SENT") return { label: t("Sent"), tone: "positive", note: null };
  const { data } = report;
  if (data.state === "QUEUED") {
    return {
      label: t("Building"),
      tone: "muted",
      note: t("The numbers and summary are being built."),
    };
  }
  if (data.state === "FAILED") {
    return { label: t("Build failed"), tone: "negative", note: data.error && tMessage(data.error) };
  }
  if (!report.summary.trim()) {
    return {
      label: t("Needs a summary"),
      tone: "warning",
      note: data.error
        ? tMessage(data.error)
        : t("Write the summary before marking the report ready."),
    };
  }
  return report.status === "READY"
    ? { label: t("Ready"), tone: "positive", note: null }
    : { label: t("Draft"), tone: "neutral", note: null };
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
  if (posts === 0) return t("Nothing was published in this period");
  return tPlural(
    posts,
    { one: "{count} post · {views} views", other: "{count} posts · {views} views" },
    { views: COUNT.format(views) },
  );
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

/* ─── where the numbers come from (milestone 7) ─────────────────────────────────────────────── */

/** One campaign of the client, in Results' address (as in the publishing plan's). */
export const RESULTS_CAMPAIGN_PARAM = "campaign";

/** `/results?client=…&campaign=…`; either may be left out. */
export function resultsHref(clientId: string | null, campaignId?: string | null): string {
  const params = new URLSearchParams();
  if (clientId) params.set(CLIENT_PARAM, clientId);
  if (campaignId) params.set(RESULTS_CAMPAIGN_PARAM, campaignId);
  const search = params.toString();
  return search ? `/results?${search}` : "/results";
}

export const METRICS_SOURCE_LABEL: Readonly<Record<MetricsSource, string>> = {
  meta: t("Meta"),
  tiktok: t("TikTok"),
  synthetic: t("Test numbers"),
};

/** How old the post was at its capture: "5 hours after posting", "a day after", "7 days after". */
export function ageLabel(hours: number | null): string | null {
  if (hours === null || hours < 0) return null;
  if (hours < 24)
    return tPlural(hours, {
      one: "{count} hour after posting",
      other: "{count} hours after posting",
    });
  const days = Math.round(hours / 24);
  return tPlural(days, { one: "a day after posting", other: "{count} days after posting" });
}

export interface Provenance {
  /** "Meta", "TikTok", "Test numbers", or "No numbers yet". */
  label: string;
  /** Its numbers are test numbers (or will be): it was never really published. */
  test: boolean;
  /** How old the post was when measured; null when it isn't measured. */
  age: string | null;
  /** When it was measured; null when it isn't. */
  capturedAt: string | null;
}

/** Where one post's numbers come from, how old it was at that capture, and when that was. */
export function provenanceOf(
  post: Pick<ResultsPostDto, "source" | "ageHours" | "capturedAt" | "dryRun">,
): Provenance {
  if (post.source === null || post.capturedAt === null) {
    return { label: t("No numbers yet"), test: post.dryRun, age: null, capturedAt: null };
  }
  return {
    label: METRICS_SOURCE_LABEL[post.source],
    test: post.source === "synthetic" || post.dryRun,
    age: ageLabel(post.ageHours),
    capturedAt: post.capturedAt,
  };
}

const CLIENT_DATE_TIME = new Map<string, Intl.DateTimeFormat>();

/** "11 Nov 2026, 11:00" in the client's zone, as Results' days are, whoever looks at it. */
export function formatClientDateTime(iso: string, timeZone: string): string {
  let format = CLIENT_DATE_TIME.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat(intlLocale("en-GB"), {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    });
    CLIENT_DATE_TIME.set(timeZone, format);
  }
  return format.format(new Date(iso));
}

/** When a post went out, in words that never call a test run published. */
export function outLabel(post: Pick<ResultsPostDto, "dryRun">): string {
  return post.dryRun ? t("Test run") : t("Published");
}

/** On every figure that counts test numbers in (the tiles, the breakdowns' rows). */
export const TEST_FIGURES_NOTE = t("Includes test numbers");

/** Under the post count when some of the posts were test runs. */
export const TEST_POSTS_TILE_NOTE = t("Includes test runs, never really published");

/**
 * Said over the numbers when some of them are test numbers: how many, that those posts were never
 * really published, and that the totals count them all the same.
 */
export function testNumbersNote(testPosts: number): string | null {
  if (testPosts <= 0) return null;
  return tPlural(testPosts, {
    one: "1 platform post here has test numbers: it was never really published. The totals include it.",
    other:
      "{count} platform posts here have test numbers: they were never really published. The totals include them.",
  });
}
