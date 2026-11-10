import type { LearningEvidenceDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  evidenceCount,
  evidenceLink,
  insightsHref,
  measuredFact,
  newBriefHref,
  testEvidenceNote,
} from "./insights-model";

function evidence(overrides: Partial<LearningEvidenceDto> = {}): LearningEvidenceDto {
  return {
    postId: "post1",
    ref: "p1",
    title: "Iced, all spring",
    campaign: { id: "c1", name: "Spring" },
    type: "STATIC",
    liveAt: "2026-11-03T15:30:00.000Z",
    liveUrl: "https://www.instagram.com/p/abc/",
    testOnly: false,
    score: 1.4,
    ...overrides,
  };
}

describe("where it lives", () => {
  it("is a Results tool for one client", () => {
    expect(insightsHref("cl1")).toBe("/results/insights?client=cl1");
    expect(insightsHref(null)).toBe("/results/insights");
  });

  it("opens a new brief with the suggestion as the composer's text", () => {
    const href = newBriefHref("cl1", "Open on the drink, 1 s in & say the price?");
    expect(href).toBe("/brief?client=cl1&text=Open+on+the+drink%2C+1+s+in+%26+say+the+price%3F");
    expect(new URL(href, "https://enmo.test").searchParams.get("text")).toBe(
      "Open on the drink, 1 s in & say the price?",
    );
  });
});

describe("a learning", () => {
  it("puts the measured lift first, beside the claim, and says when they part ways", () => {
    // Ratios read as Results writes them, one decimal, wherever they show.
    expect(measuredFact({ claimedLift: 1.5, computedLift: 1.48 })).toEqual({
      measured: "1.5×",
      claimed: "1.5×",
      gap: null,
    });
    expect(measuredFact({ claimedLift: 2, computedLift: 1.2 }).gap).toBe(
      "The scores show less than the Analyst claimed.",
    );
    expect(measuredFact({ claimedLift: 1.2, computedLift: 2 }).gap).toBe(
      "The scores show more than the Analyst claimed.",
    );
  });

  it("links each evidence post to its campaign, and to the live post only when it was real", () => {
    expect(evidenceLink(evidence(), "Asia/Riyadh")).toEqual({
      key: "post1",
      label: "p1 · Iced, all spring",
      campaign: "Spring",
      href: "/brief/c1",
      liveUrl: "https://www.instagram.com/p/abc/",
      note: "Live 3 Nov",
      test: false,
    });
    const test = evidenceLink(
      evidence({ testOnly: true, liveUrl: "https://dryrun.enmo.marketing/x" }),
      "Asia/Riyadh",
    );
    expect(test).toMatchObject({ liveUrl: null, note: "Test numbers", test: true });
    expect(evidenceLink(evidence({ liveAt: null, liveUrl: null }), "UTC").note).toBe(
      "Never went live",
    );
    // The client's day, not UTC's: 22:30 UTC on 3 Nov is already 4 Nov in Riyadh.
    const late = evidence({ liveAt: "2026-11-03T22:30:00.000Z" });
    expect(evidenceLink(late, "Asia/Riyadh").note).toBe("Live 4 Nov");
    expect(evidenceLink(late, "UTC").note).toBe("Live 3 Nov");
  });

  it("says when the posts behind it have test numbers", () => {
    expect(testEvidenceNote([evidence()])).toBeNull();
    expect(testEvidenceNote([evidence({ testOnly: true })])).toMatch(
      /^Every post behind this learning has test numbers/,
    );
    expect(testEvidenceNote([evidence(), evidence({ postId: "post2", testOnly: true })])).toBe(
      "1 of the 2 posts behind this learning has test numbers: it was never really published.",
    );
    expect(evidenceCount([evidence()])).toBe("1 post");
    expect(evidenceCount([])).toBe("0 posts");
  });
});
