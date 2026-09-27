import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  StrategistOutput,
  platformNotesFor,
  strategyAngleFor,
  validateStrategist,
  type PostType,
  type StrategistInput,
  type StrategistLearning,
  type StrategistPost,
} from "@enmo/shared";
import {
  MOCK_HOOK_SPREAD,
  MockLlm,
  PLAN_MAX_TOKENS,
  copywriterWrite,
  getAgentDefinition,
  runAgent,
  spreadHookSec,
  strategistPlan,
  validateCopy,
} from "../src";
import { brand, brief, copyInput, post, recordingHooks } from "./fixtures";

const ROTATION: PostType[] = ["REEL", "CAROUSEL", "STATIC", "TIKTOK"];

function plannedPosts(count = 12): StrategistPost[] {
  return Array.from({ length: count }, (_, i) => {
    const type = ROTATION[i % ROTATION.length]!;
    return {
      ref: `p${i + 1}`,
      type,
      platforms: type === "TIKTOK" ? ["TIKTOK"] : ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
      targetDate: `2027-03-${String(1 + (i % 7)).padStart(2, "0")}`,
      plannedAngle: `Hero close-up: the iced line, take ${i + 1}`,
      pillarHint: ["Product hero", "Ritual & moments", "Behind the craft"][i % 3]!,
    };
  });
}

const HOOK_LEARNING: StrategistLearning = {
  id: "learn_hook",
  takeaway: "Hooks landing under 1.2s scored 3.0× the rest.",
  recommendation: "Land every video's hook before 1.2s (about 1s).",
  metric: "hook_sec",
  direction: "lower",
  threshold: 1.2,
  computedLift: 3.04,
  confidence: "HIGH",
  appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
};

function strategistInput(overrides: Partial<StrategistInput> = {}): StrategistInput {
  const platforms = ["INSTAGRAM", "FACEBOOK", "TIKTOK"] as const;
  return {
    brief: brief({
      platforms: [...platforms],
      postMix: ROTATION.map((type) => ({ type, count: 3 })),
    }),
    brand: brand(),
    posts: plannedPosts(),
    learnings: { unapplied: [], recentlyApplied: [] },
    analystBrief: null,
    platformNotes: platformNotesFor(platforms),
    ...overrides,
  };
}

async function strategize(input: StrategistInput): Promise<StrategistOutput> {
  const { output, attempts } = await runAgent(strategistPlan, input, {
    llm: new MockLlm(),
    ...recordingHooks(),
  });
  expect(attempts).toBe(1);
  expect(validateStrategist(input, output)).toEqual([]);
  return output;
}

const videoTargets = (output: StrategistOutput, input: StrategistInput) =>
  input.posts
    .filter((p) => p.type === "REEL" || p.type === "TIKTOK")
    .map((p) => strategyAngleFor(output, p.ref)!.targetHookSec);

