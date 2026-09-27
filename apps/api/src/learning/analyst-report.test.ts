import type { AnalystInput, AnalystLearning, AnalystPost, Platform } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { analysisWeekOf, mondayOf } from "./analyst";
import { analystNote, measureLearnings, reportStats } from "./analyst-report";

function row(
  postId: string,
  platform: Platform,
  score: number,
  hookSec: number | null,
): AnalystPost {
  return {
    postId,
    ref: postId,
    type: hookSec === null ? "STATIC" : "REEL",
    platform,
    publishedAt: "2027-03-02T16:00:00.000Z",
    hourBucket: 6,
    dayOfWeek: 2,
    hookSec,
    hookType: null,
    pillar: null,
    sceneCount: hookSec === null ? null : 4,
    captionLength: 120,
    hashtagCount: 3,
    score,
    engagementRate: score * 0.04,
  };
}

const POSTS: AnalystPost[] = [
  row("fast1", "INSTAGRAM", 3, 0.8),
  row("fast1", "FACEBOOK", 3.3, 0.8),
  row("fast2", "INSTAGRAM", 2.7, 1),
  row("slow1", "INSTAGRAM", 1, 1.6),
  row("slow2", "INSTAGRAM", 0.9, 2),
  row("still", "FACEBOOK", 1.1, null),
];

function learning(evidencePostIds: string[], claimedLift = 3, threshold = 1.2): AnalystLearning {
  return {
    takeaway: "Hooks landing under 1.2s scored 3.0× the rest.",
    metric: "hook_sec",
    direction: "lower",
    threshold,
    claimedLift,
    evidencePostIds,
    appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK"], postTypes: ["REEL"] },
    recommendation: "Land every video's hook before 1.2s.",
    confidence: "HIGH",
  };
}

describe("measureLearnings", () => {
  it("recomputes each lift from the table and drops those it can't compute", () => {
    const measured = measureLearnings(POSTS, [
      learning(["fast1", "fast2"], 9),
      // Every video's hook is under 2.5s: nothing is left to compare against.
      learning(["fast1", "fast2", "slow1", "slow2"], 3, 2.5),
    ]);
    expect(measured).toHaveLength(1);
    // (3 + 3.3 + 2.7) / 3 against the other videos, (1 + 0.9) / 2; the still has no hook.
    expect(measured[0]!.computedLift).toBeCloseTo(3 / 0.95, 10);
    expect(measured[0]!.claimedLift).toBe(9);
  });

  it("measures every post the claim describes, whichever of them the Analyst cited", () => {
    const [cherryPicked] = measureLearnings(POSTS, [learning(["fast1"])]);
    const [full] = measureLearnings(POSTS, [learning(["fast1", "fast2"])]);
    expect(cherryPicked!.computedLift).toBeCloseTo(full!.computedLift, 12);
    expect(cherryPicked!.evidencePostIds).toEqual(["fast1", "fast2"]);
  });
});

describe("reportStats and the Analyst's note", () => {
  const input: AnalystInput = {
    client: { id: "client_1", name: "Qahwa Co", timezone: "Asia/Riyadh" },
    weekOf: "2027-03-01",
    baselines: [{ platform: "INSTAGRAM", engagementRate: 0.04, source: "platform_history" }],
    posts: POSTS,
    priorLearnings: [],
  };

  it("sums up the week in code", () => {
    const stats = reportStats(input, 3, 2, "analyst.weekly.v2");
    expect(stats).toMatchObject({
      scoredPosts: 5,
      scoredVariants: 6,
      baselines: input.baselines,
      learningsReported: 3,
      learningsDropped: 1,
      promptVersion: "analyst.weekly.v2",
    });
    expect(stats.meanScore).toBeCloseTo(2, 10);
    expect(stats.meanEngagementRate).toBeCloseTo(0.08, 10);
    expect(stats.platforms.map(({ platform, variants }) => [platform, variants])).toEqual([
      ["INSTAGRAM", 4],
      ["FACEBOOK", 2],
    ]);
    expect(stats.platforms[0]!.meanScore).toBeCloseTo(1.9, 10);
    expect(stats.platforms[1]!.meanScore).toBeCloseTo(2.2, 10);
  });

  it("tells the thread what was scored and learned", () => {
    const stats = reportStats(input, 1, 1, "v");
    const [measured] = measureLearnings(POSTS, [learning(["fast1", "fast2"])]);
    expect(analystNote("2027-03-01", stats, [measured!])).toBe(
      [
        "Weekly analysis, week of 2027-03-01: 5 posts scored (6 platform variants). Mean score 2.00 against the account baseline of 1.00.",
        "Learned:",
        "- Hooks landing under 1.2s scored 3.0× the rest (Hook timing; measured 3.2× over 2 posts, high confidence)",
        "The Strategist applies it in the client's next campaign.",
      ].join("\n"),
    );
    expect(analystNote("2027-03-01", stats, [])).toContain(
      "No pattern was strong enough to act on yet",
    );
  });
});

describe("which week", () => {
  it("names the Monday of a date", () => {
    expect(mondayOf("2027-03-01")).toBe("2027-03-01");
    expect(mondayOf("2027-03-04")).toBe("2027-03-01");
    expect(mondayOf("2027-03-07")).toBe("2027-03-01");
    expect(mondayOf("2027-03-08")).toBe("2027-03-08");
  });

  it("reads the full client-local week before the one now falls in", () => {
    const now = new Date("2027-03-08T06:00:00.000Z");
    expect(analysisWeekOf(now, "Asia/Riyadh")).toBe("2027-03-01");
    // Still Sunday night in Honolulu: the week before last.
    expect(analysisWeekOf(now, "Pacific/Honolulu")).toBe("2027-02-22");
  });
});
