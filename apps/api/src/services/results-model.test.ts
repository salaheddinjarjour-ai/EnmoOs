import { describe, expect, it } from "vitest";
import {
  figuresOf,
  newestBaselines,
  periodPhrase,
  postRowOf,
  previousMonth,
  reportNumbersOf,
  reportTitle,
  summarize,
  type BaselineRow,
  type CaptureRow,
  type PublishedVariant,
} from "./results-model";

const BASELINES = newestBaselines([
  {
    platform: "INSTAGRAM",
    engagementRate: 0.04,
    source: "platform_history",
    computedAt: new Date("2026-09-01"),
  },
  {
    platform: "INSTAGRAM",
    engagementRate: 0.02,
    source: "default_benchmark",
    computedAt: new Date("2026-08-01"),
  },
  {
    platform: "TIKTOK",
    engagementRate: 0.05,
    source: "enmo_history",
    computedAt: new Date("2026-09-01"),
  },
] satisfies BaselineRow[]);

function capture(rate: number | null, overrides: Partial<CaptureRow> = {}): CaptureRow {
  return {
    capturedAt: new Date("2026-09-10T12:00:00Z"),
    ageHours: 72,
    source: "meta",
    views: 1000,
    reach: 800,
    likes: 40,
    comments: 5,
    shares: 3,
    saves: 2,
    engagements: 50,
    engagementRate: rate,
    ...overrides,
  };
}

let seq = 0;
function variant(overrides: Partial<PublishedVariant> = {}): PublishedVariant {
  seq += 1;
  return {
    variantId: `v${seq}`,
    postId: `post${seq}`,
    campaignId: "camp1",
    campaignName: "September",
    ref: `p${seq}`,
    hook: null,
    angle: null,
    type: "REEL",
    platform: "INSTAGRAM",
    publishedAt: new Date(Date.UTC(2026, 8, 1, 9) + seq * 6 * 3_600_000),
    liveUrl: null,
    dryRun: false,
    capture: capture(0.04),
    ...overrides,
  };
}

describe("newestBaselines", () => {
  it("keeps the newest row of each platform", () => {
    expect(BASELINES.get("INSTAGRAM")?.engagementRate).toBe(0.04);
    expect(BASELINES.get("TIKTOK")?.source).toBe("enmo_history");
    expect(BASELINES.has("FACEBOOK")).toBe(false);
  });
});

describe("postRowOf", () => {
  it("titles a post by its hook, else its angle, else its ref", () => {
    expect(
      postRowOf(variant({ hook: " Iced, after iftar ", angle: "Golden" }), BASELINES).title,
    ).toBe("Iced, after iftar");
    expect(postRowOf(variant({ angle: "Golden" }), BASELINES).title).toBe("Golden");
    expect(postRowOf(variant({ ref: "p7" }), BASELINES).title).toBe("p7");
  });

  it("measures the latest capture against the platform's baseline", () => {
    const row = postRowOf(variant({ capture: capture(0.01) }), BASELINES);
    expect(row).toMatchObject({
      baselineRate: 0.04,
      vsBaseline: 0.25,
      ageHours: 72,
      signal: "underperforming",
    });
    expect(postRowOf(variant({ capture: capture(0.1) }), BASELINES).signal).toBe("outperforming");
    expect(postRowOf(variant({ capture: capture(0.04) }), BASELINES).signal).toBeNull();
  });

  it("has no ratio without a capture, a rate or a baseline, and no signal before 24 hours", () => {
    expect(postRowOf(variant({ capture: null }), BASELINES)).toMatchObject({
      capturedAt: null,
      views: null,
      vsBaseline: null,
      signal: null,
    });
    expect(postRowOf(variant({ capture: capture(null) }), BASELINES).vsBaseline).toBeNull();
    expect(postRowOf(variant({ platform: "FACEBOOK" }), BASELINES)).toMatchObject({
      baselineRate: null,
      vsBaseline: null,
    });
    expect(
      postRowOf(variant({ capture: capture(0.001, { ageHours: 20 }) }), BASELINES).signal,
    ).toBeNull();
  });
});

describe("figuresOf", () => {
  it("adds up the measured variants and averages their rates", () => {
    const rows = [
      postRowOf(variant({ capture: capture(0.02) }), BASELINES),
      postRowOf(
        variant({ capture: capture(0.06, { views: null, likes: 10, engagements: 20 }) }),
        BASELINES,
      ),
      postRowOf(variant({ capture: null }), BASELINES),
    ];
    const figures = figuresOf(rows);
    expect(figures).toMatchObject({
      variants: 3,
      measured: 2,
      views: 1000,
      reach: 1600,
      likes: 50,
      comments: 10,
      shares: 6,
      saves: 4,
      engagements: 70,
    });
    expect(figures.engagementRate).toBeCloseTo(0.04, 12);
    // (0.02 / 0.04 + 0.06 / 0.04) / 2
    expect(figures.vsBaseline).toBeCloseTo(1, 12);
  });

  it("is empty with nothing to add", () => {
    expect(figuresOf([])).toMatchObject({
      variants: 0,
      measured: 0,
      engagementRate: null,
      vsBaseline: null,
    });
  });
});

