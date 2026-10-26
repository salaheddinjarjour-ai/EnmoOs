import { describe, expect, it } from "vitest";
import {
  ClientReviewListQuery,
  HandleClientReviewRequest,
  PostDto,
  REVIEWER_NAME_MAX,
  SubmitClientReviewRequest,
} from "../src";

/* What a client sends through a review link, and what the team sends back about it (unit A). */

/** The version of the post the page showed (reviewVersion): a sha256 hex. */
const VERSION = "a".repeat(64);

describe("SubmitClientReviewRequest", () => {
  it("takes an approval with or without a comment, and trims the name but not the words", () => {
    expect(
      SubmitClientReviewRequest.parse({
        decision: "APPROVED",
        reviewerName: "  Ahmad ",
        version: VERSION,
      }),
    ).toEqual({ decision: "APPROVED", reviewerName: "Ahmad", version: VERSION });
    const words = "  Lovely.\n\nCould the logo be bigger?  ";
    expect(
      SubmitClientReviewRequest.parse({
        decision: "APPROVED",
        comment: words,
        reviewerName: "Ahmad",
        version: VERSION,
      }).comment,
    ).toBe(words);
  });

  it("needs the version of the post the client saw, so an answer never lands on one they did not", () => {
    for (const version of [undefined, "", "x".repeat(65)]) {
      expect(
        SubmitClientReviewRequest.safeParse({
          decision: "APPROVED",
          reviewerName: "Ahmad",
          ...(version === undefined ? {} : { version }),
        }).success,
      ).toBe(false);
    }
  });

  it("asks what to change when changes are wanted", () => {
    const missing = SubmitClientReviewRequest.safeParse({
      decision: "CHANGES_REQUESTED",
      reviewerName: "Ahmad",
    });
    expect(missing.success).toBe(false);
    expect(
      SubmitClientReviewRequest.safeParse({
        decision: "CHANGES_REQUESTED",
        comment: "   ",
        reviewerName: "Ahmad",
      }).success,
    ).toBe(false);
    expect(
      SubmitClientReviewRequest.safeParse({
        decision: "CHANGES_REQUESTED",
        comment: "Use our green.",
        reviewerName: "Ahmad",
        version: VERSION,
      }).success,
    ).toBe(true);
  });

  it("needs a name of a sensible length and a known decision", () => {
    for (const body of [
      { decision: "APPROVED" },
      { decision: "APPROVED", reviewerName: "   " },
      { decision: "APPROVED", reviewerName: "x".repeat(REVIEWER_NAME_MAX + 1) },
      { decision: "MAYBE", reviewerName: "Ahmad" },
    ]) {
      expect(SubmitClientReviewRequest.safeParse(body).success).toBe(false);
    }
  });
});

describe("the team's side", () => {
  it("lists unhandled requests only when asked", () => {
    expect(ClientReviewListQuery.parse({}).unhandled).toBe(false);
    expect(ClientReviewListQuery.parse({ unhandled: "true" }).unhandled).toBe(true);
    expect(ClientReviewListQuery.safeParse({ unhandled: "perhaps" }).success).toBe(false);
  });

  it("passes a change request on to both copy and visuals unless told otherwise", () => {
    expect(HandleClientReviewRequest.parse({ action: "REQUEST_CHANGES" }).target).toBe("BOTH");
    expect(HandleClientReviewRequest.parse({ action: "SET_ASIDE", target: "COPY" }).target).toBe(
      "COPY",
    );
    expect(HandleClientReviewRequest.safeParse({ action: "DELETE" }).success).toBe(false);
  });

  it("keeps the client's summary optional on a post", () => {
    expect(PostDto.shape.clientReview.safeParse(undefined).success).toBe(true);
    expect(
      PostDto.shape.clientReview.safeParse({ required: true, waiting: true, answer: null }).success,
    ).toBe(true);
  });
});
