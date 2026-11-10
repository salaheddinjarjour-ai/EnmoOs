import type { AnalyzeClientResponse } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  analysisNotice,
  arrivedSince,
  bucketHours,
  conditionLabel,
  formatLift,
  formatWeekSpan,
  learningStanding,
  liftCheck,
  readableDates,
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
    // As Results writes a ratio: one decimal.
    expect(formatLift(2.9437)).toBe("2.9×");
    expect(formatLift(1.16)).toBe("1.2×");
    // Below 1×, two decimals, so a claim and a measure that differ never read the same.
    expect(formatLift(0.54)).toBe("0.54×");
    expect(formatLift(0.48)).toBe("0.48×");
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

  it("reports a written analysis with its learnings, naming the week Monday to Sunday", () => {
    expect(analysisNotice(base)).toEqual({
      tone: "success",
      title: "Analysis written for the week of 1–7 Mar",
      description: "2 new learnings for the next brief.",
    });
    expect(analysisNotice({ ...base, learningIds: [] }).description).toBe(
      "Nothing new stood out this week.",
    );
    expect(analysisNotice({ ...base, weekOf: "2027-03-29" }).title).toBe(
      "Analysis written for the week of 29 Mar–4 Apr",
    );
  });

  it("says why nothing was analysed, in one voice and one date format, and why that week", () => {
    const skipped = (reason: string | null) =>
      analysisNotice({ ...base, status: "skipped", reportId: null, learningIds: [], reason });
    // The API's own sentence: "went live" against "scored", with an ISO date.
    expect(
      skipped(
        "Only 0 posts went live in the week of 2027-03-01; the Analyst needs at least 4 scored posts.",
      ),
    ).toEqual({
      tone: "info",
      title: "Nothing to analyse for the week of 1–7 Mar",
      description:
        "Only 0 posts went live that week; the Analyst needs at least 4 scored posts, and a post is scored a day or more after it goes live. The Analyst reads the last full week, Monday to Sunday, once its posts have had time to be scored.",
    });
    expect(
      skipped(
        "Only 1 post were scored in the week of 2027-03-01; the Analyst needs at least 4 scored posts.",
      ).description,
    ).toMatch(/^Only 1 post was scored that week; the Analyst needs at least 4 scored posts/);
    // Any other reason passes through, its dates made readable.
    expect(skipped("The week of 2027-03-01 is still running.").description).toBe(
      "The week of 1 Mar is still running.",
    );
    expect(skipped(null).description).toMatch(
      /^There are not enough scored posts yet\. The Analyst/,
    );
  });

  it("says when the Analyst runs in the background", () => {
    const queued = analysisNotice({ ...base, status: "queued", learningIds: [], reason: null });
    expect(queued.title).toBe("The Analyst is reading the week of 1–7 Mar");
    expect(queued.description).toContain("waits for a later run");
    expect(queued.description).toContain("shows in Alerts");
    // A quiet week queued to complete the week before says so, with readable dates.
    const completing =
      "Only 1 post went live in the week of 2027-03-01; the Analyst needs at least 4 scored posts. The Analyst reads the week of 2027-02-22 again, with the posts scored since its report.";
    expect(
      analysisNotice({ ...base, status: "queued", learningIds: [], reason: completing })
        .description,
    ).toBe(
      "Only 1 post went live in the week of 1 Mar; the Analyst needs at least 4 scored posts. The Analyst reads the week of 22 Feb again, with the posts scored since its report.",
    );
  });
});

describe("week words", () => {
  it("formats a week as a span and the API's dates as the feed shows them", () => {
    expect(formatWeekSpan("2027-03-01")).toBe("1–7 Mar");
    expect(formatWeekSpan("2026-09-28")).toBe("28 Sept–4 Oct");
    expect(readableDates("from 2027-03-01 to 2027-03-07")).toBe("from 1 Mar to 7 Mar");
  });
});
