import { z } from "zod";
import { Platform, PostType, ReportStatus } from "../enums";
import { BaselineSource, MetricsSource } from "../metrics";
import { Id, IsoDate, IsoDateTime, NamedRef, listResponse } from "./common";
import { PublicLinkHeader } from "./share-link";

/*
 * Results, monitor alerts and client reports (Phase 2, unit E; docs/PHASE_2_PLAN.md).
 *   GET   /v1/results?clientId&from&to   reports.read    how the posts published in the range did
 *   GET   /v1/reports, /v1/reports/:id   reports.read
 *   POST  /v1/reports                    reports.manage  builds (or refreshes) a period's report
 *   PATCH /v1/reports/:id                reports.manage  edit the summary, mark it ready or sent
 *   GET   /v1/public/report/:token       the link is the credential; what the client reads
 * Every number is read from what is already stored: each variant's latest PerformanceMetric, the
 * account's newest AccountBaseline and the posts. Days are the client's own (its time zone).
 */

/** The longest range Results or a report covers, in days. */
export const RESULTS_MAX_DAYS = 366;
/** What Results shows when it is not told a range: the last this many days, today included. */
export const RESULTS_DEFAULT_DAYS = 30;
/** Posts named best and worst; fewer when there are not enough to tell them apart. */
export const RESULTS_HIGHLIGHT_COUNT = 3;
/** Posts a report shows. */
export const REPORT_TOP_POSTS = 5;
export const REPORT_TITLE_MAX = 160;
export const REPORT_SUMMARY_MAX = 6000;

/* ─── Monitor alerts ────────────────────────────────────────────────────────────────────────── */

/**
 * A post live within `windowDays` whose latest engagement rate (once it has a capture at
 * `minAgeHours` or later) is under `below` or over `above` times its account's baseline is an
 * open alert (kinds `underperforming` and `outperforming`), which links to Results.
 */
export const PERFORMANCE_ALERT = {
  windowDays: 14,
  minAgeHours: 24,
  below: 0.5,
  above: 2,
} as const;

export const PerformanceSignal = z.enum(["underperforming", "outperforming"]);
export type PerformanceSignal = z.infer<typeof PerformanceSignal>;

/** How a variant stands against its baseline; null while it has no capture old enough or no ratio. */
export function performanceSignal(
  vsBaseline: number | null,
  ageHours: number | null,
): PerformanceSignal | null {
  if (vsBaseline === null || ageHours === null || ageHours < PERFORMANCE_ALERT.minAgeHours) {
    return null;
  }
  if (vsBaseline < PERFORMANCE_ALERT.below) return "underperforming";
  if (vsBaseline > PERFORMANCE_ALERT.above) return "outperforming";
  return null;
}

/** The Results screen for a client, which an alert links to. */
export function resultsPath(clientId: string): string {
  return `/results?client=${encodeURIComponent(clientId)}`;
}

/* ─── Results ───────────────────────────────────────────────────────────────────────────────── */

/**
 * The numbers of a group of published posts (a post on one platform is one variant). The counts
 * add up each variant's latest capture, a count the platform did not report as 0. `engagementRate`
 * is the mean of the captures' rates; `vsBaseline` the mean of each variant's rate divided by its
 * account's baseline, so 1 is an ordinary post (the score the Analyst uses). Both are null when
 * no variant has one.
 */
export const ResultsFigures = z.object({
  variants: z.int().nonnegative(),
  /** Variants with at least one capture. */
  measured: z.int().nonnegative(),
  views: z.int().nonnegative(),
  reach: z.int().nonnegative(),
  likes: z.int().nonnegative(),
  comments: z.int().nonnegative(),
  shares: z.int().nonnegative(),
  saves: z.int().nonnegative(),
  engagements: z.int().nonnegative(),
  engagementRate: z.number().nullable(),
  vsBaseline: z.number().nullable(),
});
export type ResultsFigures = z.infer<typeof ResultsFigures>;

export const ResultsTotals = ResultsFigures.extend({
  /** Distinct posts (a post on three platforms counts once). */
  posts: z.int().nonnegative(),
});
export type ResultsTotals = z.infer<typeof ResultsTotals>;

