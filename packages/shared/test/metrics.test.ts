import { describe, expect, it } from "vitest";
import {
  APPROVAL_ROUND_MINUTES,
  BASELINE_MIN_ENMO_SAMPLES,
  DEFAULT_BENCHMARK_ER,
  MANUAL_MINUTES,
  addIsoDays,
  approvalPassRate,
  captureAgesFor,
  chooseBaseline,
  dueCaptureAges,
  engagementDenominator,
  engagementRate,
  engagementsOf,
  hoursSaved,
  isBestTimeBucket,
  localSlotOf,
  median,
  score,
  scoringAgesFor,
  weekStartOf,
  type EngagementCounts,
} from "../src";

const counts = (overrides: Partial<EngagementCounts>): EngagementCounts => ({
  views: null,
  reach: null,
  likes: null,
  comments: null,
  shares: null,
  saves: null,
  followers: null,
  ...overrides,
});

describe("capture checkpoints", () => {
  it("captures at 24/72/168h, Instagram stories once at 20h", () => {
    expect(captureAgesFor("INSTAGRAM", "REEL")).toEqual([24, 72, 168]);
    expect(captureAgesFor("FACEBOOK", "STORY")).toEqual([24, 72, 168]);
    expect(captureAgesFor("INSTAGRAM", "STORY")).toEqual([20]);
    expect(captureAgesFor("TIKTOK", "TIKTOK", [48])).toEqual([48]);
    expect(scoringAgesFor("INSTAGRAM", "CAROUSEL")).toEqual([72, 168]);
    expect(scoringAgesFor("INSTAGRAM", "STORY")).toEqual([20]);
  });

  it("lists every due, uncaptured age, oldest first", () => {
    const publishedAt = new Date("2027-03-01T12:00:00Z");
    const target = { platform: "INSTAGRAM", postType: "REEL", publishedAt } as const;
    const at = (hours: number) => new Date(publishedAt.getTime() + hours * 3_600_000);
    expect(dueCaptureAges(target, at(23.9), [])).toEqual([]);
    expect(dueCaptureAges(target, at(24), [])).toEqual([24]);
    expect(dueCaptureAges(target, at(200), [72])).toEqual([24, 168]);
    expect(dueCaptureAges(target, at(200), [24, 72, 168])).toEqual([]);
    expect(dueCaptureAges({ ...target, postType: "STORY" }, at(21), [])).toEqual([20]);
  });
});

describe("engagement rate and score", () => {
  it("sums likes, comments, shares and saves, missing counts as 0", () => {
    expect(engagementsOf(counts({ likes: 10, comments: 2, shares: null, saves: 3 }))).toBe(15);
  });

  it("divides by reach, falling back to views, then followers", () => {
    const base = { likes: 40, comments: 5, shares: 3, saves: 2 };
    expect(engagementRate(counts({ ...base, reach: 1000, views: 2000, followers: 5000 }))).toBe(
      0.05,
    );
    expect(engagementRate(counts({ ...base, reach: 0, views: 2000, followers: 5000 }))).toBe(0.025);
    expect(engagementDenominator(counts({ ...base, followers: 5000 }))).toEqual({
      kind: "followers",
      value: 5000,
    });
    expect(engagementRate(counts(base))).toBeNull();
  });

  it("scores the rate against the baseline", () => {
    expect(score(0.06, 0.04)).toBeCloseTo(1.5, 10);
    expect(score(null, 0.04)).toBeNull();
    expect(score(0.06, 0)).toBeNull();
    expect(score(0.06, null)).toBeNull();
  });
});

describe("chooseBaseline", () => {
  const history = { engagementRate: 0.05, sampleSize: 30 };
  const enmo = { engagementRate: 0.07, sampleSize: BASELINE_MIN_ENMO_SAMPLES };

  it("prefers platform history, then ENMO history, then the benchmark", () => {
    expect(chooseBaseline("INSTAGRAM", { platformHistory: history, enmoHistory: enmo })).toEqual({
      ...history,
      source: "platform_history",
    });
    expect(chooseBaseline("INSTAGRAM", { platformHistory: null, enmoHistory: enmo })).toEqual({
      ...enmo,
      source: "enmo_history",
    });
    expect(
      chooseBaseline("TIKTOK", {
        platformHistory: { engagementRate: 0, sampleSize: 12 },
        enmoHistory: { engagementRate: 0.07, sampleSize: BASELINE_MIN_ENMO_SAMPLES - 1 },
      }),
    ).toEqual({
      engagementRate: DEFAULT_BENCHMARK_ER.TIKTOK,
      sampleSize: 0,
      source: "default_benchmark",
    });
  });
});