describe("STRATEGIST.plan", () => {
  it("is registered with high effort, the plan-sized budget and a strict schema", () => {
    expect(getAgentDefinition("STRATEGIST.plan")).toBe(strategistPlan);
    expect(strategistPlan.effort).toBe("high");
    expect(strategistPlan.maxTokens).toBe(PLAN_MAX_TOKENS);
    expect(zodOutputFormat(StrategistOutput).schema).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
    expect(strategistPlan.brandBlock(strategistInput())).toContain("# Client brand: Qahwa Co");
  });

  it("keeps client data out of the frozen prompt and puts the learnings in the user turn", () => {
    const { systemPrompt } = strategistPlan;
    expect(systemPrompt).not.toContain("Qahwa");
    expect(systemPrompt).toMatch(/Discover, Strategize, Create, Optimize/);
    expect(systemPrompt).toMatch(/Never use any of them/);
    expect(systemPrompt).toMatch(/complete corrected JSON/);
    expect(systemPrompt).toMatch(/never list them in appliedLearningIds/);
    const message = strategistPlan.userMessage(
      strategistInput({
        learnings: { unapplied: [HOOK_LEARNING], recentlyApplied: [] },
        analystBrief: "Faster hooks.",
      }),
    ) as string;
    expect(message).toContain(
      "- learn_hook [Hook timing: hook_sec lower threshold 1.2; lift 3.04×, HIGH; applies to REEL/TIKTOK on Instagram/Facebook/TikTok]",
    );
    expect(message).toContain("- p1: REEL (video) on Instagram, Facebook, TikTok, 2027-03-01");
    expect(message).toContain("<analyst_brief>\nFaster hooks.\n</analyst_brief>");
    expect(message).toContain("<recently_applied_learnings>\n(none)");
  });

  it("with nothing learned yet, spreads video hooks on both sides of 1.2s", async () => {
    const input = strategistInput();
    const output = await strategize(input);
    const targets = videoTargets(output, input);
    expect(targets).toEqual(
      input.posts
        .filter((p) => p.type === "REEL" || p.type === "TIKTOK")
        .map((p) => spreadHookSec(p.ref)),
    );
    expect(targets.filter((sec) => sec! < 1.2).length).toBeGreaterThanOrEqual(2);
    expect(targets.filter((sec) => sec! >= 1.2).length).toBeGreaterThanOrEqual(2);
    expect(strategyAngleFor(output, "p2")!.targetHookSec).toBeNull();
    expect(output.appliedLearningIds).toEqual([]);
    expect(output.pillars.map((pillar) => pillar.name)).toEqual([
      "Product hero",
      "Ritual & moments",
      "Behind the craft",
    ]);
  });

  it("applies an unapplied hook-timing learning to every video it covers", async () => {
    const storyOnly: StrategistLearning = {
      ...HOOK_LEARNING,
      id: "learn_story",
      metric: "post_type",
      direction: "equals",
      threshold: null,
      appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["STORY"] },
    };
    const input = strategistInput({
      learnings: { unapplied: [HOOK_LEARNING, storyOnly], recentlyApplied: [] },
    });
    const output = await strategize(input);
    expect(videoTargets(output, input).every((sec) => sec === 1)).toBe(true);
    expect(strategyAngleFor(output, "p1")!.learningIds).toEqual(["learn_hook"]);
    expect(strategyAngleFor(output, "p2")!).toMatchObject({ targetHookSec: null, learningIds: [] });
    expect(output.appliedLearningIds).toEqual(["learn_hook"]);
  });

  it("keeps an earlier campaign's hook timing as context without applying it again", async () => {
    const input = strategistInput({
      learnings: { unapplied: [], recentlyApplied: [HOOK_LEARNING] },
    });
    const output = await strategize(input);
    expect(videoTargets(output, input).every((sec) => sec === 1)).toBe(true);
    expect(strategyAngleFor(output, "p4")!.learningIds).toEqual(["learn_hook"]);
    expect(output.appliedLearningIds).toEqual([]);
  });

  it("hands the Copywriter a hook and timing it honours", async () => {
    const input = strategistInput({
      learnings: { unapplied: [HOOK_LEARNING], recentlyApplied: [] },
    });
    const angle = strategyAngleFor(await strategize(input), "p1")!;
    const copyIn = copyInput("REEL", {
      post: post("REEL", {
        ref: "p1",
        angle: angle.angle,
        hook: angle.hook,
        pillar: angle.pillar,
        targetHookSec: angle.targetHookSec,
      }),
    });
    const { output: copy } = await runAgent(copywriterWrite, copyIn, {
      llm: new MockLlm(),
      ...recordingHooks(),
    });
    expect(validateCopy(copy, copyIn)).toEqual([]);
    expect(copy.script!.hookTimestampSec).toBe(1);
    expect(copy.script!.hookText).toBe(angle.hook);
    expect(copy.caption.startsWith(angle.hook)).toBe(true);
  });

  it("never uses the brand's banned words in pillars or hooks", async () => {
    const input = strategistInput({ brand: brand({ bannedWords: ["iced line", "hero"] }) });
    const output = await strategize(input);
    expect(JSON.stringify(output.pillars)).not.toMatch(/hero/i);
    expect(output.angles.some((a) => /iced line/i.test(a.hook))).toBe(false);
  });
});

describe("MockLlm copywriter hook timing", () => {
  it("lands default hooks on the spread by ref, deterministically, on both sides of 1.2s", async () => {
    const hooks: number[] = [];
    for (const ref of ["p1", "p2", "p3", "p4", "p5", "p6"]) {
      const input = copyInput("TIKTOK", { post: post("TIKTOK", { ref }) });
      const { output } = await runAgent(copywriterWrite, input, {
        llm: new MockLlm(),
        ...recordingHooks(),
      });
      expect(validateCopy(output, input)).toEqual([]);
      hooks.push(output.script!.hookTimestampSec);
    }
    expect(hooks).toEqual([...MOCK_HOOK_SPREAD, MOCK_HOOK_SPREAD[0]]);
    expect(MOCK_HOOK_SPREAD.filter((sec) => sec < 1.2)).toHaveLength(2);
  });
});