export const ResultsPlatformRow = ResultsFigures.extend({
  platform: Platform,
  /** The account's newest baseline rate on this platform; null when none is stored yet. */
  baselineRate: z.number().nullable(),
});
export type ResultsPlatformRow = z.infer<typeof ResultsPlatformRow>;

export const ResultsTypeRow = ResultsFigures.extend({ type: PostType });
export type ResultsTypeRow = z.infer<typeof ResultsTypeRow>;

export const ResultsPostDto = z.object({
  variantId: Id,
  postId: Id,
  campaignId: Id,
  campaignName: z.string(),
  /** "p3": the post within its campaign. */
  ref: z.string(),
  /** Its hook, else its angle, else its ref. */
  title: z.string(),
  type: PostType,
  platform: Platform,
  publishedAt: IsoDateTime,
  liveUrl: z.string().nullable(),
  /** The latest capture; null until the first one. */
  capturedAt: IsoDateTime.nullable(),
  /** How old the post was at that capture (24, 72, 168…). */
  ageHours: z.int().nullable(),
  /**
   * Where the numbers come from: the platform's own API (meta, tiktok), or "synthetic": test
   * numbers made up for a post that was never really published. Null until the first capture.
   */
  source: MetricsSource.nullable(),
  /** It went out as a test run (no account, or test publishing): never really published. */
  dryRun: z.boolean(),
  views: z.int().nullable(),
  reach: z.int().nullable(),
  likes: z.int().nullable(),
  comments: z.int().nullable(),
  shares: z.int().nullable(),
  saves: z.int().nullable(),
  engagements: z.int().nullable(),
  engagementRate: z.number().nullable(),
  baselineRate: z.number().nullable(),
  vsBaseline: z.number().nullable(),
  /** Whether it is under half or over twice its baseline (see PERFORMANCE_ALERT). */
  signal: PerformanceSignal.nullable(),
});
export type ResultsPostDto = z.infer<typeof ResultsPostDto>;

export const ResultsBaselineDto = z.object({
  platform: Platform,
  engagementRate: z.number(),
  source: BaselineSource,
  computedAt: IsoDateTime,
});
export type ResultsBaselineDto = z.infer<typeof ResultsBaselineDto>;

/** Whole days between two YYYY-MM-DD dates. */
function spanDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Whole days in the client's time zone, `to` included. */
export const ResultsQuery = z
  .object({
    clientId: Id,
    from: IsoDate.optional(),
    to: IsoDate.optional(),
    /** Only this campaign's posts (milestone 7). */
    campaignId: Id.optional(),
  })
  .refine((query) => (query.from === undefined) === (query.to === undefined), {
    message: "Give both from and to, or neither",
    path: ["to"],
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: "The range ends before it starts",
    path: ["to"],
  })
  .refine(
    (query) => !query.from || !query.to || spanDays(query.from, query.to) < RESULTS_MAX_DAYS,
    { message: `A range covers at most ${RESULTS_MAX_DAYS} days`, path: ["to"] },
  );
export type ResultsQuery = z.infer<typeof ResultsQuery>;

export const ResultsResponse = z.object({
  client: NamedRef,
  /** The campaign the results are narrowed to; null for all of the client's posts. */
  campaign: NamedRef.nullable(),
  /** Posts in `posts` whose numbers are test numbers (source synthetic): they count in totals. */
  testPosts: z.int().nonnegative(),
  /** The newest capture among the posts; null when none is measured yet. */
  lastCapturedAt: IsoDateTime.nullable(),
  /** The client's IANA zone: the days below are its days. */
  timezone: z.string(),
  from: IsoDate,
  to: IsoDate,
  totals: ResultsTotals,
  byPlatform: z.array(ResultsPlatformRow),
  byType: z.array(ResultsTypeRow),
  /** Highest `vsBaseline` first, then lowest first; no post is in both. */
  best: z.array(ResultsPostDto),
  worst: z.array(ResultsPostDto),
  /** Every variant published in the range, newest first. */
  posts: z.array(ResultsPostDto),
  baselines: z.array(ResultsBaselineDto),
});
export type ResultsResponse = z.infer<typeof ResultsResponse>;

/* ─── Reports ───────────────────────────────────────────────────────────────────────────────── */