describe("client-local time", () => {
  it("places an instant in the client's day, weekday and 3-hour bucket", () => {
    // 2027-03-01 is a Monday; 21:30 UTC is already Tuesday 00:30 in Riyadh (UTC+3).
    expect(localSlotOf(new Date("2027-03-01T21:30:00Z"), "Asia/Riyadh")).toEqual({
      date: "2027-03-02",
      dayOfWeek: 2,
      hour: 0,
      hourBucket: 0,
    });
    expect(localSlotOf(new Date("2027-03-01T13:00:00Z"), "UTC")).toMatchObject({
      dayOfWeek: 1,
      hourBucket: 4,
    });
  });

  it("finds the Monday that starts the client-local week", () => {
    expect(weekStartOf(new Date("2027-03-07T12:00:00Z"), "UTC")).toBe("2027-03-01"); // Sunday
    expect(weekStartOf(new Date("2027-03-01T00:00:00Z"), "UTC")).toBe("2027-03-01"); // Monday
    // Sunday 22:00 UTC is Monday 01:00 in Riyadh: the next week there.
    expect(weekStartOf(new Date("2027-03-07T22:00:00Z"), "Asia/Riyadh")).toBe("2027-03-08");
    expect(addIsoDays("2027-02-27", 2)).toBe("2027-03-01");
  });

  it("marks the buckets that hold a platform's peak hours", () => {
    // Instagram weekdays 11–13 and 19–21: buckets 3 (09–11), 4 (12–14) and 6 (18–20).
    expect([0, 1, 2, 3, 4, 5, 6, 7].filter((b) => isBestTimeBucket("INSTAGRAM", 2, b))).toEqual([
      3, 4, 6,
    ]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].filter((b) => isBestTimeBucket("INSTAGRAM", 0, b))).toEqual([]);
    expect([0, 1, 2, 3, 4, 5, 6, 7].filter((b) => isBestTimeBucket("TIKTOK", 6, b))).toEqual([
      6, 7,
    ]);
    expect(() => isBestTimeBucket("TIKTOK", 1, 8)).toThrow(RangeError);
  });
});

describe("growth maths", () => {
  it("estimates hours saved per type, minus review time, never below zero", () => {
    const saved = hoursSaved([
      { type: "REEL", approvalRounds: 1 },
      { type: "REEL", approvalRounds: 2 },
      { type: "STORY", approvalRounds: 5 },
      { type: "CAROUSEL", approvalRounds: 0 },
    ]);
    expect(MANUAL_MINUTES).toEqual({
      REEL: 180,
      TIKTOK: 150,
      CAROUSEL: 120,
      STATIC: 60,
      STORY: 30,
    });
    expect(APPROVAL_ROUND_MINUTES).toBe(10);
    expect(saved.perType).toEqual([
      { type: "REEL", posts: 2, hours: (170 + 160) / 60 },
      { type: "CAROUSEL", posts: 1, hours: 2 },
      { type: "STORY", posts: 1, hours: 0 },
    ]);
    expect(saved.value).toBeCloseTo((170 + 160 + 120) / 60, 10);
    expect(hoursSaved([])).toEqual({ value: 0, perType: [] });
  });

  it("counts first-round approvals without human edits as passes", () => {
    expect(
      approvalPassRate([
        { approvedRound: 1, humanEditCount: 0 },
        { approvedRound: 1, humanEditCount: 2 },
        { approvedRound: 2, humanEditCount: 0 },
        { approvedRound: 1, humanEditCount: 0 },
      ]),
    ).toBe(0.5);
    expect(approvalPassRate([])).toBeNull();
  });

  it("takes medians", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
