import { describe, expect, it } from "vitest";
import { managerReport, type ReportPost } from "./manager-report";

function post(ref: string, overrides: Partial<ReportPost> = {}): ReportPost {
  return {
    ref,
    status: "PENDING_APPROVAL",
    needsAttention: false,
    attentionReason: null,
    ...overrides,
  };
}

const none = { newlyReady: [], pending: [], placeholders: [], onHold: 0 };

describe("managerReport", () => {
  it("says one post is ready and asks for the one thing", () => {
    expect(
      managerReport({ ...none, posts: [post("p1")], newlyReady: ["p1"], pending: ["p1"] }),
    ).toBe("Done: p1 is ready for you.\n\nFrom you:\n1. Approve or change p1.");
  });

  it("says all of them when all of them are", () => {
    const report = managerReport({
      ...none,
      posts: [post("p1"), post("p2")],
      newlyReady: ["p1", "p2"],
      pending: ["p1", "p2"],
    });
    expect(report).toContain("Done: all 2 posts are ready for you.");
    expect(report).toContain("1. Approve or change p1 and p2.");
  });

  it("still lists an older post that waits, and what is still being made", () => {
    const report = managerReport({
      ...none,
      posts: [post("p1"), post("p2"), post("p3", { status: "DRAFTING" })],
      newlyReady: ["p2"],
      pending: ["p1", "p2"],
    });
    expect(report).toBe(
      "Done: p2 is ready for you.\n\nFrom you:\n1. Approve or change p1 and p2.\n\nAlso:\n- Still being made: p3.",
    );
  });

  it("doesn't call stand-in visuals ready", () => {
    const report = managerReport({
      ...none,
      posts: [post("p1")],
      newlyReady: ["p1"],
      pending: ["p1"],
      placeholders: ["p1"],
    });
    expect(report).toContain("p1 is drafted, with stand-in visuals.");
    expect(report).not.toContain("ready");
  });

  it("doesn't ask to approve a post it also says is stuck", () => {
    const report = managerReport({
      ...none,
      posts: [post("p1", { needsAttention: true, attentionReason: "A take failed." })],
      newlyReady: ["p1"],
      pending: ["p1"],
    });
    expect(report).toBe("Nothing new is ready yet.\n\nFrom you:\n1. Look at p1: A take failed.");
  });

  it("doesn't call a revision queued behind a stuck task still being made", () => {
    const report = managerReport({
      ...none,
      posts: [post("p1"), post("p2", { status: "CHANGES_REQUESTED" })],
      newlyReady: ["p1"],
      pending: ["p1"],
    });
    expect(report).not.toContain("Still being made");
  });

  it("never asks for an approval the server would refuse", () => {
    const report = managerReport({
      ...none,
      posts: [post("p1"), post("p2")],
      newlyReady: ["p1", "p2"],
      pending: ["p1", "p2"],
      placeholders: ["p2"],
    });
    expect(report).toContain("1. Approve or change p1.");
    expect(report).toContain("2. Request changes on p2: the visuals are placeholders");
  });

  it("reports a stuck post with the first sentence of the reason, and work on hold", () => {
    const report = managerReport({
      ...none,
      posts: [
        post("p1", {
          status: "DRAFTING",
          needsAttention: true,
          attentionReason: "The copy broke a rule. Long details follow.",
        }),
      ],
      onHold: 2,
    });
    expect(report).toBe(
      "Nothing new is ready yet.\n\nFrom you:\n1. Look at p1: The copy broke a rule.\n\nAlso:\n- 2 steps are on hold until that is sorted.",
    );
  });

  it("never asks for more than three things", () => {
    const stuck = ["p1", "p2", "p3", "p4", "p5"].map((ref) =>
      post(ref, { status: "FAILED", attentionReason: "Broke." }),
    );
    const report = managerReport({
      ...none,
      posts: [post("p0"), ...stuck],
      newlyReady: ["p0"],
      pending: ["p0"],
    })!;
    expect(report.match(/^\d\. /gm)).toHaveLength(3);
    expect(report).toContain("3. Look at p2, p3, p4 and p5: they got stuck.");
  });

  it("has nothing to say when nothing is new and nothing is stuck", () => {
    expect(managerReport({ ...none, posts: [post("p1", { status: "DRAFTING" })] })).toBeNull();
  });
});
