import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  AdapterOutput,
  adapterTargets,
  type AdapterCopy,
  type AdapterInput,
  type AdapterMaster,
  type AdapterPost,
  type Platform,
  type PostType,
} from "@enmo/shared";
import {
  MOCK_FIXTURE_KEYS,
  MockLlm,
  adapterAdapt,
  getAgentDefinition,
  runAgent,
  validateAdapterOutput,
} from "../src";
import { mockAdapt } from "../src/llm/mock/adapter";
import { brand, recordingHooks } from "./fixtures";

const ALL: Platform[] = ["INSTAGRAM", "FACEBOOK", "TIKTOK"];

function master(n: number, overrides: Partial<AdapterMaster> = {}): AdapterMaster {
  return {
    assetId: `asset_${n}`,
    kind: "IMAGE",
    width: 1080,
    height: 1920,
    sceneIndex: null,
    slideIndex: null,
    shotId: `s${n + 1}`,
    ...overrides,
  };
}

function input(type: PostType, overrides: Partial<AdapterInput> = {}): AdapterInput {
  const post: AdapterPost = { ref: "p4", type, platforms: ALL, targetDate: "2027-03-04" };
  let copy: AdapterCopy;
  let masters: AdapterMaster[];
  switch (type) {
    case "CAROUSEL":
      copy = {
        slides: [0, 1, 2].map((index) => ({
          index,
          headline: `Slide ${index + 1}: the iced line`,
          body: "Poured over ice after iftar.",
        })),
        onScreenText: null,
        scenes: null,
      };
      // Listed out of order: the frames still follow the slides.
      masters = [2, 0, 1].map((n) => master(n, { slideIndex: n }));
      break;
    case "REEL":
    case "TIKTOK":
      copy = {
        slides: null,
        onScreenText: null,
        scenes: [
          { index: 0, overlayText: "The first sip" },
          { index: 1, overlayText: "" },
        ],
      };
      masters = [
        master(0, { kind: "VIDEO", sceneIndex: 0 }),
        master(1, { kind: "IMAGE", sceneIndex: 1 }),
      ];
      break;
    case "STATIC":
    case "STORY":
      copy = { slides: null, onScreenText: "Iced, after iftar.", scenes: null };
      masters = [master(0)];
      break;
  }
  return {
    brand: brand(),
    post,
    masters,
    copy,
    targets: adapterTargets(post, copy),
    feedback: null,
    previousVariants: null,
    ...overrides,
  };
}

