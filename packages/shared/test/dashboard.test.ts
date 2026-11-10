import { describe, expect, it } from "vitest";
import {
  AnalyzeClientResponse,
  GrowthDto,
  LEARNINGS_PAGE_DEFAULT,
  LearningDto,
  LearningListQuery,
  PipelineDto,
  REALTIME_PAYLOADS,
} from "../src";

const growth = {
  briefToLiveMedianHours: 52.5,
  briefToReadyMedianHours: 6,
  campaignsLive: 2,
  campaignsReady: 3,
  approvalPassRate: 0.75,
  approvedPosts: 24,
  weeklyScores: [
    { weekOf: "2027-03-01", meanScore: 1.4, meanEngagementRate: 0.056, baseline: 0.04, posts: 12 },
    { weekOf: "2027-03-08", meanScore: null, meanEngagementRate: null, baseline: null, posts: 0 },
  ],
  baselines: [
    {
      platform: "INSTAGRAM",
      engagementRate: 0.04,
      source: "platform_history",
      computedAt: "2027-03-08T06:00:00.000Z",
    },
  ],
  hoursSaved: { value: 31.5, isEstimate: true, perType: [{ type: "REEL", posts: 6, hours: 17 }] },
};

describe("dashboard DTOs", () => {
  it("labels hours saved as an estimate, always", () => {
    expect(GrowthDto.parse(growth)).toEqual(growth);
    expect(
      GrowthDto.safeParse({ ...growth, hoursSaved: { ...growth.hoursSaved, isEstimate: false } })
        .success,
    ).toBe(false);
    expect(GrowthDto.safeParse({ ...growth, approvalPassRate: 1.2 }).success).toBe(false);
  });

  it("pages learnings newest first with a coerced limit", () => {
    expect(LearningListQuery.parse({})).toEqual({ limit: LEARNINGS_PAGE_DEFAULT });
    expect(LearningListQuery.parse({ clientId: "c1", limit: "5", cursor: "l9" })).toEqual({
      clientId: "c1",
      limit: 5,
      cursor: "l9",
    });
    expect(LearningListQuery.safeParse({ limit: "0" }).success).toBe(false);
  });

  it("shapes learnings with claimed and computed lift and where they were applied", () => {
    const learning = {
      id: "l1",
      clientId: "c1",
      reportId: "r1",
      weekOf: "2027-03-01",
      takeaway: "Hooks landing under 1.2s scored 3.0× the rest.",
      recommendation: "Land every video's hook before 1.2s.",
      metric: "hook_sec",
      direction: "lower",
      threshold: 1.2,
      claimedLift: 3,
      computedLift: 2.94,
      confidence: "HIGH",
      appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL"] },
      evidencePostIds: ["p_a", "p_b"],
      evidence: [],
      applied: true,
      appliedAt: "2027-03-09T10:00:00.000Z",
      appliedInCampaignId: "camp2",
      appliedInCampaign: { id: "camp2", name: "Week two" },
      createdAt: "2027-03-08T06:00:00.000Z",
    };
    expect(LearningDto.parse(learning)).toEqual(learning);
    expect(LearningDto.safeParse({ ...learning, metric: "vibes" }).success).toBe(false);
  });

  it("keeps the kanban's seven columns with counts", () => {
    const pipeline = {
      columns: [{ column: "LIVE", label: "Live", count: 3, cards: [] }],
      total: 3,
      needsAttention: 0,
    };
    expect(PipelineDto.parse(pipeline)).toEqual(pipeline);
  });

  it("reports what an on-demand analysis did", () => {
    expect(
      AnalyzeClientResponse.parse({
        clientId: "c1",
        weekOf: "2027-03-01",
        status: "skipped",
        reportId: null,
        learningIds: [],
        reason: "Only 2 scored posts that week.",
      }).status,
    ).toBe("skipped");
    expect(REALTIME_PAYLOADS["learning.created"].shape).toHaveProperty("learningId");
  });
});
