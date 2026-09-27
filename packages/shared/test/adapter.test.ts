import { describe, expect, it } from "vitest";
import {
  ADAPTER_LIMITS,
  AdapterInput,
  AdapterOutput,
  BrandContext,
  COPY_SHAPE_BY_POST_TYPE,
  PostType,
  adapterCopyOf,
  adapterFrameCount,
  adapterMasterAt,
  adapterMasterKinds,
  adapterTargets,
  compileBannedWords,
  validateAdapter,
  type AdapterCopy,
  type AdapterFrame,
  type AdapterMaster,
  type AdapterVariant,
} from "../src";

const brand = BrandContext.parse({
  clientId: "c1",
  name: "Qahwa Co",
  timezone: "Asia/Dubai",
  brandVoice: "Warm.",
  bannedWords: ["cheap"],
  visualStyle: {},
  platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
});

const slides = [0, 1, 2].map((index) => ({
  index,
  headline: `Slide ${index + 1}`,
  body: "Iced after iftar.",
}));

const carouselCopy: AdapterCopy = { slides, onScreenText: null, scenes: null };

function master(n: number, overrides: Partial<AdapterMaster> = {}): AdapterMaster {
  return {
    assetId: `m${n}`,
    kind: "IMAGE",
    width: 1080,
    height: 1920,
    sceneIndex: null,
    slideIndex: n,
    shotId: `s${n + 1}`,
    ...overrides,
  };
}

function carouselInput(overrides: Partial<AdapterInput> = {}): AdapterInput {
  const post = {
    ref: "p1",
    type: "CAROUSEL" as const,
    platforms: ["INSTAGRAM" as const, "FACEBOOK" as const, "TIKTOK" as const],
    targetDate: "2027-03-02",
  };
  return AdapterInput.parse({
    brand,
    post,
    masters: [master(0), master(1), master(2)],
    copy: carouselCopy,
    targets: adapterTargets(post, carouselCopy),
    feedback: null,
    previousVariants: null,
    ...overrides,
  });
}

function frame(position: number, overrides: Partial<AdapterFrame> = {}): AdapterFrame {
  return {
    position,
    sourceAssetId: `m${position}`,
    crop: { focusX: 0.5, focusY: 0.42, zoom: 1 },
    overlay: {
      text: `Slide ${position + 1}`,
      position: "bottom",
      align: "center",
      style: "headline",
      scrim: "soft",
    },
    ...overrides,
  };
}

function plan(input: AdapterInput): AdapterOutput {
  return {
    variants: input.targets.map((target): AdapterVariant => ({
      platform: target.platform,
      format: target.format,
      frames: Array.from({ length: target.frameCount }, (_, position) => frame(position)),
    })),
  };
}

