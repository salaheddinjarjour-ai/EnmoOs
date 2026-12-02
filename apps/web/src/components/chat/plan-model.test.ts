import type { PlannedPost } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  commaList,
  countPlannedAsVideo,
  deliverables,
  expectedOutput,
  isVideoPost,
  outputMix,
  postingTimeline,
} from "./plan-model";

function post(overrides: Partial<PlannedPost>): PlannedPost {
  return {
    ref: "p1",
    type: "REEL",
    platforms: ["INSTAGRAM"],
    targetDate: "2027-03-02",
    angle: "Angle",
    pillarHint: null,
    ...overrides,
  };
}

const posts = [
  post({ ref: "p1", type: "REEL", platforms: ["INSTAGRAM", "FACEBOOK"], targetDate: "2027-03-01" }),
  post({ ref: "p2", type: "REEL", platforms: ["INSTAGRAM"], targetDate: "2027-03-03" }),
  post({
    ref: "p3",
    type: "CAROUSEL",
    platforms: ["INSTAGRAM", "FACEBOOK"],
    targetDate: "2027-03-07",
  }),
  post({ ref: "p4", type: "TIKTOK", platforms: ["TIKTOK"], targetDate: "2027-03-08" }),
  post({ ref: "p5", type: "STORY", platforms: ["INSTAGRAM"], targetDate: "2027-03-15" }),
];

describe("deliverables", () => {
  it("counts each platform's posts by type, a shared post on every platform it runs on", () => {
    expect(deliverables(posts)).toEqual([
      {
        platform: "INSTAGRAM",
        label: "Instagram",
        items: "2 reels, 1 carousel and 1 story",
        count: 4,
      },
      { platform: "FACEBOOK", label: "Facebook", items: "1 reel and 1 carousel", count: 2 },
      { platform: "TIKTOK", label: "TikTok", items: "1 TikTok video", count: 1 },
    ]);
  });

  it("is empty without posts", () => {
    expect(deliverables([])).toEqual([]);
  });
});

describe("expectedOutput", () => {
  it("splits the posts into videos, image posts and stories", () => {
    expect(expectedOutput(posts)).toBe(
      "5 posts: 3 videos, 1 image post and 1 story, with captions written for each platform and every visual cut to the formats it runs in.",
    );
    expect(expectedOutput([post({ type: "STATIC" })])).toMatch(/^1 post: 1 image post,/);
  });
});

describe("outputMix", () => {
  it("counts the posts by kind, video first", () => {
    expect(outputMix(posts)).toBe("3 videos, 1 image post and 1 story");
    expect(outputMix([post({ type: "TIKTOK" })])).toBe("1 video");
    expect(outputMix([post({ type: "STATIC" }), post({ type: "CAROUSEL" })])).toBe("2 image posts");
    expect(outputMix([])).toBe("");
    // It is the middle of the sentence the plan card has always shown.
    expect(expectedOutput(posts)).toContain(`5 posts: ${outputMix(posts)}, with captions`);
  });

  it("can word a post planned as video without promising a video", () => {
    expect(outputMix(posts, countPlannedAsVideo)).toBe(
      "3 posts planned as video, 1 image post and 1 story",
    );
    expect(outputMix([post({ type: "REEL" })], countPlannedAsVideo)).toBe(
      "1 post planned as video",
    );
  });

  it("knows which post types are video", () => {
    expect(
      (["REEL", "TIKTOK", "CAROUSEL", "STATIC", "STORY"] as const).filter(isVideoPost),
    ).toEqual(["REEL", "TIKTOK"]);
  });
});

describe("commaList", () => {
  it("puts labels side by side", () => {
    expect(commaList([])).toBe("");
    expect(commaList(["Instagram"])).toBe("Instagram");
    expect(commaList(["Instagram", "Facebook", "TikTok"])).toBe("Instagram, Facebook, TikTok");
  });
});

describe("postingTimeline", () => {
  it("gives the window and the posts per week, weeks starting on Monday", () => {
    expect(postingTimeline(posts)).toEqual({
      range: "1 Mar – 15 Mar 2027",
      weeks: [
        { monday: "2027-03-01", label: "Week of 1 Mar", count: 3 },
        { monday: "2027-03-08", label: "Week of 8 Mar", count: 1 },
        { monday: "2027-03-15", label: "Week of 15 Mar", count: 1 },
      ],
    });
  });

  it("puts a Sunday in the week that started the Monday before", () => {
    expect(postingTimeline([post({ targetDate: "2027-03-07" })]).weeks[0]?.monday).toBe(
      "2027-03-01",
    );
    expect(postingTimeline([])).toEqual({ range: null, weeks: [] });
  });
});
