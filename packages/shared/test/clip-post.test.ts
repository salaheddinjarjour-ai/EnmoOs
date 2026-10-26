import { describe, expect, it } from "vitest";
import {
  CLIP_POST_CAMPAIGN_STATUSES,
  CopywriterOutput,
  EditedCopy,
  campaignTakesClipPost,
  clipLengthProblem,
  clipPostCopy,
} from "../src";

const input = {
  caption: "The new menu, in the owner's words.",
  platforms: ["INSTAGRAM", "TIKTOK"] as const,
  hook: "We tested it forty times",
  title: "Why the menu took a year",
  durationSec: 27.4,
};

describe("clipPostCopy", () => {
  it("writes the caption on every platform and one scene as long as the clip", () => {
    const copy = clipPostCopy({ ...input, platforms: [...input.platforms] });
    expect(copy.caption).toBe(input.caption);
    expect(copy.platformCaptions).toEqual([
      { platform: "INSTAGRAM", caption: input.caption },
      { platform: "TIKTOK", caption: input.caption },
    ]);
    expect(copy.script).toMatchObject({
      totalDurationSec: 27.4,
      hookTimestampSec: 0,
      hookText: "We tested it forty times",
    });
    expect(copy.script!.scenes).toHaveLength(1);
    expect(copy.script!.scenes[0]).toMatchObject({ index: 0, startSec: 0, durationSec: 27.4 });
    expect(copy.slides).toBeNull();
    expect(copy.onScreenText).toBeNull();
  });

  it("is a CopywriterOutput a person may edit afterwards", () => {
    const copy = clipPostCopy({ ...input, platforms: [...input.platforms] });
    expect(CopywriterOutput.safeParse(copy).success).toBe(true);
    expect(EditedCopy.safeParse(copy).success).toBe(true);
  });

  it("falls back to the title, then to a plain line, when the clip has no hook", () => {
    expect(clipPostCopy({ ...input, platforms: ["INSTAGRAM"], hook: "  " }).script!.hookText).toBe(
      input.title,
    );
    const bare = clipPostCopy({ ...input, platforms: ["INSTAGRAM"], hook: "", title: "" });
    expect(bare.script!.hookText).toBe("Short clip");
    expect(bare.altText.length).toBeGreaterThan(0);
  });

  it("rounds the length to hundredths and never writes a zero-length scene", () => {
    expect(
      clipPostCopy({ ...input, platforms: ["INSTAGRAM"], durationSec: 12.34567 }).script,
    ).toMatchObject({
      totalDurationSec: 12.35,
    });
    expect(
      clipPostCopy({ ...input, platforms: ["INSTAGRAM"], durationSec: 0 }).script!.totalDurationSec,
    ).toBeGreaterThan(0);
  });
});

describe("clipLengthProblem", () => {
  it("accepts a clip every chosen platform takes", () => {
    expect(clipLengthProblem(["INSTAGRAM", "FACEBOOK", "TIKTOK"], 30)).toBeNull();
  });

  it("names the platform that won't take it, and why", () => {
    expect(clipLengthProblem(["INSTAGRAM"], 2)).toMatch(
      /Instagram takes videos of 3 to 900 seconds/,
    );
    expect(clipLengthProblem(["FACEBOOK"], 2)).toMatch(/Facebook/);
  });

  it("holds the script to the Copywriter's ceiling", () => {
    expect(clipLengthProblem(["INSTAGRAM"], 120)).toMatch(/at most 90 seconds/);
  });
});

describe("campaignTakesClipPost", () => {
  it("takes the campaigns that are producing, not those still being planned, done or archived", () => {
    expect(CLIP_POST_CAMPAIGN_STATUSES).toEqual(["PRODUCING", "ACTIVE"]);
    expect(campaignTakesClipPost("PRODUCING")).toBe(true);
    for (const status of ["BRIEFING", "PLANNING", "COMPLETED", "ARCHIVED"] as const) {
      expect(campaignTakesClipPost(status)).toBe(false);
    }
  });
});