describe("summarize", () => {
  const rows = (rates: (number | null)[]) =>
    rates.map((rate) =>
      postRowOf(variant({ capture: rate === null ? null : capture(rate) }), BASELINES),
    );

  it("names at most three best and three worst, never the same post twice", () => {
    for (const [count, best, worst] of [
      [1, 1, 0],
      [2, 1, 1],
      [3, 2, 1],
      [5, 3, 2],
      [8, 3, 3],
    ] as const) {
      const rates = Array.from({ length: count }, (_, i) => 0.01 + i * 0.01);
      const summary = summarize(rows(rates), BASELINES);
      expect([summary.best.length, summary.worst.length]).toEqual([best, worst]);
      const ids = [...summary.best, ...summary.worst].map((post) => post.variantId);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("orders best from the top and worst from the bottom, and leaves out what has no ratio", () => {
    const summary = summarize(rows([0.04, 0.08, 0.01, null, 0.02]), BASELINES);
    expect(summary.best.map((post) => post.vsBaseline)).toEqual([2, 1]);
    expect(summary.worst.map((post) => post.vsBaseline)).toEqual([0.25, 0.5]);
  });

  it("breaks down by platform and type in a fixed order and counts distinct posts", () => {
    const a = variant({ platform: "TIKTOK", type: "TIKTOK", capture: capture(0.05) });
    const b = variant({ type: "CAROUSEL", capture: capture(0.04) });
    const c = variant({ postId: b.postId, platform: "FACEBOOK", type: "CAROUSEL", capture: null });
    const summary = summarize(
      [a, b, c].map((v) => postRowOf(v, BASELINES)),
      BASELINES,
    );
    expect(summary.totals).toMatchObject({ posts: 2, variants: 3, measured: 2 });
    expect(summary.byPlatform.map((row) => [row.platform, row.variants, row.baselineRate])).toEqual(
      [
        ["INSTAGRAM", 1, 0.04],
        ["FACEBOOK", 1, null],
        ["TIKTOK", 1, 0.05],
      ],
    );
    expect(summary.byType.map((row) => row.type)).toEqual(["TIKTOK", "CAROUSEL"]);
    expect(summary.baselines.map((baseline) => baseline.platform)).toEqual(["INSTAGRAM", "TIKTOK"]);
  });

  it("lists every variant newest first", () => {
    const summary = summarize(rows([0.04, 0.04, 0.04]), BASELINES);
    const times = summary.posts.map((post) => post.publishedAt);
    expect(times).toEqual([...times].sort().reverse());
  });
});

describe("reportNumbersOf", () => {
  it("keeps the five best measured posts, with nothing that points into the workspace", () => {
    const posts = Array.from({ length: 7 }, (_, i) =>
      postRowOf(variant({ capture: capture(0.01 * (i + 1)) }), BASELINES),
    ).concat(postRowOf(variant({ capture: null }), BASELINES));
    const numbers = reportNumbersOf("Asia/Riyadh", posts, summarize(posts, BASELINES));
    expect(numbers.topPosts).toHaveLength(5);
    expect(numbers.topPosts.map((post) => Math.round(post.vsBaseline! * 100) / 100)).toEqual([
      1.75, 1.5, 1.25, 1, 0.75,
    ]);
    expect(Object.keys(numbers.topPosts[0]!).sort()).toEqual([
      "engagementRate",
      "engagements",
      "liveUrl",
      "platform",
      "publishedAt",
      "reach",
      "title",
      "type",
      "views",
      "vsBaseline",
    ]);
    expect(numbers.totals.variants).toBe(8);
  });
});

describe("periods", () => {
  it("titles a whole month by its name and any other period by its days", () => {
    expect(reportTitle("2026-09-01", "2026-09-30")).toBe("September 2026 report");
    expect(reportTitle("2028-02-01", "2028-02-29")).toBe("February 2028 report");
    expect(reportTitle("2026-09-01", "2026-09-29")).toBe("Report for 1 Sep to 29 Sep 2026");
    expect(reportTitle("2026-09-16", "2026-10-15")).toBe("Report for 16 Sep to 15 Oct 2026");
    expect(reportTitle("2025-12-20", "2026-01-15")).toBe("Report for 20 Dec 2025 to 15 Jan 2026");
  });

  it("puts the period in a sentence in the title's words, not ISO dates", () => {
    expect(periodPhrase("2026-09-01", "2026-09-30")).toBe("in September 2026");
    expect(periodPhrase("2026-09-19", "2026-10-18")).toBe("between 19 Sep and 18 Oct 2026");
    expect(periodPhrase("2025-12-20", "2026-01-15")).toBe("between 20 Dec 2025 and 15 Jan 2026");
  });

  it("writes both in Arabic for someone who works in Arabic", () => {
    expect(reportTitle("2026-09-01", "2026-09-30", "ar")).toBe("تقرير سبتمبر 2026");
    expect(reportTitle("2026-09-16", "2026-10-15", "ar")).toBe(
      "تقرير الفترة من 16 سبتمبر إلى 15 أكتوبر 2026",
    );
    expect(periodPhrase("2026-09-01", "2026-09-30", "ar")).toBe("في سبتمبر 2026");
    expect(periodPhrase("2025-12-20", "2026-01-15", "ar")).toBe(
      "بين 20 ديسمبر 2025 و15 يناير 2026",
    );
  });

  it("finds the month before a day, across years and leap days", () => {
    expect(previousMonth("2026-10-11")).toEqual({
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
    });
    expect(previousMonth("2027-01-01")).toEqual({
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
    });
    expect(previousMonth("2028-03-31")).toEqual({
      periodStart: "2028-02-01",
      periodEnd: "2028-02-29",
    });
  });
});
