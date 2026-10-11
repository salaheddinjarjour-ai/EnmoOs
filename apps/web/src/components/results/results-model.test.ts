import type { ReportData } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  formatCount,
  formatDay,
  formatPeriod,
  formatRate,
  formatVsUsual,
  presetOf,
  presetRange,
  reportActions,
  reportState,
  standingOf,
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

describe("formats", () => {
  it("writes counts, rates and ratios, and a dash for what is missing", () => {
    expect(formatCount(12400)).toBe("12,400");
    expect(formatCount(null)).toBe("-");
    expect(formatRate(0.0421)).toBe("4.2%");
    expect(formatRate(null)).toBe("-");
    expect(formatVsUsual(1.84)).toBe("1.8×");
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
