import type { ReportData } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  ageLabel,
  formatCount,
  formatDay,
  formatMeasured,
  formatPeriod,
  formatRate,
  formatVsUsual,
  formatClientDateTime,
  measuredLine,
  outLabel,
  presetOf,
  presetRange,
  provenanceOf,
  reportActions,
  reportRowLine,
  reportState,
  resultsHref,
  standingOf,
  testNumbersNote,
  viewsLine,
} from "./results-model";

const ZERO = {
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

function report(
  status: "DRAFT" | "READY" | "SENT",
  summary: string,
  data: Partial<ReportData> = {},
) {
  return {
    status,
    summary,
    data: {
      timezone: "UTC",
      totals: { ...ZERO, posts: 0 },
      byPlatform: [],
      byType: [],
      topPosts: [],
      state: "BUILT",
      error: null,
      builtAt: "2026-11-05T09:00:00.000Z",
      ...data,
    } satisfies ReportData,
  };
}

describe("reportRowLine", () => {
  const period = { periodStart: "2026-10-05", periodEnd: "2026-10-11" };

  it("says what a built report holds instead of repeating the period the title carries", () => {
    const built = report("DRAFT", "x", { totals: { ...ZERO, posts: 4, views: 42436 } });
    expect(reportRowLine({ ...period, data: built.data })).toBe("4 posts · 42,436 views");
    const one = report("DRAFT", "x", { totals: { ...ZERO, posts: 1, views: 90 } });
    expect(reportRowLine({ ...period, data: one.data })).toBe("1 post · 90 views");
    expect(reportRowLine({ ...period, data: report("DRAFT", "x").data })).toBe(
      "Nothing was published in this period",
    );
  });

  it("falls back to the period while the report is not built", () => {
    const queued = report("DRAFT", "", { state: "QUEUED" });
    expect(reportRowLine({ ...period, data: queued.data })).toBe("5 Oct to 11 Oct 2026");
  });
});

describe("formats", () => {
  it("writes counts, rates and ratios, and a dash for what is missing", () => {
    expect(formatCount(12400)).toBe("12,400");
    expect(formatCount(null)).toBe("-");
    // A sum over posts none of which has numbers yet is unknown, not zero.
    expect(formatMeasured(0, { measured: 0 })).toBe("-");
    expect(formatMeasured(0, { measured: 2 })).toBe("0");
    expect(formatMeasured(7900, { measured: 3 })).toBe("7,900");
    expect(formatRate(0.0421)).toBe("4.2%");
    expect(formatRate(null)).toBe("-");
    expect(formatVsUsual(1.84)).toBe("1.8×");
    // Below 1×, two decimals: 0.54× and 0.48× are told apart.
    expect(formatVsUsual(0.54)).toBe("0.54×");
    expect(formatVsUsual(0.48)).toBe("0.48×");
    expect(formatVsUsual(1.16)).toBe("1.2×");
    expect(formatVsUsual(null)).toBe("-");
  });

  it("calls a post about usual within a tenth of its baseline", () => {
    expect([0.5, 0.89, 0.9, 1, 1.1, 1.11, 3].map(standingOf)).toEqual([
      "below",
      "below",
      "usual",
      "usual",
      "usual",
      "above",
      "above",
    ]);
    expect(standingOf(null)).toBeNull();
  });

  it("writes days the same wherever the viewer is", () => {
    expect(formatDay("2026-10-01")).toBe("1 Oct 2026");
    expect(formatPeriod("2026-10-01", "2026-10-31")).toBe("1 Oct to 31 Oct 2026");
    expect(formatPeriod("2025-12-20", "2026-01-15")).toBe("20 Dec 2025 to 15 Jan 2026");
    expect(formatPeriod("2026-10-01", "2026-10-01")).toBe("1 Oct 2026");
  });

  it("writes September as Sep, as the report titles do", () => {
    expect(formatDay("2026-09-12")).toBe("12 Sep 2026");
    expect(formatPeriod("2026-09-12", "2026-10-11")).toBe("12 Sep to 11 Oct 2026");
  });

  it("says a post's views were not captured instead of printing a dash", () => {
    expect(viewsLine(18247, 0.094)).toBe("18,247 views · 9.4%");
    expect(viewsLine(null, 0.031)).toBe("Views not in yet · 3.1%");
  });

  it("counts platform posts in words a person can follow", () => {
    expect(measuredLine(8, 8)).toBe(
      "8 platform posts measured (a post on two platforms counts twice)",
    );
    expect(measuredLine(1, 1)).toBe(
      "1 platform post measured (a post on two platforms counts twice)",
    );
    expect(measuredLine(5, 8)).toBe("5 of 8 platform posts have numbers so far");
  });
});

describe("quick ranges", () => {
  // 21:30 UTC on 30 September is already 1 October in Riyadh.
  const now = new Date("2026-09-30T21:30:00Z");

  it("end on the client's today, not the viewer's", () => {
    expect(presetRange(7, "Asia/Riyadh", now)).toEqual({ from: "2026-09-25", to: "2026-10-01" });
    expect(presetRange(30, "UTC", now)).toEqual({ from: "2026-09-01", to: "2026-09-30" });
  });

  it("are recognised when a range is exactly one", () => {
    expect(presetOf(presetRange(30, "UTC", now), "UTC", now)).toBe(30);
    expect(presetOf({ from: "2026-09-02", to: "2026-09-30" }, "UTC", now)).toBeNull();
  });
});

describe("reportState and reportActions", () => {
  it("tells a build in progress and a failed one apart", () => {
    const building = report("DRAFT", "", { state: "QUEUED" });
    expect(reportState(building)).toMatchObject({ label: "Building", tone: "muted" });
    expect(reportActions(building)).toMatchObject({
      edit: true,
      markReady: false,
      buildAgain: true,
    });

    const failed = report("DRAFT", "", { state: "FAILED", error: "Try again in a moment." });
    expect(reportState(failed)).toMatchObject({
      label: "Build failed",
      note: "Try again in a moment.",
    });
  });

  it("asks for a summary when the build left none", () => {
    const state = reportState(report("DRAFT", " ", { error: "The Analyst could not." }));
    expect(state).toMatchObject({ label: "Needs a summary", note: "The Analyst could not." });
    expect(reportActions(report("DRAFT", " ")).markReady).toBe(false);
  });

  it("moves a draft to ready to sent, and a sent report is final", () => {
    const draft = report("DRAFT", "A steady month.");
    expect(reportState(draft).label).toBe("Draft");
    expect(reportActions(draft)).toMatchObject({ markReady: true, markSent: false, link: false });

    const ready = report("READY", "A steady month.");
    expect(reportState(ready)).toMatchObject({ label: "Ready", tone: "positive" });
    expect(reportActions(ready)).toMatchObject({ backToDraft: true, markSent: true, edit: true });

    const sent = report("SENT", "A steady month.");
    expect(reportState(sent).label).toBe("Sent");
    expect(reportActions(sent)).toEqual({
      edit: false,
      markReady: false,
      backToDraft: false,
      markSent: false,
      buildAgain: false,
      link: true,
    });
  });
});

describe("when a post went out", () => {
  it("says the time in the client's zone, as the days are", () => {
    expect(formatClientDateTime("2026-11-11T08:01:00.000Z", "Asia/Riyadh")).toBe(
      "11 Nov 2026, 11:01",
    );
    expect(formatClientDateTime("2026-11-11T08:01:00.000Z", "UTC")).toBe("11 Nov 2026, 08:01");
  });

  it("never calls a test run published", () => {
    expect(outLabel({ dryRun: true })).toBe("Test run");
    expect(outLabel({ dryRun: false })).toBe("Published");
  });
});

describe("where the numbers come from (milestone 7)", () => {
  const post = {
    source: "meta" as const,
    ageHours: 72,
    capturedAt: "2026-11-06T10:20:00.000Z",
    dryRun: false,
  };

  it("names the source, the post's age at the capture and when it was measured", () => {
    expect(provenanceOf(post)).toEqual({
      label: "Meta",
      test: false,
      age: "3 days after posting",
      capturedAt: "2026-11-06T10:20:00.000Z",
    });
    expect(provenanceOf({ ...post, source: "tiktok", ageHours: 24 }).label).toBe("TikTok");
  });

  it("calls test numbers what they are, and says when nothing is measured yet", () => {
    expect(provenanceOf({ ...post, source: "synthetic", dryRun: true })).toMatchObject({
      label: "Test numbers",
      test: true,
    });
    expect(provenanceOf({ ...post, source: null, capturedAt: null, dryRun: true })).toEqual({
      label: "No numbers yet",
      test: true,
      age: null,
      capturedAt: null,
    });
  });

  it("says the age in plain words", () => {
    expect(ageLabel(1)).toBe("1 hour after posting");
    expect(ageLabel(5)).toBe("5 hours after posting");
    expect(ageLabel(24)).toBe("a day after posting");
    expect(ageLabel(168)).toBe("7 days after posting");
    expect(ageLabel(null)).toBeNull();
  });

  it("says how many are test numbers, and that the totals count them", () => {
    expect(testNumbersNote(0)).toBeNull();
    expect(testNumbersNote(1)).toBe(
      "1 platform post here has test numbers: it was never really published. The totals include it.",
    );
    expect(testNumbersNote(3)).toMatch(/^3 platform posts here have test numbers/);
  });

  it("carries the client and the campaign in the address", () => {
    expect(resultsHref("cl1", "c1")).toBe("/results?client=cl1&campaign=c1");
    expect(resultsHref("cl1")).toBe("/results?client=cl1");
  });
});