describe("ADAPTER.adapt", () => {
  it("is registered with a strict structured-output schema, low effort and the brand block", () => {
    expect(getAgentDefinition("ADAPTER.adapt")).toBe(adapterAdapt);
    expect(MOCK_FIXTURE_KEYS).toContain("ADAPTER.adapt");
    expect(adapterAdapt.effort).toBe("low");
    expect(adapterAdapt.brandBlock(input("STATIC"))).toContain("Qahwa Co");
    expect(zodOutputFormat(AdapterOutput).schema).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
    expect(adapterAdapt.systemPrompt).not.toContain("Qahwa");
    expect(adapterAdapt.systemPrompt).toMatch(/at most 90 characters/);
    expect(adapterAdapt.systemPrompt).toMatch(/Never use any of them/);
  });

  it("tells the Adapter its targets and quotes feedback verbatim", () => {
    const verbatim = "  Move the words UP.\n\tThey cover the cup.  ";
    const message = adapterAdapt.userMessage(
      input("CAROUSEL", { feedback: { verbatim, source: "QA", decisionId: null } }),
    ) as string;
    expect(message).toContain("Revise the platform variants of post p4 (feedback source: QA).");
    expect(message).toContain("- Instagram: PORTRAIT_4_5 (4:5, 1080×1350), 3 frames.");
    expect(message).toContain("- TikTok: VERTICAL_9_16 (9:16, 1080×1920), 3 frames.");
    expect(message).toContain(`<feedback>\n${verbatim}\n</feedback>`);
  });

  it("hands a revision without feedback the variants it revises", () => {
    const previous = mockAdapt(input("STATIC")).variants;
    const message = adapterAdapt.userMessage(
      input("STATIC", { previousVariants: previous }),
    ) as string;
    expect(message).toContain("Revise the platform variants of post p4.\n");
    expect(message).not.toContain("<feedback>");
    expect(message).toContain(
      `<previous_variants>\n${JSON.stringify(previous, null, 2)}\n</previous_variants>`,
    );
  });

  it("tells the Adapter where the renderer sets text: the safe areas, in the brand's fonts", () => {
    expect(adapterAdapt.promptVersion).toMatch(/^adapter\.adapt\.v6\./);
    expect(adapterAdapt.systemPrompt).toContain("The words never cross the subject");
    expect(adapterAdapt.systemPrompt).toContain("a 6% margin on feed frames");
    expect(adapterAdapt.systemPrompt).toContain("the top 12%, the bottom 20% and the right 12%");
    expect(adapterAdapt.systemPrompt).toMatch(/headline \(the brand's display font, large\)/);
  });

  it("holds a plan to its targets, masters and frame order", () => {
    const value = input("CAROUSEL");
    const plan = mockAdapt(value);
    const [instagram, facebook] = plan.variants;
    const broken = {
      variants: [
        { ...instagram!, format: "SQUARE_1_1" as const },
        {
          ...facebook!,
          frames: [
            { ...facebook!.frames[0]!, sourceAssetId: "asset_2" },
            facebook!.frames[1]!,
            { ...facebook!.frames[2]!, position: 5 },
          ],
        },
      ],
    };
    const issues = validateAdapterOutput(broken, value);
    expect(issues.map((issue) => issue.path)).toEqual([
      "variants[0].format",
      "variants[1].frames[0].sourceAssetId",
      "variants[1].frames[2].position",
      "variants",
    ]);
    expect(issues[1]?.message).toBe(
      "Frame 0 shows slide 0, whose master is asset_0; cut it from that master.",
    );
    expect(issues.at(-1)?.message).toBe(
      "Add the TikTok variant: VERTICAL_9_16, 3 frames (one per slide).",
    );
  });

  it("retries a plan that breaks the contract, then passes", async () => {
    const hooks = recordingHooks();
    const { output, attempts } = await runAgent(adapterAdapt, input("CAROUSEL"), {
      llm: new MockLlm({ faults: "ADAPTER.adapt:invalid*2" }),
      ...hooks,
    });
    expect(attempts).toBe(3);
    expect(hooks.runs.map((run) => run.outcome)).toEqual([
      "INVALID_OUTPUT",
      "INVALID_OUTPUT",
      "OK",
    ]);
    expect(validateAdapterOutput(output, input("CAROUSEL"))).toEqual([]);
  });

  it.each(["CAROUSEL", "REEL", "TIKTOK", "STATIC", "STORY"] as const)(
    "MockLlm plans a valid, deterministic %s plan through the runner",
    async (type) => {
      const value = input(type);
      const first = await runAgent(adapterAdapt, value, {
        llm: new MockLlm(),
        ...recordingHooks(),
      });
      const second = await runAgent(adapterAdapt, value, {
        llm: new MockLlm(),
        ...recordingHooks(),
      });
      expect(first.attempts).toBe(1);
      expect(second.output).toEqual(first.output);
      expect(validateAdapterOutput(first.output, value)).toEqual([]);
      expect(first.output.variants.map((variant) => variant.platform)).toEqual(
        value.targets.map((target) => target.platform),
      );
    },
  );

  it("cuts each slide's frame from its own master with its headline on it", () => {
    const plan = mockAdapt(input("CAROUSEL"));
    const [instagram, facebook, tiktok] = plan.variants;
    expect(instagram!.frames.map((frame) => [frame.sourceAssetId, frame.overlay?.text])).toEqual([
      ["asset_0", "Slide 1: the iced line"],
      ["asset_1", "Slide 2: the iced line"],
      ["asset_2", "Slide 3: the iced line"],
    ]);
    expect([instagram, facebook, tiktok].map((variant) => variant!.frames[0]!.crop)).toEqual([
      { focusX: 0.5, focusY: 0.42, zoom: 1.05 },
      { focusX: 0.5, focusY: 0.42, zoom: 1.1 },
      { focusX: 0.5, focusY: 0.42, zoom: 1 },
    ]);
    expect(instagram!.frames[0]!.overlay).toMatchObject({
      position: "bottom",
      align: "center",
      style: "headline",
      scrim: "soft",
    });
  });

  it("puts each scene's overlay on its own scene, and none where the scene has no words", () => {
    const plan = mockAdapt(input("REEL"));
    expect(plan.variants).toHaveLength(3);
    expect(plan.variants[2]!.frames).toEqual([
      {
        position: 0,
        sourceAssetId: "asset_0",
        crop: { focusX: 0.5, focusY: 0.42, zoom: 1 },
        overlay: {
          text: "The first sip",
          position: "bottom",
          align: "center",
          style: "body",
          scrim: "soft",
        },
      },
      {
        position: 1,
        sourceAssetId: "asset_1",
        crop: { focusX: 0.5, focusY: 0.42, zoom: 1 },
        overlay: null,
      },
    ]);
    const revised = mockAdapt(
      input("REEL", { feedback: { verbatim: "Bolder text", source: "HUMAN", decisionId: "d1" } }),
    );
    expect(revised.variants[0]!.frames[0]!.overlay?.scrim).toBe("strong");
  });

  it("retries a banned word in an overlay, then passes", async () => {
    const hooks = recordingHooks();
    const { output, attempts } = await runAgent(adapterAdapt, input("STATIC"), {
      llm: new MockLlm({ faults: "ADAPTER.adapt:banned*1" }),
      ...hooks,
    });
    expect(attempts).toBe(2);
    expect(hooks.runs[0]?.validationErrors).toEqual([
      {
        path: "variants[0].frames[0].overlay.text",
        message: 'Uses the banned word "cheap". Rewrite without it.',
      },
    ]);
    expect(validateAdapterOutput(output, input("STATIC"))).toEqual([]);
  });
});
