import { describe, expect, it } from "vitest";
import {
  ANALYST_LIMITS,
  AnalystInput,
  AnalystOutput,
  computeLift,
  validateAnalyst,
  type AnalystLearning,
  type AnalystPost,
} from "../src";

function row(postId: string, overrides: Partial<AnalystPost> = {}): AnalystPost {
  return {
    postId,
    ref: postId,
    type: "REEL",
    platform: "INSTAGRAM",
    publishedAt: "2027-03-02T09:00:00.000Z",
    hourBucket: 4,
    dayOfWeek: 2,
    hookSec: 1.6,
    hookType: "question",
    pillar: "Product hero",
    sceneCount: 4,
    captionLength: 200,
    hashtagCount: 4,
    score: 1,
    engagementRate: 0.04,
    ...overrides,
  };
}

function input(): AnalystInput {
  return AnalystInput.parse({
    client: { id: "c1", name: "Qahwa Co", timezone: "Asia/Riyadh", bannedWords: ["cheap"] },
    weekOf: "2027-03-01",
    baselines: [{ platform: "INSTAGRAM", engagementRate: 0.04, source: "platform_history" }],
    posts: [
      row("fast1", { hookSec: 0.8, score: 3 }),
      row("fast1", { hookSec: 0.8, score: 3.2, platform: "FACEBOOK", hourBucket: 3 }),
      row("fast2", { hookSec: 1, score: 2.9, type: "TIKTOK", platform: "TIKTOK" }),
      row("slow1", { hookSec: 1.6 }),
      row("slow2", { hookSec: 2, score: 1.1, pillar: "Rituals" }),
      row("still", {
        type: "CAROUSEL",
        hookSec: null,
        hookType: null,
        sceneCount: null,
        score: 0.9,
        pillar: "Rituals",
      }),
    ],
    priorLearnings: [],
  });
}

function hookLearning(overrides: Partial<AnalystLearning> = {}): AnalystLearning {
  return {
    takeaway: "Hooks landing under 1.2s scored 3× the rest.",
    metric: "hook_sec",
    direction: "lower",
    threshold: 1.2,
    claimedLift: 3,
    evidencePostIds: ["fast1", "fast2"],
    appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
    recommendation: "Land every video's hook before 1.2s.",
    confidence: "HIGH",
    ...overrides,
  };
}

function output(learnings: AnalystLearning[]): AnalystOutput {
  return AnalystOutput.parse({ summary: "A week.", learnings, strategistBrief: "Go fast." });
}

const paths = (issues: readonly { path: string }[]) => issues.map((issue) => issue.path);

describe("AnalystOutput", () => {
  it("allows 0–5 learnings with at least 2 evidence posts each", () => {
    expect(ANALYST_LIMITS).toMatchObject({ learningsMax: 5, evidenceMin: 2, minScoredPosts: 4 });
    expect(
      AnalystOutput.safeParse({ summary: "s", learnings: [], strategistBrief: "" }).success,
    ).toBe(true);
    const six = Array.from({ length: 6 }, () => hookLearning());
    expect(
      AnalystOutput.safeParse({ summary: "s", learnings: six, strategistBrief: "" }).success,
    ).toBe(false);
    expect(
      AnalystOutput.safeParse({
        summary: "s",
        learnings: [hookLearning({ evidencePostIds: ["fast1"] })],
        strategistBrief: "",
      }).success,
    ).toBe(false);
  });
});

