import { describe, expect, it } from "vitest";
import {
  LIFT_MIN_POSTS_PER_SIDE,
  computeLift,
  learningAppliesToBrief,
  learningAppliesToPost,
  learningMetricValue,
  matchesLearningCondition,
  type LearningFeatureRow,
} from "../src";

function row(postId: string, score: number, overrides: Partial<LearningFeatureRow> = {}) {
  return {
    postId,
    type: "REEL",
    platform: "INSTAGRAM",
    hourBucket: 4,
    hookSec: 1,
    hookType: "question",
    pillar: "Product hero",
    sceneCount: 4,
    captionLength: 180,
    hashtagCount: 4,
    score,
    ...overrides,
  } satisfies LearningFeatureRow;
}

describe("computeLift", () => {
  it("divides the evidence rows' mean score by every other row's", () => {
    const rows = [row("a", 3), row("b", 3.3), row("c", 1), row("d", 0.9), row("e", 1.1)];
    expect(computeLift(rows, { evidencePostIds: ["a", "b"] })).toBeCloseTo(3.15 / 1, 10);
  });

  it("weighs rows (variants) in the means and posts in the size check", () => {
    const rows = [
      row("a", 3, { platform: "INSTAGRAM" }),
      row("a", 2, { platform: "FACEBOOK" }),
      row("b", 4),
      row("c", 1),
      row("d", 2),
    ];
    expect(computeLift(rows, { evidencePostIds: ["a", "b"] })).toBeCloseTo(3 / 1.5, 10);
    // Two rows of one post are still one post.
    expect(computeLift(rows, { evidencePostIds: ["a"] })).toBeNull();
    expect(LIFT_MIN_POSTS_PER_SIDE).toBe(2);
  });

  it("is null when either side is too small or the rest scored nothing", () => {
    const rows = [row("a", 3), row("b", 3), row("c", 1)];
    expect(computeLift(rows, { evidencePostIds: ["a", "b"] })).toBeNull();
    expect(computeLift(rows, { evidencePostIds: ["a", "b", "c"] })).toBeNull();
    expect(
      computeLift([row("a", 3), row("b", 3), row("c", 0), row("d", 0)], {
        evidencePostIds: ["a", "b"],
      }),
    ).toBeNull();
    // Evidence ids that aren't in the table don't count toward the evidence side.
    expect(computeLift(rows, { evidencePostIds: ["a", "zzz"] })).toBeNull();
  });
});

describe("learning conditions", () => {
  it("reads lower as below, higher as at or above, equals as exactly", () => {
    const at = (hookSec: number | null) => row("p", 1, { hookSec });
    const lower = { metric: "hook_sec", direction: "lower", threshold: 1.2 } as const;
    const higher = { ...lower, direction: "higher" } as const;
    expect([1.19, 1.2, null].map((sec) => matchesLearningCondition(at(sec), lower))).toEqual([
      true,
      false,
      null,
    ]);
    expect([1.19, 1.2].map((sec) => matchesLearningCondition(at(sec), higher))).toEqual([
      false,
      true,
    ]);
    expect(
      matchesLearningCondition(row("p", 1, { hourBucket: 6 }), {
        metric: "time_bucket",
        direction: "equals",
        threshold: 6,
      }),
    ).toBe(true);
  });

  it("can't judge categorical metrics by threshold", () => {
    const pillar = { metric: "pillar", direction: "equals", threshold: null } as const;
    expect(matchesLearningCondition(row("p", 1), pillar)).toBeNull();
    expect(learningMetricValue(row("p", 1), "pillar")).toBe("Product hero");
    expect(learningMetricValue(row("p", 1), "post_type")).toBe("REEL");
  });

  it("scopes a learning to post types and platforms", () => {
    const appliesTo = {
      platforms: ["INSTAGRAM", "TIKTOK"],
      postTypes: ["REEL", "TIKTOK"],
    } as const;
    const scope = (type: "REEL" | "CAROUSEL", platforms: ("INSTAGRAM" | "FACEBOOK")[]) => ({
      type,
      platforms,
    });
    expect(learningAppliesToPost(appliesTo, scope("REEL", ["FACEBOOK", "INSTAGRAM"]))).toBe(true);
    expect(learningAppliesToPost(appliesTo, scope("REEL", ["FACEBOOK"]))).toBe(false);
    expect(learningAppliesToPost(appliesTo, scope("CAROUSEL", ["INSTAGRAM"]))).toBe(false);
    expect(
      learningAppliesToBrief(appliesTo, { platforms: ["FACEBOOK"], postTypes: ["REEL"] }),
    ).toBe(false);
    expect(
      learningAppliesToBrief(appliesTo, {
        platforms: ["INSTAGRAM", "FACEBOOK"],
        postTypes: ["CAROUSEL", "REEL"],
      }),
    ).toBe(true);
  });
});
