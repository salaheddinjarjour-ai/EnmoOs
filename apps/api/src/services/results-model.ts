import {
  Platform,
  PostType,
  REPORT_TOP_POSTS,
  RESULTS_HIGHLIGHT_COUNT,
  performanceSignal,
  score,
  type AppLanguage,
  type BaselineSource,
  type MetricsSource,
  type ReportNumbers,
  type ReportPost,
  type ResultsBaselineDto,
  type ResultsFigures,
  type ResultsPlatformRow,
  type ResultsPostDto,
  type ResultsTypeRow,
} from "@enmo/shared";

/*
 * What Results and a report say, as plain functions over rows already read (Phase 2, unit E).
 * One variant is a post on one platform; its numbers are its latest capture's and its baseline the
 * account's newest, so every total here is a sum or a mean of the rows below it and nothing else.
 */

/** A variant's latest PerformanceMetric. */
export interface CaptureRow {
  capturedAt: Date;
  ageHours: number;
  /** meta | tiktok | synthetic (test numbers for a post never really published). */
  source: MetricsSource;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  engagements: number;
  engagementRate: number | null;
}

/** A variant published in the range, with its latest capture if it has one. */
export interface PublishedVariant {
  variantId: string;
  postId: string;
  campaignId: string;
  campaignName: string;
  ref: string;
  hook: string | null;
  angle: string | null;
  type: PostType;
  platform: Platform;
  publishedAt: Date;
  liveUrl: string | null;
  /** It went out as a test run: never really published. */
  dryRun: boolean;
  capture: CaptureRow | null;
}

/** An AccountBaseline row. */
export interface BaselineRow {
  platform: Platform;
  engagementRate: number;
  source: BaselineSource;
  computedAt: Date;
}

/** The newest baseline of each platform, given a client's rows in any order. */
export function newestBaselines(rows: readonly BaselineRow[]): Map<Platform, BaselineRow> {
  const newest = new Map<Platform, BaselineRow>();
  for (const row of rows) {
    const held = newest.get(row.platform);
    if (!held || row.computedAt > held.computedAt) newest.set(row.platform, row);
  }
  return newest;
}

/** One variant as Results shows it. */
export function postRowOf(
  variant: PublishedVariant,
  baselines: ReadonlyMap<Platform, Pick<BaselineRow, "engagementRate">>,
): ResultsPostDto {
  const { capture } = variant;
  const baselineRate = baselines.get(variant.platform)?.engagementRate ?? null;
  const vsBaseline = capture ? score(capture.engagementRate, baselineRate) : null;
  return {
    variantId: variant.variantId,
    postId: variant.postId,
    campaignId: variant.campaignId,
    campaignName: variant.campaignName,
    ref: variant.ref,
    title: variant.hook?.trim() || variant.angle?.trim() || variant.ref,
    type: variant.type,
    platform: variant.platform,
    publishedAt: variant.publishedAt.toISOString(),
    liveUrl: variant.liveUrl,
    capturedAt: capture?.capturedAt.toISOString() ?? null,
    ageHours: capture?.ageHours ?? null,
    source: capture?.source ?? null,
    dryRun: variant.dryRun,
    views: capture?.views ?? null,
    reach: capture?.reach ?? null,
    likes: capture?.likes ?? null,
    comments: capture?.comments ?? null,
    shares: capture?.shares ?? null,
    saves: capture?.saves ?? null,
    engagements: capture?.engagements ?? null,
    engagementRate: capture?.engagementRate ?? null,
    baselineRate,
    vsBaseline,
    signal: performanceSignal(vsBaseline, capture?.ageHours ?? null),
  };
}

function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function emptyFigures(): ResultsFigures {
  return {
    variants: 0,
    measured: 0,
    views: 0,
    reach: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saves: 0,
    engagements: 0,
    engagementRate: null,
    vsBaseline: null,
  };
}

