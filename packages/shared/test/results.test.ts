import { describe, expect, it } from "vitest";
import {
  CreateReportRequest,
  PERFORMANCE_ALERT,
  REPORT_LIMITS,
  ReportData,
  ReportOutput,
  ResultsQuery,
  UpdateReportRequest,
  performanceSignal,
  resultsPath,
  validateReport,
  type ReportInput,
} from "../src";

const FIGURES = {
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

function reportInput(bannedWords: string[] = []): ReportInput {
  return {
    client: { id: "c1", name: "Barada Pack", timezone: "Asia/Riyadh", bannedWords },
    periodStart: "2026-09-01",
    periodEnd: "2026-09-30",
    timezone: "Asia/Riyadh",
    totals: { ...FIGURES, posts: 0 },
    byPlatform: [],
    byType: [],
    topPosts: [],
  };
}

describe("performanceSignal", () => {
  it("is under half or over twice the baseline, strictly", () => {
    expect(performanceSignal(0.49, 24)).toBe("underperforming");
    expect(performanceSignal(0.5, 24)).toBeNull();
    expect(performanceSignal(1, 72)).toBeNull();
    expect(performanceSignal(2, 24)).toBeNull();
    expect(performanceSignal(2.01, 168)).toBe("outperforming");
  });

  it("waits for a capture at the minimum age and for a ratio", () => {
    expect(performanceSignal(0.1, PERFORMANCE_ALERT.minAgeHours - 1)).toBeNull();
    expect(performanceSignal(0.1, null)).toBeNull();
    expect(performanceSignal(null, 72)).toBeNull();
  });
});

describe("ResultsQuery", () => {
  it("takes a client alone or with both ends of a range", () => {
    expect(ResultsQuery.safeParse({ clientId: "c1" }).success).toBe(true);
    expect(
      ResultsQuery.safeParse({ clientId: "c1", from: "2026-09-01", to: "2026-09-01" }),
    ).toMatchObject({
      success: true,
    });
  });

  it("refuses half a range, a backwards one and one over a year", () => {
    expect(ResultsQuery.safeParse({ clientId: "c1", from: "2026-09-01" }).success).toBe(false);
    expect(
      ResultsQuery.safeParse({ clientId: "c1", from: "2026-09-02", to: "2026-09-01" }).success,
    ).toBe(false);
    expect(
      ResultsQuery.safeParse({ clientId: "c1", from: "2025-09-01", to: "2026-09-02" }).success,
    ).toBe(false);
    expect(
      ResultsQuery.safeParse({ clientId: "c1", from: "2025-09-01", to: "2026-08-31" }).success,
    ).toBe(true);
  });

  it("links an alert to the client's results", () => {
    expect(resultsPath("c 1")).toBe("/results?client=c%201");
  });
});

describe("report requests", () => {
  it("needs a period that ends on or after its start", () => {
    const base = { clientId: "c1", periodStart: "2026-09-01" };
    expect(CreateReportRequest.safeParse({ ...base, periodEnd: "2026-09-30" }).success).toBe(true);
    expect(CreateReportRequest.safeParse({ ...base, periodEnd: "2026-08-31" }).success).toBe(false);
  });

  it("needs something to change and trims the summary", () => {
    expect(UpdateReportRequest.safeParse({}).success).toBe(false);
    expect(UpdateReportRequest.parse({ summary: "  Steady month.  " }).summary).toBe(
      "Steady month.",
    );
    expect(UpdateReportRequest.safeParse({ status: "READY" }).success).toBe(true);
  });

  it("reads stored data with no build behind it", () => {
    const data = {
      timezone: "UTC",
      totals: { ...FIGURES, posts: 0 },
      byPlatform: [],
      byType: [],
      topPosts: [],
      state: "QUEUED",
      error: null,
      builtAt: null,
    };
    expect(ReportData.parse(data).state).toBe("QUEUED");
  });
});

describe("validateReport", () => {
  it("accepts a plain summary", () => {
    expect(
      validateReport(reportInput(), ReportOutput.parse({ summary: "A steady month." })),
    ).toEqual([]);
  });

  it("rejects a banned word, in any casing", () => {
    const issues = validateReport(reportInput(["cheap"]), { summary: "Not CHEAP at all." });
    expect(issues).toEqual([
      {
        path: "summary",
        message: 'Uses the banned word "cheap". Rewrite without it.',
      },
    ]);
  });

  it("rejects a summary over the limit", () => {
    const issues = validateReport(reportInput(), {
      summary: "x".repeat(REPORT_LIMITS.summaryMaxChars + 1),
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain("keep it under");
  });
});