describe("adapterTargets", () => {
  it("gives each platform its native format and one frame per slide, scene or image", () => {
    const all = ["INSTAGRAM", "FACEBOOK", "TIKTOK"] as const;
    const scenes = [0, 1, 2, 3].map((index) => ({ index, overlayText: `Scene ${index}` }));
    const copyFor = (type: PostType): AdapterCopy => {
      switch (COPY_SHAPE_BY_POST_TYPE[type]) {
        case "script":
          return { slides: null, onScreenText: null, scenes };
        case "slides":
          return carouselCopy;
        case "onScreenText":
          return { slides: null, onScreenText: "Iced, finally.", scenes: null };
      }
    };
    const table = Object.fromEntries(
      PostType.options.map((type) => [
        type,
        adapterTargets({ type, platforms: [...all] }, copyFor(type)).map(
          (target) => `${target.platform}:${target.format}:${target.frameCount}`,
        ),
      ]),
    );
    expect(table).toEqual({
      REEL: ["INSTAGRAM:VERTICAL_9_16:4", "FACEBOOK:VERTICAL_9_16:4", "TIKTOK:VERTICAL_9_16:4"],
      TIKTOK: ["INSTAGRAM:VERTICAL_9_16:4", "FACEBOOK:VERTICAL_9_16:4", "TIKTOK:VERTICAL_9_16:4"],
      // TikTok has no stories.
      STORY: ["INSTAGRAM:VERTICAL_9_16:1", "FACEBOOK:VERTICAL_9_16:1"],
      STATIC: ["INSTAGRAM:PORTRAIT_4_5:1", "FACEBOOK:SQUARE_1_1:1", "TIKTOK:VERTICAL_9_16:1"],
      CAROUSEL: ["INSTAGRAM:PORTRAIT_4_5:3", "FACEBOOK:SQUARE_1_1:3", "TIKTOK:VERTICAL_9_16:3"],
    });
  });

  it("keeps the post's platform order, once each", () => {
    expect(
      adapterTargets(
        { type: "STATIC", platforms: ["TIKTOK", "INSTAGRAM", "TIKTOK"] },
        { slides: null, scenes: null },
      ).map((target) => target.platform),
    ).toEqual(["TIKTOK", "INSTAGRAM"]);
    expect(adapterFrameCount("CAROUSEL", { slides: null, scenes: null })).toBe(1);
  });

  it("reads the copy the frames carry", () => {
    expect(
      adapterCopyOf({
        slides: null,
        onScreenText: null,
        script: {
          totalDurationSec: 6,
          hookTimestampSec: 1,
          hookText: "Hook",
          scenes: [
            {
              index: 0,
              startSec: 0,
              durationSec: 6,
              voiceover: "vo",
              overlayText: "First sip",
              visualNote: "note",
            },
          ],
        },
      }),
    ).toEqual({
      slides: null,
      onScreenText: null,
      scenes: [{ index: 0, overlayText: "First sip" }],
    });
    expect(adapterMasterKinds("REEL")).toEqual(["VIDEO", "IMAGE"]);
    expect(adapterMasterKinds("STORY")).toEqual(["IMAGE"]);
  });
});

