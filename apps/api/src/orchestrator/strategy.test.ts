import type { StrategistInput, StrategistLearning, StrategistOutput } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { briefScope, strategyNote } from "./strategy";

const HOOK: StrategistLearning = {
  id: "learn_hook",
  takeaway: "Hooks landing under 1.2s scored 3.1× the rest.",
  recommendation: "Land every video's hook before 1.2s.",
  metric: "hook_sec",
  direction: "lower",
  threshold: 1.2,
  computedLift: 3.08,
  confidence: "HIGH",
  appliesTo: { platforms: ["INSTAGRAM", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
};
const PILLAR: StrategistLearning = {
  ...HOOK,
  id: "learn_pillar",
  takeaway: 'The "Ritual & moments" pillar scored 1.6× the rest.',
  metric: "pillar",
  direction: "equals",
  threshold: null,
  computedLift: 1.6,
};

function input(learnings: StrategistInput["learnings"]): StrategistInput {
  return {
    posts: ["p1", "p2", "p3"].map((ref) => ({ ref })),
    learnings,
  } as unknown as StrategistInput;
}

function angle(postRef: string, targetHookSec: number | null, learningIds: string[]) {
  return {
    postRef,
    pillar: "Product hero",
    angle: "Angle",
    hook: "Hook",
    hookType: "question" as const,
    targetHookSec,
    rationale: "",
    learningIds,
  };
}

describe("strategyNote", () => {
  const output: StrategistOutput = {
    pillars: [
      { name: "Product hero", description: "d" },
      { name: "Ritual & moments", description: "d" },
    ],
    angles: [
      angle("p3", 1, ["learn_hook"]),
      angle("p1", 1, ["learn_hook", "learn_pillar"]),
      angle("p2", null, ["learn_pillar"]),
    ],
    appliedLearningIds: ["learn_hook"],
  };

  it("names the pillars, the learnings applied and where, and the hook timings", () => {
    const note = strategyNote(
      input({ unapplied: [HOOK], recentlyApplied: [PILLAR] }),
      output,
      new Set(["learn_hook"]),
    );
    expect(note).toBe(
      [
        "Strategy set for 3 posts: 2 pillars (Product hero, Ritual & moments).",
        "Applied 1 new learning from the Analyst:",
        "- Hooks landing under 1.2s scored 3.1× the rest (measured 3.1×) → p1, p3",
        'Still following: The "Ritual & moments" pillar scored 1.6× the rest.',
        "Video hooks land at 1s: p1, p3.",
      ].join("\n"),
    );
  });

  it("only claims what this campaign applied: one another campaign applied first is followed", () => {
    const note = strategyNote(input({ unapplied: [HOOK], recentlyApplied: [] }), output, new Set());
    expect(note).not.toContain("Applied");
    expect(note).toContain("Still following: Hooks landing under 1.2s scored 3.1× the rest.");
    expect(note).not.toContain("No new learnings");
  });

  it("says when no learning bears on the brief", () => {
    const plain: StrategistOutput = {
      ...output,
      angles: output.angles.map((entry) => ({ ...entry, learningIds: [] })),
      appliedLearningIds: [],
    };
    const note = strategyNote(input({ unapplied: [], recentlyApplied: [] }), plain, new Set());
    expect(note.split("\n")).toEqual([
      "Strategy set for 3 posts: 2 pillars (Product hero, Ritual & moments).",
      "No new learnings bear on this brief yet.",
      "Video hooks land at 1s: p1, p3.",
    ]);
  });
});

describe("briefScope", () => {
  it("is the brief's platforms and the post types of its mix", () => {
    expect(
      briefScope({
        platforms: ["INSTAGRAM", "TIKTOK"],
        postMix: [
          { type: "REEL", count: 2 },
          { type: "STATIC", count: 1 },
        ],
      }),
    ).toEqual({ platforms: ["INSTAGRAM", "TIKTOK"], postTypes: ["REEL", "STATIC"] });
  });
});
