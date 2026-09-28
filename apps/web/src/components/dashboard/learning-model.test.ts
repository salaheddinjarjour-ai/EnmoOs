import type { AnalyzeClientResponse } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  analysisNotice,
  arrivedSince,
  bucketHours,
  conditionLabel,
  formatLift,
  learningStanding,
  liftCheck,
} from "./learning-model";

describe("conditionLabel", () => {
  it("names numeric conditions with their side of the threshold", () => {
    expect(conditionLabel({ metric: "hook_sec", direction: "lower", threshold: 1.2 })).toBe(
      "Hook timing under 1.2 s",
    );
    expect(conditionLabel({ metric: "hashtag_count", direction: "higher", threshold: 5 })).toBe(
      "Hashtags 5 hashtags or more",
    );
    expect(conditionLabel({ metric: "time_bucket", direction: "equals", threshold: 6 })).toBe(
      "Time of day 18:00–20:59",
    );
  });

  it("leaves categorical ones to the takeaway, which names the category", () => {
    expect(conditionLabel({ metric: "hook_type", direction: "equals", threshold: null })).toBe(
      "Hook type",
    );
  });
});

describe("learningStanding", () => {
  it("waits for the Strategist only on what a strategy sets, and leaves the rest to the team", () => {
    expect(learningStanding({ applied: true, metric: "hook_sec" })).toEqual({ kind: "applied" });
    for (const metric of ["hook_sec", "hook_type", "pillar"] as const) {
      expect(learningStanding({ applied: false, metric })).toEqual({ kind: "waiting" });
    }
    expect(learningStanding({ applied: false, metric: "time_bucket" })).toEqual({
      kind: "team",
      note: "The scheduler learns posting times from the scores itself.",
    });
    expect(learningStanding({ applied: false, metric: "hashtag_count" })).toEqual({
      kind: "team",
      note: "The Strategist doesn't set hashtags: weigh it when briefing or editing.",
    });
    expect(learningStanding({ applied: false, metric: "post_type" }).kind).toBe("team");
  });
});

describe("lifts", () => {
  it("formats a lift and compares the claim with the measured lift", () => {
    expect(formatLift(2.9437)).toBe("2.94×");
    expect(liftCheck({ claimedLift: 3, computedLift: 2.95 })).toBe("matches");
    expect(liftCheck({ claimedLift: 3, computedLift: 2.2 })).toBe("overstated");
    expect(liftCheck({ claimedLift: 1.5, computedLift: 2 })).toBe("understated");
  });

  it("reads buckets as the hours they cover", () => {
    expect(bucketHours(0)).toBe("00:00–02:59");
    expect(bucketHours(7)).toBe("21:00–23:59");
  });
});

describe("arrivedSince", () => {
  it("marks learnings that weren't there on first load", () => {
    const items = [{ id: "l3" }, { id: "l2" }, { id: "l1" }];
    expect(arrivedSince(null, items)).toEqual(new Set());
    expect(arrivedSince(new Set(["l1", "l2"]), items)).toEqual(new Set(["l3"]));
  });
});

describe("analysisNotice", () => {
  const base: AnalyzeClientResponse = {
    clientId: "c1",
    weekOf: "2027-03-01",
    status: "analyzed",
    reportId: "r1",
    learningIds: ["l1", "l2"],
    reason: null,
  };

  it("reports a written analysis with its learnings", () => {
    expect(analysisNotice(base)).toEqual({
      tone: "success",
      title: "Analysis written for the week of 1 Mar",
      description: "2 new learnings for the next brief.",
    });
    expect(analysisNotice({ ...base, learningIds: [] }).description).toBe(
      "Nothing new stood out this week.",
    );
  });

  it("passes on why nothing was analysed, and says when the Analyst runs in the background", () => {
    expect(
      analysisNotice({
        ...base,
        status: "skipped",
        reportId: null,
        learningIds: [],
        reason: "Only 2 posts were scored that week; the Analyst needs 4.",
      }),
    ).toEqual({
      tone: "info",
      title: "Nothing to analyse for the week of 1 Mar",
      description: "Only 2 posts were scored that week; the Analyst needs 4.",
    });
    const queued = analysisNotice({ ...base, status: "queued", learningIds: [], reason: null });
    expect(queued.title).toBe("The Analyst is reading the week of 1 Mar");
    expect(queued.description).toContain("waits for a later run");
    expect(queued.description).toContain("shows in Alerts");
    // A quiet week queued to complete the week before says so.
    const completing =
      "Only 1 post went live in the week of 2027-03-01; the Analyst needs at least 4 scored posts. The Analyst reads the week of 2027-02-22 again, with the posts scored since its report.";
    expect(
      analysisNotice({ ...base, status: "queued", learningIds: [], reason: completing })
        .description,
    ).toBe(completing);
  });
});