describe("validateAdapter", () => {
  it("accepts one variant per target with every frame in place", () => {
    const input = carouselInput();
    expect(validateAdapter(input, plan(input), brand.bannedWords)).toEqual([]);
    expect(adapterMasterAt(input, 2)?.assetId).toBe("m2");
  });

  it("wants every target exactly once, in its format", () => {
    const input = carouselInput();
    const variants = plan(input).variants;
    const issues = validateAdapter(
      input,
      {
        variants: [
          { ...variants[0]!, format: "SQUARE_1_1" },
          variants[0]!,
          { ...variants[1]!, platform: "TIKTOK", format: "VERTICAL_9_16" },
        ],
      },
      [],
    );
    expect(issues).toEqual([
      {
        path: "variants[0].format",
        message: 'A CAROUSEL post\'s Instagram variant is PORTRAIT_4_5; use "PORTRAIT_4_5".',
      },
      {
        path: "variants[1].platform",
        message: "Instagram already has a variant; plan exactly one variant per platform.",
      },
      {
        path: "variants",
        message: "Add the Facebook variant: SQUARE_1_1, 3 frames (one per slide).",
      },
    ]);
    const story = carouselInput({
      post: { ref: "p1", type: "STORY", platforms: ["INSTAGRAM"], targetDate: null },
      masters: [master(0, { slideIndex: null })],
      copy: { slides: null, onScreenText: "Iced.", scenes: null },
      targets: [{ platform: "INSTAGRAM", format: "VERTICAL_9_16", frameCount: 1 }],
    });
    expect(
      validateAdapter(
        story,
        {
          variants: [
            { platform: "INSTAGRAM", format: "VERTICAL_9_16", frames: [frame(0)] },
            { platform: "TIKTOK", format: "VERTICAL_9_16", frames: [frame(0)] },
          ],
        },
        [],
      ).map((issue) => issue.path),
    ).toEqual(["variants[1].platform"]);
  });

  it("checks frame counts, order and sources", () => {
    const input = carouselInput({
      masters: [master(0), master(1), master(2), master(3, { slideIndex: null, kind: "VIDEO" })],
    });
    const [instagram, facebook, tiktok] = plan(input).variants;
    const frames = instagram!.frames;
    const issues = validateAdapter(
      input,
      {
        variants: [
          {
            ...instagram!,
            frames: [
              frames[1]!,
              { ...frames[0]!, position: 1, sourceAssetId: "m9" },
              frame(2, { sourceAssetId: "m3" }),
              frame(3, { sourceAssetId: "m0" }),
            ],
          },
          {
            ...facebook!,
            frames: [frame(0), frame(1), frame(2, { sourceAssetId: "m0" })],
          },
          tiktok!,
        ],
      },
      [],
    );
    expect(issues).toEqual([
      {
        path: "variants[0].frames",
        message: "The Instagram variant needs exactly 3 frames (one per slide), not 4.",
      },
      {
        path: "variants[0].frames[0].position",
        message: "List the frames in reading order with positions 0 to 3; this frame is number 0.",
      },
      {
        path: "variants[0].frames[1].sourceAssetId",
        message:
          '"m9" isn\'t one of the masters; copy the assetId of the master this frame is cut from.',
      },
      {
        path: "variants[0].frames[2].sourceAssetId",
        message:
          "A CAROUSEL frame is a still image and can't be cut from the VIDEO master m3; use an IMAGE master.",
      },
      {
        path: "variants[1].frames[2].sourceAssetId",
        message: "Frame 2 shows slide 2, whose master is m2; cut it from that master.",
      },
    ]);
  });

  it("holds overlays to 90 characters without banned words", () => {
    const input = carouselInput();
    const output = plan(input);
    const overlay = output.variants[0]!.frames[0]!.overlay!;
    output.variants[0]!.frames[0]!.overlay = { ...overlay, text: "x".repeat(91) };
    output.variants[0]!.frames[1]!.overlay = { ...overlay, text: "   " };
    output.variants[1]!.frames[2]!.overlay = { ...overlay, text: "Not a CHEAP sip" };
    const matcher = compileBannedWords(brand.bannedWords);
    expect(validateAdapter(input, output, matcher)).toEqual([
      {
        path: "variants[0].frames[0].overlay.text",
        message: `The overlay runs 91 characters; keep it to ${ADAPTER_LIMITS.overlayTextMaxChars}.`,
      },
      {
        path: "variants[0].frames[1].overlay.text",
        message: "An overlay needs words; set overlay to null for a clean frame.",
      },
      {
        path: "variants[1].frames[2].overlay.text",
        message: 'Uses the banned word "cheap". Rewrite without it.',
      },
    ]);
    expect(validateAdapter(input, output, brand.bannedWords)).toHaveLength(3);
  });

  it("lets a reel's scenes be clips or stills, each from its own scene", () => {
    const scenes = [0, 1].map((index) => ({ index, overlayText: `Scene ${index}` }));
    const copy: AdapterCopy = { slides: null, onScreenText: null, scenes };
    const post = {
      ref: "p2",
      type: "REEL" as const,
      platforms: ["TIKTOK" as const],
      targetDate: null,
    };
    const input = AdapterInput.parse({
      brand,
      post,
      masters: [
        master(0, { kind: "VIDEO", sceneIndex: 0, slideIndex: null }),
        master(1, { kind: "IMAGE", sceneIndex: 1, slideIndex: null }),
      ],
      copy,
      targets: adapterTargets(post, copy),
      feedback: null,
      previousVariants: null,
    });
    expect(validateAdapter(input, plan(input), [])).toEqual([]);
  });

  it("rejects crops outside the schema's bounds", () => {
    const input = carouselInput();
    const output = plan(input);
    output.variants[0]!.frames[0]!.crop = { focusX: 1.2, focusY: 0.5, zoom: 2.5 };
    const parsed = AdapterOutput.safeParse(output);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "variants.0.frames.0.crop.focusX",
      "variants.0.frames.0.crop.zoom",
    ]);
  });
});
