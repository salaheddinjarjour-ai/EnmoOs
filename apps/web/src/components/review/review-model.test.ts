import type { PostClientReview, PublicReviewAnswer, PublicReviewPlatform } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  canReviewByLink,
  clientReviewLine,
  clientReviewTone,
  groupPlatforms,
  handledNotice,
  hashtagText,
  needsAnswer,
  ownAnswerLine,
  pageSummary,
} from "./review-model";

describe("the team's side of a client's answer", () => {
  it("says what happened to the post after a change request is dealt with", () => {
    expect(handledNotice("REQUEST_CHANGES", "p2")).toBe(
      "Sent on: p2 will be reworked with the client's words",
    );
    expect(handledNotice("SET_ASIDE", "p2")).toBe("Set aside: p2 is left as it is");
  });

  it("offers a review link only for a campaign that is making or has made posts", () => {
    expect(
      (["PRODUCING", "ACTIVE", "COMPLETED"] as const).map((status) => canReviewByLink(status)),
    ).toEqual([true, true, true]);
    expect(
      (["BRIEFING", "PLANNING", "ARCHIVED"] as const).map((status) => canReviewByLink(status)),
    ).toEqual([false, false, false]);
  });
});

const answer = (overrides: Partial<PublicReviewAnswer> = {}): PublicReviewAnswer => ({
  decision: "APPROVED",
  comment: null,
  reviewerName: "Ahmad",
  answeredAt: "2026-10-10T09:00:00.000Z",
  outOfDate: false,
  ...overrides,
});

describe("the client's page", () => {
  it("asks again about a post that changed since the client answered", () => {
    expect(needsAnswer({ answer: null })).toBe(true);
    expect(needsAnswer({ answer: answer() })).toBe(false);
    expect(needsAnswer({ answer: answer({ outOfDate: true }) })).toBe(true);
  });

  it("says how many posts wait", () => {
    expect(pageSummary([])).toMatch(/nothing is ready/i);
    expect(pageSummary([{ answer: answer() }])).toBe("Thank you. You have answered every post.");
    // A client who opens the link for the first time is told what to do, not only how many.
    expect(pageSummary([{ answer: null }])).toBe(
      "1 post is waiting for your answer. Read it, then approve it or ask for changes.",
    );
    expect(pageSummary([{ answer: null }, { answer: answer({ outOfDate: true }) }])).toBe(
      "2 posts are waiting for your answer. Read each one, then approve it or ask for changes.",
    );
  });

  it("puts the client's answer in their own voice", () => {
    expect(ownAnswerLine(answer())).toBe("You approved this.");
    expect(ownAnswerLine(answer({ decision: "CHANGES_REQUESTED" }))).toBe("You asked for changes.");
    expect(ownAnswerLine(answer({ outOfDate: true }))).toMatch(/earlier version/);
    expect(ownAnswerLine(answer({ decision: "CHANGES_REQUESTED", outOfDate: true }))).toMatch(
      /asked for changes to an earlier version/,
    );
  });

  it("shows platforms that carry the same words and pictures once", () => {
    const visuals = [
      { id: "a1", kind: "IMAGE", url: "https://f/a1.jpg", posterUrl: null, width: 1, height: 1 },
    ] as const;
    const platforms: PublicReviewPlatform[] = [
      { platform: "INSTAGRAM", caption: "Same", hashtags: ["#a"], visuals: [...visuals] },
      { platform: "FACEBOOK", caption: "Same", hashtags: ["#a"], visuals: [...visuals] },
      { platform: "TIKTOK", caption: "Shorter", hashtags: ["#a"], visuals: [...visuals] },
    ];
    expect(groupPlatforms(platforms).map((group) => group.platforms)).toEqual([
      ["INSTAGRAM", "FACEBOOK"],
      ["TIKTOK"],
    ]);
    expect(groupPlatforms([])).toEqual([]);
  });

  it("writes a hashtag with its hash exactly once", () => {
    expect(hashtagText("coffee")).toBe("#coffee");
    expect(hashtagText("#coffee")).toBe("#coffee");
  });
});

describe("the team's line", () => {
  const review = (overrides: Partial<PostClientReview> = {}): PostClientReview => ({
    required: false,
    waiting: false,
    answer: {
      id: "r1",
      decision: "APPROVED",
      comment: null,
      reviewerName: "Ahmad",
      answeredAt: "2026-10-10T09:00:00.000Z",
      outOfDate: false,
      handledAt: null,
    },
    ...overrides,
  });

  it("says nothing for a post the client has no part in", () => {
    expect(clientReviewLine(undefined)).toBeNull();
    expect(clientReviewLine(review({ answer: null }))).toBeNull();
  });

  it("says what the client is holding up", () => {
    expect(clientReviewLine(review({ required: true, waiting: true, answer: null }))).toBe(
      "Needs the client's approval before it is scheduled",
    );
  });

  it("reports an approval, and a request for changes in the client's own words", () => {
    expect(clientReviewLine(review())).toBe("Ahmad approved it");
    const asked = review();
    asked.answer = {
      ...asked.answer!,
      decision: "CHANGES_REQUESTED",
      comment: "  Make the\nlogo bigger.  ",
    };
    expect(clientReviewLine(asked)).toBe("Ahmad asked for changes: “Make the logo bigger.”");
    asked.answer = { ...asked.answer, outOfDate: true };
    expect(clientReviewLine(asked)).toContain("(an earlier version)");
  });

  it("clips a long comment", () => {
    const long = review();
    long.answer = { ...long.answer!, decision: "CHANGES_REQUESTED", comment: "word ".repeat(100) };
    const line = clientReviewLine(long)!;
    expect(line.endsWith("…”")).toBe(true);
    expect(line.length).toBeLessThan(200);
  });

  it("says when scheduling waits for the client", () => {
    const waiting = review({ required: true, waiting: true });
    waiting.answer = { ...waiting.answer!, outOfDate: true };
    expect(clientReviewLine(waiting)).toBe(
      "Ahmad approved it (an earlier version). Scheduling waits for the client",
    );
  });

  it("tones the line by whether it clears the way", () => {
    expect(clientReviewTone(undefined)).toBe("muted");
    expect(clientReviewTone(review())).toBe("positive");
    expect(clientReviewTone(review({ required: true, waiting: true }))).toBe("warning");
    const asked = review();
    asked.answer = { ...asked.answer!, decision: "CHANGES_REQUESTED" };
    expect(clientReviewTone(asked)).toBe("warning");
    asked.answer = { ...asked.answer, outOfDate: true };
    expect(clientReviewTone(asked)).toBe("muted");
  });
});