describe("validateAnalyst", () => {
  it("accepts evidence from the table that fits the claim", () => {
    const report = output([
      hookLearning(),
      {
        ...hookLearning(),
        takeaway: "Rituals trailed.",
        metric: "pillar",
        direction: "equals",
        threshold: null,
        evidencePostIds: ["slow2", "still"],
        appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL", "CAROUSEL"] },
      },
    ]);
    expect(validateAnalyst(input(), report)).toEqual([]);
    // The fast-hook videos against the slow-hook ones; the carousel has no hook to compare.
    expect(computeLift(input().posts, report.learnings[0]!)).toBeCloseTo(3.0333 / 1.05, 3);
  });

  it("rejects evidence ids that aren't in the table, or twice", () => {
    const issues = validateAnalyst(
      input(),
      output([hookLearning({ evidencePostIds: ["fast1", "ghost", "fast1"] })]),
    );
    expect(paths(issues)).toEqual([
      "learnings[0].evidencePostIds[1]",
      "learnings[0].evidencePostIds[2]",
      "learnings[0].evidencePostIds",
    ]);
    expect(issues[0]!.message).toBe(
      'There is no post "ghost" in the table; cite postId values from the input.',
    );
    expect(
      validateAnalyst(input(), output([hookLearning({ evidencePostIds: ["fast1", "fast1"] })])),
    ).toEqual([
      { path: "learnings[0].evidencePostIds[1]", message: "Post fast1 is listed twice." },
      {
        path: "learnings[0].evidencePostIds",
        message: "A learning needs at least 2 distinct posts as evidence.",
      },
      {
        path: "learnings[0].evidencePostIds",
        message:
          "The lift is measured over every post the finding describes within appliesTo; these fit it too and must be cited: fast2.",
      },
    ]);
  });

  it("rejects evidence that doesn't fit the stated direction and threshold", () => {
    const issues = validateAnalyst(
      input(),
      output([hookLearning({ evidencePostIds: ["fast1", "slow1", "still"] })]),
    );
    expect(issues).toEqual([
      {
        path: "learnings[0].evidencePostIds",
        message:
          "Evidence must have hook_sec below 1.2; these don't: slow1 (hook_sec 1.6), still (no hook_sec).",
      },
      {
        path: "learnings[0].evidencePostIds",
        message:
          "The lift is measured over every post the finding describes within appliesTo; these fit it too and must be cited: fast2.",
      },
      {
        path: "learnings[0].appliesTo.postTypes",
        message: "The evidence includes CAROUSEL posts; include their types.",
      },
    ]);
    expect(paths(validateAnalyst(input(), output([hookLearning({ threshold: null })])))).toEqual([
      "learnings[0].threshold",
    ]);
  });

  it("holds categorical learnings to one shared category, equals, no threshold", () => {
    const pillar = hookLearning({
      metric: "pillar",
      direction: "equals",
      threshold: null,
      evidencePostIds: ["slow1", "slow2"],
    });
    expect(validateAnalyst(input(), output([pillar]))[0]).toEqual({
      path: "learnings[0].evidencePostIds",
      message: "The evidence posts must share one pillar; these have Product hero, Rituals.",
    });
    expect(
      paths(validateAnalyst(input(), output([{ ...pillar, direction: "higher", threshold: 1 }]))),
    ).toEqual(["learnings[0].direction"]);
  });

  it("requires every post the claim describes within appliesTo, so a lift can't be cherry-picked", () => {
    // Five fast-hook videos scoring [3, 3, 1, 1, 1] and three slow ones at 1.
    const scores = [3, 3, 1, 1, 1];
    const table = AnalystInput.parse({
      ...input(),
      posts: [
        ...scores.map((score, i) => row(`fast${i}`, { hookSec: 0.9, score })),
        ...[0, 1, 2].map((i) => row(`slow${i}`, { hookSec: 1.8, score: 1 })),
        row("still", { type: "CAROUSEL", hookSec: null, sceneCount: null, score: 0.2 }),
      ],
    });
    const best = hookLearning({
      evidencePostIds: ["fast0", "fast1"],
      appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL"] },
    });
    expect(validateAnalyst(table, output([best]))).toEqual([
      {
        path: "learnings[0].evidencePostIds",
        message:
          "The lift is measured over every post the finding describes within appliesTo; these fit it too and must be cited: fast2, fast3, fast4.",
      },
    ]);
    // Whatever it cites, the lift is the honest split: 1.8 against the slow hooks (not the still).
    expect(computeLift(table.posts, best)).toBeCloseTo(1.8, 12);
    const honest = { ...best, evidencePostIds: ["fast0", "fast1", "fast2", "fast3", "fast4"] };
    expect(validateAnalyst(table, output([honest]))).toEqual([]);
    expect(computeLift(table.posts, honest)).toBeCloseTo(1.8, 12);
  });

  it("holds categorical evidence to every post of the category within appliesTo", () => {
    const pillar = hookLearning({
      metric: "pillar",
      direction: "equals",
      threshold: null,
      evidencePostIds: ["fast1", "fast2"],
    });
    // slow1 is a "Product hero" REEL on Instagram too.
    expect(validateAnalyst(input(), output([pillar]))).toEqual([
      {
        path: "learnings[0].evidencePostIds",
        message:
          "The lift is measured over every post the finding describes within appliesTo; these fit it too and must be cited: slow1.",
      },
    ]);
  });

  it("flags evidence that fits only on platforms appliesTo leaves out", () => {
    const narrow = hookLearning({
      appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK"], postTypes: ["REEL", "TIKTOK"] },
    });
    expect(validateAnalyst(input(), output([narrow]))).toEqual([
      {
        path: "learnings[0].appliesTo.platforms",
        message:
          "fast2 fit the finding only on platforms appliesTo doesn't list; add those platforms or leave the posts out.",
      },
    ]);
  });

  it("checks time buckets and appliesTo lists", () => {
    const bucket = hookLearning({
      metric: "time_bucket",
      direction: "equals",
      threshold: 9,
      evidencePostIds: ["slow1", "slow2"],
      appliesTo: {
        platforms: ["INSTAGRAM", "INSTAGRAM"],
        postTypes: ["REEL", "REEL"],
      },
    });
    expect(paths(validateAnalyst(input(), output([bucket])))).toEqual([
      "learnings[0].threshold",
      "learnings[0].appliesTo.platforms",
      "learnings[0].appliesTo.postTypes",
    ]);
  });

  it("keeps the client's banned words out of everything it writes", () => {
    const report = {
      summary: "Cheap thrills won the week.",
      learnings: [
        hookLearning({
          takeaway: "Hooks under 1.2s scored 3× the rest, #cheap or not.",
          recommendation: "Never look CHEAP: land hooks before 1.2s.",
        }),
      ],
      strategistBrief: "Keep it fast; skip anything cheap.",
    };
    const issues = validateAnalyst(input(), output(report.learnings));
    expect(issues).toEqual([
      expect.objectContaining({ path: "learnings[0].takeaway" }),
      expect.objectContaining({ path: "learnings[0].recommendation" }),
    ]);
    expect(issues[0]!.message).toBe('Uses the banned word "cheap". Rewrite without it.');
    expect(paths(validateAnalyst(input(), AnalystOutput.parse(report)))).toEqual([
      "summary",
      "learnings[0].takeaway",
      "learnings[0].recommendation",
      "strategistBrief",
    ]);
  });
});
