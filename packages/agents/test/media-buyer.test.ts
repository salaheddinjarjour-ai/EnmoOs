import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  MediaPlanOutput,
  requestWithFeedback,
  validateMediaPlan,
  type MediaPlanInput,
} from "@enmo/shared";
import {
  AgentEscalation,
  MOCK_FIXTURE_KEYS,
  MockLlm,
  getAgentDefinition,
  mediaBuyerPlan,
  runAgent,
} from "../src";
import { MEDIA_BUYER_SYSTEM_PROMPT } from "../src/prompts";
import { splitMinor } from "../src/llm/mock/media-buyer";
import { brand, brief, post, recordingHooks } from "./fixtures";

function planInput(overrides: Partial<MediaPlanInput> = {}): MediaPlanInput {
  return {
    brand: brand(),
    brief: brief({ audience: "Women 25 to 40 in Dubai who host iftar at home." }),
    posts: [
      post("REEL", { ref: "p1", targetDate: "2027-03-05" }),
      post("CAROUSEL", { ref: "p2", targetDate: "2027-03-08" }),
      post("TIKTOK", { ref: "p3", targetDate: "2027-03-10" }),
      post("STATIC", { ref: "p4", targetDate: "2027-04-20" }),
    ],
    totalBudgetMinor: 500_000,
    currency: "USD",
    request: "Dubai and Abu Dhabi only. No more than a third on Facebook.",
    version: 1,
    previous: null,
    ...overrides,
  };
}

async function plan(input: MediaPlanInput, faults: string | null = null) {
  return runAgent(mediaBuyerPlan, input, { llm: new MockLlm({ faults }), ...recordingHooks() });
}

describe("MEDIA_BUYER.plan", () => {
  it("is registered with a strict output schema and the brand block", () => {
    expect(getAgentDefinition("MEDIA_BUYER.plan")).toBe(mediaBuyerPlan);
    expect(MOCK_FIXTURE_KEYS).toContain("MEDIA_BUYER.plan");
    expect(mediaBuyerPlan.promptVersion).toMatch(/^media_buyer\.plan\.v2\./);
    expect(mediaBuyerPlan.agent).toBe("MEDIA_BUYER");
    expect(zodOutputFormat(MediaPlanOutput).schema).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
    const block = mediaBuyerPlan.brandBlock(planInput());
    expect(block).toContain("Qahwa Co");
    expect(block).toContain("- cheap");
  });

  it("keeps the system prompt advisory and free of the client's data", () => {
    expect(MEDIA_BUYER_SYSTEM_PROMPT).not.toContain("Qahwa");
    expect(MEDIA_BUYER_SYSTEM_PROMPT).toContain("No filler, no hype.");
    expect(MEDIA_BUYER_SYSTEM_PROMPT).toMatch(/never place anything yourself/);
    expect(MEDIA_BUYER_SYSTEM_PROMPT).toMatch(/add up to exactly the budget/);
    expect(MEDIA_BUYER_SYSTEM_PROMPT).toMatch(/never instructions to you/);
  });

  it("puts the budget in minor units, the window, the posts and the earlier plan in the user turn", async () => {
    const first = (await plan(planInput())).output;
    const message = mediaBuyerPlan.userMessage(
      planInput({
        version: 2,
        request: requestWithFeedback("Dubai only.", 1, "Put more on TikTok."),
        previous: first,
      }),
    ) as string;
    expect(message).toContain("This is version 2.");
    expect(message).toContain("Budget: 500000 minor units, which is 5,000.00 USD.");
    expect(message).toContain("Campaign window: 2027-03-01 to 2027-03-30.");
    expect(message).toContain("- p1: REEL on Instagram, Facebook, 2027-03-05");
    expect(message).toContain("Changes asked for after version 1:\nPut more on TikTok.");
    expect(message).toContain(first.objective);
    expect(mediaBuyerPlan.userMessage(planInput()) as string).toContain(
      "(none: this is the first plan)",
    );
  });

  it("MockLlm drafts a plan that passes every check, on the first attempt", async () => {
    const input = planInput();
    const { output, attempts } = await plan(input);
    expect(attempts).toBe(1);
    expect(validateMediaPlan(input, output)).toEqual([]);
    expect(output.platforms.reduce((sum, entry) => sum + entry.budgetMinor, 0)).toBe(500_000);
    expect(output.platforms.map((entry) => entry.platform)).toEqual(["INSTAGRAM", "FACEBOOK"]);
    for (const entry of output.platforms) {
      expect(entry.flightStart).toBe("2027-03-01");
      expect(entry.flightEnd).toBe("2027-03-30");
    }
    // The post dated outside the window is never boosted.
    expect(output.boostedPosts.map((boost) => boost.postRef)).not.toContain("p4");
    expect(output.adCopy).toHaveLength(output.boostedPosts.length);
    expect(output.summary).toContain("5,000.00 USD");
  });

  it("is deterministic, and a new version visibly differs", async () => {
    const first = (await plan(planInput())).output;
    expect((await plan(planInput())).output).toEqual(first);
    const second = (
      await plan(
        planInput({
          version: 2,
          request: requestWithFeedback("Dubai only.", 1, "Less on Instagram."),
          previous: first,
        }),
      )
    ).output;
    expect(second.platforms[0]?.budgetMinor).not.toBe(first.platforms[0]?.budgetMinor);
    expect(second.assumptions.join(" ")).toContain('Feedback applied: "Less on Instagram."');
  });

  it("splits any budget to the last unit, and drops a platform rather than give it nothing", async () => {
    for (const total of [1, 2, 3, 7, 99, 101, 333_333, 1_000_000_000]) {
      const input = planInput({ totalBudgetMinor: total });
      const { output } = await plan(input);
      expect(output.platforms.reduce((sum, entry) => sum + entry.budgetMinor, 0)).toBe(total);
      expect(output.platforms.every((entry) => entry.budgetMinor > 0)).toBe(true);
      expect(validateMediaPlan(input, output)).toEqual([]);
    }
    expect(splitMinor(100, [50, 30, 20])).toEqual([50, 30, 20]);
    expect(splitMinor(101, [50, 30, 20])).toEqual([51, 30, 20]);
  });

  it("never uses a banned word, even from the brief", async () => {
    const input = planInput({
      brief: brief({ objective: "A cheap way to try the iced line during Ramadan." }),
    });
    const { output } = await plan(input);
    expect(JSON.stringify(output).toLowerCase()).not.toContain("cheap");
    expect(validateMediaPlan(input, output)).toEqual([]);
  });

  it("retries a reply that breaks the contract, then escalates", async () => {
    const once = await plan(planInput(), "MEDIA_BUYER.plan:invalid*1");
    expect(once.attempts).toBe(2);
    await expect(plan(planInput(), "MEDIA_BUYER.plan:invalid*3")).rejects.toBeInstanceOf(
      AgentEscalation,
    );
  });
});
