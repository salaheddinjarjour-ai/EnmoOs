import { describe, expect, it } from "vitest";
import {
  BrandContext,
  STRATEGIST_LIMITS,
  StrategistInput,
  StrategistOutput,
  platformNotesFor,
  strategyAngleFor,
  strategyHookFloor,
  validateStrategist,
  type StrategistAngle,
  type StrategistLearning,
} from "../src";

const brand = BrandContext.parse({
  clientId: "c1",
  name: "Qahwa Co",
  timezone: "Asia/Riyadh",
  brandVoice: "Warm.",
  bannedWords: ["cheap"],
  visualStyle: {},
  platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
});

const hookLearning: StrategistLearning = {
  id: "learn_hook",
  takeaway: "Hooks landing under 1.2s scored 3.0× the rest.",
  recommendation: "Land every video's hook before 1.2s.",
  metric: "hook_sec",
  direction: "lower",
  threshold: 1.2,
  category: null,
  computedLift: 3.02,
  confidence: "HIGH",
  appliesTo: { platforms: ["INSTAGRAM", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
};
const pillarLearning: StrategistLearning = {
  ...hookLearning,
  id: "learn_pillar",
  metric: "pillar",
  direction: "equals",
  threshold: null,
  category: "Rituals",
  appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["CAROUSEL"] },
};
const oldLearning: StrategistLearning = { ...hookLearning, id: "learn_old" };

function input(): StrategistInput {
  return StrategistInput.parse({
    brief: {
      clientId: "c1",
      title: "Ramadan — Iced Line",
      objective: "Trial of the iced line.",
      productFocus: "iced line",
      audience: null,
      keyMessages: [],
      platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
      postCount: 3,
      postMix: [
        { type: "REEL", count: 1 },
        { type: "CAROUSEL", count: 1 },
        { type: "TIKTOK", count: 1 },
      ],
      window: { start: "2027-03-01", end: "2027-03-07" },
      cadenceNotes: null,
      constraints: [],
      assumptions: [],
    },
    brand,
    posts: [
      {
        ref: "p1",
        type: "REEL",
        platforms: ["INSTAGRAM", "FACEBOOK"],
        targetDate: "2027-03-01",
        plannedAngle: "Hero: the pour",
        pillarHint: "Product hero",
      },
      {
        ref: "p2",
        type: "CAROUSEL",
        platforms: ["INSTAGRAM"],
        targetDate: "2027-03-03",
        plannedAngle: "Guide: three ways",
        pillarHint: null,
      },
      {
        ref: "p3",
        type: "TIKTOK",
        platforms: ["TIKTOK"],
        targetDate: "2027-03-05",
        plannedAngle: "Ritual: after iftar",
        pillarHint: null,
      },
    ],
    learnings: { unapplied: [hookLearning, pillarLearning], recentlyApplied: [oldLearning] },
    analystBrief: "Keep hooks fast.",
    platformNotes: platformNotesFor(["INSTAGRAM", "TIKTOK", "INSTAGRAM"]),
  });
}

function angle(postRef: string, overrides: Partial<StrategistAngle> = {}): StrategistAngle {
  return {
    postRef,
    pillar: "Product hero",
    angle: "Hero: the pour",
    hook: "Watch the iced line come together.",
    hookType: "visual_reveal",
    targetHookSec: null,
    rationale: "Fast hook.",
    learningIds: [],
    ...overrides,
  };
}

function output(): StrategistOutput {
  return StrategistOutput.parse({
    pillars: [
      { name: "Product hero", description: "The iced line up close." },
      { name: "Rituals", description: "Where it fits the evening." },
    ],
    angles: [
      angle("p1", { targetHookSec: 1, learningIds: ["learn_hook"] }),
      angle("p2", { pillar: "Rituals", learningIds: ["learn_pillar"] }),
      angle("p3", { targetHookSec: 1, learningIds: ["learn_hook", "learn_old"] }),
    ],
    appliedLearningIds: ["learn_hook", "learn_pillar"],
  });
}

const paths = (issues: readonly { path: string }[]) => issues.map((issue) => issue.path);

describe("StrategistInput", () => {
  it("holds at most 3 recently applied learnings as context", () => {
    const tooMany = input();
    tooMany.learnings.recentlyApplied = Array.from({ length: 4 }, (_, i) => ({
      ...oldLearning,
      id: `old_${i}`,
    }));
    expect(StrategistInput.safeParse(tooMany).success).toBe(false);
    expect(STRATEGIST_LIMITS.recentlyAppliedMax).toBe(3);
    expect(input().platformNotes.map((note) => note.platform)).toEqual(["INSTAGRAM", "TIKTOK"]);
  });

  it("only holds learnings about what a strategy sets: hook timing, hook type, pillar", () => {
    for (const metric of ["post_type", "time_bucket", "caption_length", "hashtag_count"]) {
      const offered = input();
      offered.learnings.unapplied = [{ ...pillarLearning, metric } as never];
      expect(StrategistInput.safeParse(offered).success, metric).toBe(false);
    }
  });
});

describe("validateStrategist", () => {
  it("accepts one angle per post acting on the learnings it lists", () => {
    expect(validateStrategist(input(), output())).toEqual([]);
    expect(strategyAngleFor(output(), "p3")?.targetHookSec).toBe(1);
    expect(strategyAngleFor(output(), "p9")).toBeNull();
  });

  it("wants every post exactly once, on one of the pillars", () => {
    const bad = output();
    bad.angles = [
      angle("p1", { pillar: "Nope", targetHookSec: 1, learningIds: ["learn_hook"] }),
      angle("p1"),
      angle("p7"),
      bad.angles[1]!,
    ];
    bad.pillars.push({ name: " product HERO ", description: "Twice." });
    const issues = validateStrategist(input(), bad);
    expect(paths(issues)).toEqual([
      "pillars[2].name",
      "angles[0].pillar",
      "angles[1].postRef",
      "angles[2].postRef",
      "angles",
    ]);
    expect(issues.map((issue) => issue.message).slice(1)).toEqual([
      `"Nope" isn't one of your pillars; use one of: "Product hero", "Rituals", " product HERO ".`,
      "Post p1 already has an angle; give each post exactly one.",
      'There is no post "p7" in the plan; use the refs you were given.',
      "Post p3 has no angle; add one for it.",
    ]);
  });

  it("times hooks only on videos, within 0.5–3s, honouring a cited hook-timing learning", () => {
    const bad = output();
    bad.angles[0] = angle("p1", { targetHookSec: 1.5, learningIds: ["learn_hook"] });
    bad.angles[1] = angle("p2", {
      pillar: "Rituals",
      targetHookSec: 1,
      learningIds: ["learn_pillar"],
    });
    bad.angles[2] = angle("p3", { targetHookSec: 0.2 });
    bad.appliedLearningIds = ["learn_hook", "learn_pillar"];
    const issues = validateStrategist(input(), bad);
    expect(paths(issues)).toEqual([
      "angles[0].targetHookSec",
      "angles[1].targetHookSec",
      "angles[2].targetHookSec",
    ]);
    expect(issues[0]!.message).toContain("puts the hook below 1.2s");
    expect(issues[1]!.message).toContain("no video to time");
    expect(issues[2]!.message).toContain("from 0.5s to 3s");
  });

  it("holds an angle citing a hook-type or pillar learning to the category it favours", () => {
    const hookTypeLearning: StrategistLearning = {
      ...pillarLearning,
      id: "learn_question",
      metric: "hook_type",
      category: "question",
    };
    const withHookType = input();
    withHookType.learnings.unapplied.push(hookTypeLearning);
    const bad = output();
    bad.angles[1] = angle("p2", {
      pillar: "Product hero",
      learningIds: ["learn_pillar", "learn_question"],
    });
    bad.appliedLearningIds = ["learn_hook", "learn_pillar", "learn_question"];
    const issues = validateStrategist(withHookType, bad);
    expect(issues).toEqual([
      {
        path: "angles[1].pillar",
        message:
          'This angle acts on learning learn_pillar, which favours the "Rituals" pillar; put the post on a pillar named "Rituals" (it is on "Product hero").',
      },
      {
        path: "angles[1].hookType",
        message:
          'This angle acts on learning learn_question, which favours question hooks; set hookType to "question" (it is "visual_reveal").',
      },
    ]);

    const good = output();
    good.angles[1] = angle("p2", {
      pillar: " rituals ",
      hookType: "question",
      learningIds: ["learn_pillar", "learn_question"],
    });
    good.appliedLearningIds = ["learn_hook", "learn_pillar", "learn_question"];
    expect(validateStrategist(withHookType, good)).toEqual([]);
  });

  it("won't let a learning without its threshold or category be cited", () => {
    const vague = input();
    vague.learnings.unapplied = [
      { ...hookLearning, threshold: null },
      { ...pillarLearning, category: null },
    ];
    const issues = validateStrategist(vague, output());
    expect(paths(issues)).toEqual([
      "angles[0].learningIds",
      "angles[1].learningIds",
      "angles[2].learningIds",
    ]);
    expect(issues[0]!.message).toBe(
      "Learning learn_hook gives no hook timing to act on; don't cite it.",
    );
    expect(issues[1]!.message).toBe(
      "Learning learn_pillar names no pillar to act on; don't cite it.",
    );
  });

  it("works out the floor a later-hooks learning puts under the hook", () => {
    const later: StrategistLearning = {
      ...hookLearning,
      id: "learn_later",
      direction: "higher",
      threshold: 2,
    };
    const exact: StrategistLearning = {
      ...hookLearning,
      id: "learn_exact",
      direction: "equals",
      threshold: 2.5,
    };
    const learnings = { unapplied: [hookLearning, later], recentlyApplied: [exact] };
    const at = (targetHookSec: number | null, learningIds: string[]) =>
      strategyHookFloor(learnings, { targetHookSec, learningIds });
    expect(at(1, ["learn_hook"])).toBeNull();
    expect(at(2.3, ["learn_later"])).toBe(2);
    expect(at(2.5, ["learn_later", "learn_exact"])).toBe(2.5);
    expect(at(null, ["learn_later"])).toBeNull();
    expect(at(2.3, [])).toBeNull();
  });

  it("takes learning ids only from the input, and only where they apply", () => {
    const bad = output();
    bad.angles[0] = angle("p1", {
      targetHookSec: 1,
      learningIds: ["learn_hook", "made_up", "learn_hook"],
    });
    bad.angles[1] = angle("p2", { pillar: "Rituals", learningIds: ["learn_hook"] });
    expect(paths(validateStrategist(input(), bad))).toEqual([
      "angles[0].learningIds[1]",
      "angles[0].learningIds[2]",
      "angles[1].learningIds[0]",
      "appliedLearningIds[1]",
    ]);
  });

  it("applies exactly the unapplied learnings the angles act on", () => {
    const bad = output();
    bad.appliedLearningIds = ["learn_hook", "learn_old", "made_up", "learn_hook"];
    bad.angles[1] = angle("p2", { pillar: "Rituals" });
    const issues = validateStrategist(input(), bad);
    expect(paths(issues)).toEqual([
      "appliedLearningIds[1]",
      "appliedLearningIds[2]",
      "appliedLearningIds[3]",
    ]);
    expect(issues[0]!.message).toContain("applied in an earlier campaign");

    const missing = output();
    missing.appliedLearningIds = ["learn_hook"];
    expect(validateStrategist(input(), missing)).toEqual([
      {
        path: "appliedLearningIds",
        message: "Angles act on learning learn_pillar; add it to appliedLearningIds.",
      },
    ]);
  });

  it("keeps the brand's banned words out of pillars, angles and hooks", () => {
    const bad = output();
    bad.pillars[1] = { name: "Rituals", description: "Cheap thrills." };
    bad.angles[2] = { ...bad.angles[2]!, hook: "Not cheap, just good." };
    expect(paths(validateStrategist(input(), bad))).toEqual([
      "pillars[1].description",
      "angles[2].hook",
    ]);
  });
});