/** The numbers of a group of variants (see ResultsFigures for what each one means). */
export function figuresOf(posts: readonly ResultsPostDto[]): ResultsFigures {
  const measured = posts.filter((post) => post.capturedAt !== null);
  const sum = (pick: (post: ResultsPostDto) => number | null) =>
    measured.reduce((total, post) => total + (pick(post) ?? 0), 0);
  return {
    variants: posts.length,
    measured: measured.length,
    views: sum((post) => post.views),
    reach: sum((post) => post.reach),
    likes: sum((post) => post.likes),
    comments: sum((post) => post.comments),
    shares: sum((post) => post.shares),
    saves: sum((post) => post.saves),
    engagements: sum((post) => post.engagements),
    engagementRate: mean(measured.flatMap((post) => post.engagementRate ?? [])),
    vsBaseline: mean(measured.flatMap((post) => post.vsBaseline ?? [])),
  };
}

/** Best first: the ratio to the baseline, else the rate; newest, then id, settle a tie. */
function byStanding(a: ResultsPostDto, b: ResultsPostDto): number {
  const ratio = (post: ResultsPostDto) => post.vsBaseline ?? Number.NEGATIVE_INFINITY;
  const rate = (post: ResultsPostDto) => post.engagementRate ?? Number.NEGATIVE_INFINITY;
  return (
    ratio(b) - ratio(a) ||
    rate(b) - rate(a) ||
    b.publishedAt.localeCompare(a.publishedAt) ||
    a.variantId.localeCompare(b.variantId)
  );
}

function newestFirst(a: ResultsPostDto, b: ResultsPostDto): number {
  return (
    b.publishedAt.localeCompare(a.publishedAt) ||
    a.ref.localeCompare(b.ref, "en", { numeric: true }) ||
    a.variantId.localeCompare(b.variantId)
  );
}

export interface ResultsSummary {
  totals: ResultsFigures & { posts: number };
  byPlatform: ResultsPlatformRow[];
  byType: ResultsTypeRow[];
  best: ResultsPostDto[];
  worst: ResultsPostDto[];
  posts: ResultsPostDto[];
  baselines: ResultsBaselineDto[];
}

/** Totals, breakdowns and the best and worst posts of `posts` (every variant of the range). */
export function summarize(
  posts: readonly ResultsPostDto[],
  baselines: ReadonlyMap<Platform, BaselineRow>,
): ResultsSummary {
  const ranked = posts.filter((post) => post.vsBaseline !== null).sort(byStanding);
  // Half of them at most are called best, so a short list never names a post both ways.
  const best = ranked.slice(0, Math.min(RESULTS_HIGHLIGHT_COUNT, Math.ceil(ranked.length / 2)));
  const worst = ranked
    .slice(ranked.length - Math.min(RESULTS_HIGHLIGHT_COUNT, Math.floor(ranked.length / 2)))
    .reverse();
  return {
    totals: { ...figuresOf(posts), posts: new Set(posts.map((post) => post.postId)).size },
    byPlatform: Platform.options.flatMap((platform) => {
      const group = posts.filter((post) => post.platform === platform);
      return group.length === 0
        ? []
        : [
            {
              ...figuresOf(group),
              platform,
              baselineRate: baselines.get(platform)?.engagementRate ?? null,
            },
          ];
    }),
    byType: PostType.options.flatMap((type) => {
      const group = posts.filter((post) => post.type === type);
      return group.length === 0 ? [] : [{ ...figuresOf(group), type }];
    }),
    best,
    worst,
    posts: [...posts].sort(newestFirst),
    baselines: [...baselines.values()]
      .sort((a, b) => a.platform.localeCompare(b.platform))
      .map((baseline) => ({ ...baseline, computedAt: baseline.computedAt.toISOString() })),
  };
}

/** The post as the client reads it: nothing that points into the team's workspace. */
function reportPostOf(post: ResultsPostDto): ReportPost {
  return {
    title: post.title,
    type: post.type,
    platform: post.platform,
    publishedAt: post.publishedAt,
    liveUrl: post.liveUrl,
    views: post.views,
    reach: post.reach,
    engagements: post.engagements,
    engagementRate: post.engagementRate,
    vsBaseline: post.vsBaseline,
  };
}

