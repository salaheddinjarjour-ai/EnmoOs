import { describe, expect, it } from "vitest";
import {
  LEARNING_MIN_LIFT,
  LIFT_MIN_POSTS_PER_SIDE,
  computeLift,
  learningAppliesToBrief,
  learningAppliesToPost,
  learningMetricValue,
  learningSplit,
  liftBacksClaim,
  matchesLearningCondition,
  type LearningClaim,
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

const fastHooks = {
  metric: "hook_sec",
  direction: "lower",
  threshold: 1.2,
  appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK"], postTypes: ["REEL"] },
  evidencePostIds: [],
} satisfies LearningClaim;

describe("computeLift", () => {
  it("divides the mean score of the rows the claim describes by the other rows in its scope", () => {
    const rows = [
      row("a", 3, { hookSec: 0.8 }),
      row("b", 3.3, { hookSec: 1 }),
      row("c", 1, { hookSec: 1.6 }),
      row("d", 0.9, { hookSec: 2 }),
      row("e", 1.1, { hookSec: 1.2 }),
      // No hook to compare, or outside the scope: in neither side.
      row("still", 0.1, { type: "CAROUSEL", hookSec: null }),
      row("tok", 9, { type: "TIKTOK", platform: "TIKTOK", hookSec: 0.5 }),
    ];
    expect(computeLift(rows, fastHooks)).toBeCloseTo(3.15 / 1, 10);
    // The cited posts don't steer it.
    expect(computeLift(rows, { ...fastHooks, evidencePostIds: ["a"] })).toBeCloseTo(3.15, 10);
    expect(learningSplit(rows, fastHooks)).toMatchObject({ evidencePostIds: ["a", "b"] });
  });

  it("weighs rows (variants) in the means and posts in the size check", () => {
    const rows = [
      row("a", 3, { platform: "INSTAGRAM" }),
      row("a", 2, { platform: "FACEBOOK" }),
      row("b", 4),
      row("c", 1, { hookSec: 2 }),
      row("d", 2, { hookSec: 2 }),
    ];
    expect(computeLift(rows, fastHooks)).toBeCloseTo(3 / 1.5, 10);
    // Two rows of one post are still one post.
    expect(
      computeLift(
        rows.filter((r) => r.postId !== "b"),
        fastHooks,
      ),
    ).toBeNull();
    expect(LIFT_MIN_POSTS_PER_SIDE).toBe(2);
  });

  it("splits a post whose variants fall on both sides by variant", () => {
    const evening = {
      metric: "time_bucket",
      direction: "equals",
      threshold: 6,
      appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK"], postTypes: ["REEL"] },
      evidencePostIds: [],
    } satisfies LearningClaim;
    const rows = [
      row("a", 3, { hourBucket: 6 }),
      row("a", 1, { hourBucket: 3, platform: "FACEBOOK" }),
      row("b", 3, { hourBucket: 6 }),
      row("c", 1, { hourBucket: 3 }),
    ];
    expect(learningSplit(rows, evening)).toMatchObject({ evidencePostIds: ["a", "b"] });
    expect(computeLift(rows, evening)).toBeCloseTo(3 / 1, 10);
  });

  it("compares a post type with the other types on its platforms", () => {
    const reels = {
      metric: "post_type",
      direction: "equals",
      threshold: null,
      appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL"] },
      evidencePostIds: ["a"],
    } satisfies LearningClaim;
    const rows = [
      row("a", 2),
      row("b", 2),
      row("c", 1, { type: "CAROUSEL", hookSec: null }),
      row("d", 1, { type: "STATIC", hookSec: null }),
      row("e", 5, { type: "STATIC", hookSec: null, platform: "FACEBOOK" }),
    ];
    expect(learningSplit(rows, reels)).toMatchObject({ evidencePostIds: ["a", "b"] });
    expect(computeLift(rows, reels)).toBeCloseTo(2, 10);
    // Cited posts of two types name no single category.
    expect(computeLift(rows, { ...reels, evidencePostIds: ["a", "c"] })).toBeNull();
  });

  it("is null when either side is too small or the rest scored nothing", () => {
    const rows = [row("a", 3), row("b", 3), row("c", 1, { hookSec: 2 })];
    expect(computeLift(rows, fastHooks)).toBeNull();
    expect(computeLift(rows, { ...fastHooks, threshold: 2.5 })).toBeNull();
    expect(
      computeLift(
        [row("a", 3), row("b", 3), row("c", 0, { hookSec: 2 }), row("d", 0, { hookSec: 2 })],
        fastHooks,
      ),
    ).toBeNull();
    expect(computeLift(rows, { ...fastHooks, threshold: null })).toBeNull();
  });
});

describe("liftBacksClaim", () => {
  it("keeps a claim only when the scores agree its posts did better, by enough to act on", () => {
    // Measured as claimed, or overstated but still a real lift.
    expect(liftBacksClaim(3, 3.1)).toBe(true);
    expect(liftBacksClaim(9, 3.16)).toBe(true);
    expect(liftBacksClaim(1.3, LEARNING_MIN_LIFT)).toBe(true);
    // "Scored 3× the rest" where they scored 0.6× of it: the claim is contradicted.
    expect(liftBacksClaim(3, 0.6)).toBe(false);
    // No real difference.
    expect(liftBacksClaim(1.5, 1.04)).toBe(false);
    expect(liftBacksClaim(1.5, 1)).toBe(false);
    // A claim that its posts did worse (or no better) isn't a pattern to repeat, whatever the table.
    expect(liftBacksClaim(0.5, 0.5)).toBe(false);
    expect(liftBacksClaim(0.5, 2)).toBe(false);
    expect(liftBacksClaim(1, 2)).toBe(false);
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
