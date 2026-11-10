import type { GrowthDto, WeeklyScoreDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  describeDuration,
  formatDuration,
  formatHoursSaved,
  formatPercent,
  formatRate,
  formatScore,
  hasGrowthHistory,
  nearestPoint,
  scoreChartModel,
  scoreSummary,
  yScale,
} from "./growth-model";

function week(weekOf: string, meanScore: number | null, posts = meanScore === null ? 0 : 5) {
  return {
    weekOf,
    meanScore,
    meanEngagementRate: meanScore === null ? null : meanScore * 0.03,
    baseline: meanScore === null ? null : 0.03,
    posts,
  } satisfies WeeklyScoreDto;
}

const EMPTY_GROWTH: GrowthDto = {
  briefToLiveMedianHours: null,
  briefToReadyMedianHours: null,
  campaignsLive: 0,
  campaignsReady: 0,
  approvalPassRate: null,
  approvedPosts: 0,
  weeklyScores: [],
  baselines: [],
  hoursSaved: { value: 0, isEstimate: true, perType: [] },
};

describe("number formats", () => {
  it("reads durations in hours, and in days from three days on", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(0.2)).toBe("12 min");
    expect(formatDuration(0.001)).toBe("1 min");
    expect(describeDuration(0.5)).toBe("30 minutes");
    expect(formatDuration(4.54)).toBe("4.5 h");
    expect(formatDuration(6)).toBe("6 h");
    expect(formatDuration(36.4)).toBe("36 h");
    expect(formatDuration(100.8)).toBe("4.2 d");
    expect(describeDuration(36.4)).toBe("36 hours");
    expect(describeDuration(null)).toBe("not measured yet");
  });

  it("formats rates, scores, shares and hours saved", () => {
    expect(formatPercent(0.8333)).toBe("83%");
    expect(formatPercent(null)).toBe("—");
    expect(formatRate(0.0482)).toBe("4.8%");
    expect(formatRate(0.00042)).toBe("0.04%");
    expect(formatScore(1.4163)).toBe("1.4×");
    expect(formatScore(0.54)).toBe("0.54×");
    expect(formatHoursSaved(4.5)).toBe("4.5 h");
    expect(formatHoursSaved(42.3)).toBe("42 h");
  });
});

describe("hasGrowthHistory", () => {
  it("is false until something is measured", () => {
    expect(hasGrowthHistory(EMPTY_GROWTH)).toBe(false);
    expect(hasGrowthHistory({ ...EMPTY_GROWTH, weeklyScores: [week("2027-03-01", null)] })).toBe(
      false,
    );
    expect(hasGrowthHistory({ ...EMPTY_GROWTH, weeklyScores: [week("2027-03-01", 1.3)] })).toBe(
      true,
    );
    expect(hasGrowthHistory({ ...EMPTY_GROWTH, approvedPosts: 2 })).toBe(true);
  });
});

describe("yScale", () => {
  it("always leaves room above the baseline, on round ticks", () => {
    expect(yScale(0)).toEqual({ yMax: 1.5, step: 0.5 });
    expect(yScale(1.3)).toEqual({ yMax: 1.5, step: 0.5 });
    expect(yScale(2.1)).toEqual({ yMax: 2.5, step: 0.5 });
    expect(yScale(3.4)).toEqual({ yMax: 4, step: 1 });
    expect(yScale(9)).toEqual({ yMax: 10, step: 2 });
  });
});

describe("scoreChartModel", () => {
  const weeks = [
    week("2027-02-15", null),
    week("2027-02-22", 1.2),
    week("2027-03-01", 1.9),
    week("2027-03-08", null),
    week("2027-03-15", 2.1),
  ];
  const model = scoreChartModel(weeks, { width: 500, height: 200 });

  it("spreads the weeks across the plot and breaks the line at unscored weeks", () => {
    expect(model.points.map((point) => point.x)).toEqual([40, 141, 242, 343, 444]);
    expect(model.points[0]!.y).toBeNull();
    expect(model.points[3]!.y).toBeNull();
    // Weeks 2–3 form a line; week 5 stands alone as a marker.
    expect(model.segments).toHaveLength(1);
    expect(model.segments[0]).toMatch(/^M141 \S+ L242 \S+$/);
    expect(model.latest?.week.weekOf).toBe("2027-03-15");
  });

  it("puts the baseline at 1× on the same scale as the ticks", () => {
    expect(model.yMax).toBe(2.5);
    expect(model.ticks.map((tick) => tick.label)).toEqual([
      "0×",
      "0.5×",
      "1×",
      "1.5×",
      "2×",
      "2.5×",
    ]);
    const one = model.ticks.find((tick) => tick.value === 1)!;
    expect(model.baselineY).toBe(one.y);
    // Higher scores sit higher on screen.
    expect(model.points[2]!.y!).toBeLessThan(model.points[1]!.y!);
  });

  it("finds the week nearest a pointer", () => {
    expect(nearestPoint(model, 0)?.index).toBe(0);
    expect(nearestPoint(model, 200)?.index).toBe(2);
    expect(nearestPoint(model, 1000)?.index).toBe(4);
  });

  it("names every other week on a crowded axis, always the newest", () => {
    expect(model.points.every((point) => point.labelled)).toBe(true);
    const twelve = Array.from({ length: 12 }, (_, index) =>
      week(`2027-01-${String(index + 1).padStart(2, "0")}`, index > 8 ? 1.5 : null),
    );
    const labelled = scoreChartModel(twelve).points.filter((point) => point.labelled);
    expect(labelled.map((point) => point.index)).toEqual([1, 3, 5, 7, 9, 11]);
    const latestScored = [...twelve.slice(0, 11), week("2027-01-12", null)];
    expect(
      scoreChartModel(latestScored)
        .points.filter((point) => point.labelled)
        .map((point) => point.index),
    ).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it("centres a lone week", () => {
    const single = scoreChartModel([week("2027-03-01", 1.4)], { width: 500, height: 200 });
    expect(single.points[0]!.x).toBe((40 + 444) / 2);
    expect(single.segments).toEqual([]);
  });
});

describe("scoreSummary", () => {
  it("says how the score moved from the first scored week to the latest", () => {
    expect(
      scoreSummary([week("2027-03-01", 1.4), week("2027-03-08", null), week("2027-03-15", 2.38)]),
    ).toBe(
      "Weekly mean score against the account baseline (1.0×): 1.4× in the week of 1 Mar, 2.4× in the week of 15 Mar; it rose 70% over 2 scored weeks.",
    );
    expect(scoreSummary([week("2027-03-01", 1.4)])).toContain("the only scored week so far");
    expect(scoreSummary([week("2027-03-01", null)])).toContain("no scored weeks yet");
    expect(scoreSummary([week("2027-03-01", 2), week("2027-03-08", 1.5)])).toContain("fell 25%");
  });
});
