import { clipPostCopy, scanForBannedWords, type PostContext } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { COPY_BANNED_SCAN_IGNORE, editedCopyIssues } from "../src";

/*
 * The copy of a post made from a clip must pass the very rules every other post's copy passes
 * (the Copywriter contract as a human edit meets it), so the caption's length and banned words are
 * checked by the same functions.
 */

const post = (platforms: PostContext["platforms"]): PostContext => ({
  ref: "p4",
  type: "REEL",
  platforms,
  targetDate: "2027-02-10",
  angle: "",
  hook: "We tested it forty times",
  pillar: null,
  targetHookSec: null,
  minHookSec: null,
  instructions: null,
});

const copyOf = (caption: string, durationSec = 27.4) =>
  clipPostCopy({
    caption,
    platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
    hook: "We tested it forty times",
    title: "Why the menu took a year",
    durationSec,
  });

describe("the copy of a clip post", () => {
  it("passes the Copywriter contract for a reel on every platform", () => {
    const copy = copyOf("The new menu, in the owner's words.");
    expect(editedCopyIssues(copy, post(["INSTAGRAM", "FACEBOOK", "TIKTOK"]))).toEqual([]);
  });

  it("is refused for an empty caption and for one over the limit", () => {
    const issues = (caption: string) =>
      editedCopyIssues(copyOf(caption), post(["INSTAGRAM", "FACEBOOK", "TIKTOK"]));
    expect(issues("   ").map((issue) => issue.path)).toContain("caption");
    expect(issues("x".repeat(2201)).map((issue) => issue.path)).toContain("caption");
  });

  it("is searched for the client's banned words like any other copy", () => {
    const hits = scanForBannedWords(copyOf("Try our cheap new menu"), ["cheap"], {
      ignoreKeys: COPY_BANNED_SCAN_IGNORE,
    });
    expect(hits.map((hit) => hit.path)).toContain("caption");
    expect(hits[0]).toMatchObject({ term: "cheap" });
  });
});