/** A post as the client reads it in a report: nothing that points into the team's workspace. */
export const ReportPost = z.object({
  title: z.string(),
  type: PostType,
  platform: Platform,
  publishedAt: IsoDateTime,
  liveUrl: z.string().nullable(),
  views: z.int().nullable(),
  reach: z.int().nullable(),
  engagements: z.int().nullable(),
  engagementRate: z.number().nullable(),
  vsBaseline: z.number().nullable(),
});
export type ReportPost = z.infer<typeof ReportPost>;

/** What a report says about its period, as it stood when it was built. */
export const ReportNumbers = z.object({
  timezone: z.string(),
  totals: ResultsTotals,
  byPlatform: z.array(ResultsPlatformRow),
  byType: z.array(ResultsTypeRow),
  /** Up to REPORT_TOP_POSTS, highest `vsBaseline` first. */
  topPosts: z.array(ReportPost),
});
export type ReportNumbers = z.infer<typeof ReportNumbers>;

export const ReportBuildState = z.enum(["QUEUED", "BUILT", "FAILED"]);
export type ReportBuildState = z.infer<typeof ReportBuildState>;

/**
 * ClientReport.data. While QUEUED, or FAILED, the numbers are the last build's, or zero. A BUILT
 * report may still carry an `error`: its numbers are there, its summary could not be written.
 */
export const ReportData = ReportNumbers.extend({
  state: ReportBuildState,
  error: z.string().nullable(),
  builtAt: IsoDateTime.nullable(),
  /**
   * The build this report is waiting for: set when a build is asked for, spent (null) when that
   * build lands or fails. A build writes only while the report still waits for the one it started
   * with, so a late or duplicate build can't overwrite a newer or a reviewed report.
   */
  buildId: z.string().nullable().optional(),
});
export type ReportData = z.infer<typeof ReportData>;

export const ReportDto = z.object({
  id: Id,
  client: NamedRef,
  periodStart: IsoDate,
  periodEnd: IsoDate,
  title: z.string(),
  status: ReportStatus,
  /** Drafted by the Analyst; a person edits it before it goes out. */
  summary: z.string(),
  data: ReportData,
  createdBy: NamedRef.nullable(),
  sentAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ReportDto = z.infer<typeof ReportDto>;

export const ReportListQuery = z.object({
  clientId: Id.optional(),
  status: ReportStatus.optional(),
});
export type ReportListQuery = z.infer<typeof ReportListQuery>;

export const ReportListResponse = listResponse(ReportDto);
export type ReportListResponse = z.infer<typeof ReportListResponse>;

/** POST /v1/reports: whole client-local days, `periodEnd` included, not after the client's today. */
export const CreateReportRequest = z
  .object({ clientId: Id, periodStart: IsoDate, periodEnd: IsoDate })
  .refine((body) => body.periodStart <= body.periodEnd, {
    message: "The period ends before it starts",
    path: ["periodEnd"],
  })
  .refine((body) => spanDays(body.periodStart, body.periodEnd) < RESULTS_MAX_DAYS, {
    message: `A report covers at most ${RESULTS_MAX_DAYS} days`,
    path: ["periodEnd"],
  });
export type CreateReportRequest = z.infer<typeof CreateReportRequest>;

/** PATCH /v1/reports/:id. Marking it sent is final; a sent report is not edited. */
export const UpdateReportRequest = z
  .object({
    title: z.string().trim().min(1).max(REPORT_TITLE_MAX).optional(),
    summary: z.string().trim().max(REPORT_SUMMARY_MAX).optional(),
    status: ReportStatus.optional(),
  })
  .refine((body) => body.title !== undefined || body.summary !== undefined || body.status, {
    message: "Nothing to change",
  });
export type UpdateReportRequest = z.infer<typeof UpdateReportRequest>;

/** What the client reads at /report/<token>: only their numbers and the approved text. */
export const PublicReport = ReportNumbers.extend({
  title: z.string(),
  periodStart: IsoDate,
  periodEnd: IsoDate,
  summary: z.string(),
});
export type PublicReport = z.infer<typeof PublicReport>;

export const PublicReportResponse = z.object({
  header: PublicLinkHeader,
  report: PublicReport,
});
export type PublicReportResponse = z.infer<typeof PublicReportResponse>;

export const PublicReportParams = z.object({ token: z.string().min(1).max(256) });
export type PublicReportParams = z.infer<typeof PublicReportParams>;