/** What a report keeps of Results: the totals, the breakdowns and the best REPORT_TOP_POSTS posts. */
export function reportNumbersOf(
  timezone: string,
  posts: readonly ResultsPostDto[],
  summary: ResultsSummary,
): ReportNumbers {
  return {
    timezone,
    totals: summary.totals,
    byPlatform: summary.byPlatform,
    byType: summary.byType,
    topPosts: posts
      .filter((post) => post.capturedAt !== null)
      .sort(byStanding)
      .slice(0, REPORT_TOP_POSTS)
      .map(reportPostOf),
  };
}

/** A report with no numbers yet (queued) or none to speak of. */
export function emptyReportNumbers(timezone: string): ReportNumbers {
  return {
    timezone,
    totals: { ...emptyFigures(), posts: 0 },
    byPlatform: [],
    byType: [],
    topPosts: [],
  };
}

/* ─── Periods ───────────────────────────────────────────────────────────────────────────────── */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function parts(date: string): { year: number; month: number; day: number } {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return { year, month, day };
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const MONTHS_AR = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
] as const;

const isWholeMonth = (start: ReturnType<typeof parts>, end: ReturnType<typeof parts>) =>
  start.year === end.year &&
  start.month === end.month &&
  start.day === 1 &&
  end.day === lastDayOfMonth(end.year, end.month);

/** The period in Arabic: "سبتمبر 2026", or "19 سبتمبر و18 أكتوبر 2026" around `joiner`. */
function arabicPeriod(
  start: ReturnType<typeof parts>,
  end: ReturnType<typeof parts>,
  joiner: string,
): string {
  if (isWholeMonth(start, end)) return `${MONTHS_AR[start.month - 1]} ${start.year}`;
  const day = (date: { month: number; day: number }) => `${date.day} ${MONTHS_AR[date.month - 1]}`;
  const from = start.year === end.year ? day(start) : `${day(start)} ${start.year}`;
  return `${from}${joiner}${day(end)} ${end.year}`;
}

/**
 * A whole calendar month reads "September 2026 report", any other period "Report for 1 Sep to
 * 15 Sep 2026". The title is stored and the team edits it, so it is written once, in the language
 * of whoever the report is for.
 */
export function reportTitle(
  periodStart: string,
  periodEnd: string,
  language: AppLanguage = "en",
): string {
  const start = parts(periodStart);
  const end = parts(periodEnd);
  if (language === "ar") {
    return isWholeMonth(start, end)
      ? `تقرير ${arabicPeriod(start, end, "")}`
      : `تقرير الفترة من ${arabicPeriod(start, end, " إلى ")}`;
  }
  if (isWholeMonth(start, end)) return `${MONTHS[start.month - 1]} ${start.year} report`;
  const short = (date: { month: number; day: number }) =>
    `${date.day} ${MONTHS[date.month - 1]!.slice(0, 3)}`;
  return start.year === end.year
    ? `Report for ${short(start)} to ${short(end)} ${end.year}`
    : `Report for ${short(start)} ${start.year} to ${short(end)} ${end.year}`;
}

/**
 * The period in a sentence, in the title's words: "in September 2026" for a whole calendar month,
 * else "between 19 Sep and 18 Oct 2026" (the client reads it under the title, so not ISO dates).
 */
export function periodPhrase(
  periodStart: string,
  periodEnd: string,
  language: AppLanguage = "en",
): string {
  if (language === "ar") {
    const start = parts(periodStart);
    const end = parts(periodEnd);
    return isWholeMonth(start, end)
      ? `في ${arabicPeriod(start, end, "")}`
      : `بين ${arabicPeriod(start, end, " و")}`;
  }
  const title = reportTitle(periodStart, periodEnd);
  if (title.endsWith(" report")) return `in ${title.slice(0, -" report".length)}`;
  return `between ${title.slice("Report for ".length).replace(" to ", " and ")}`;
}

/** The calendar month before the one `today` (YYYY-MM-DD) falls in. */
export function previousMonth(today: string): { periodStart: string; periodEnd: string } {
  const { year, month } = parts(today);
  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  const pad = (value: number) => String(value).padStart(2, "0");
  const label = `${String(previous.year).padStart(4, "0")}-${pad(previous.month)}`;
  return {
    periodStart: `${label}-01`,
    periodEnd: `${label}-${pad(lastDayOfMonth(previous.year, previous.month))}`,
  };
}
