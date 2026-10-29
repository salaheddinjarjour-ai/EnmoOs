import { designedTimeline, toDesignedProps, toReelProps } from "@enmo/motion/props";
import {
  DEFAULT_VISUAL_STYLE,
  type AssetThumbDto,
  type CompositionSpec,
  type FrameOverlay,
  type VariantDesignDto,
  type VariantFrameDto,
  type VisualStyleTokens,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { CAPTION_FONT_URL, designedRequestOf, playerCompositionOf, reelRequestOf } from "./reel";

const OVERLAY: FrameOverlay = {
  text: "Saffron, folded in",
  position: "bottom",
  align: "left",
  style: "body",
  scrim: "soft",
};

function frame(position: number, overrides: Partial<VariantFrameDto> = {}): VariantFrameDto {
  return {
    assetId: `frame-${position}`,
    position,
    status: "READY",
    sourceAssetId: `master-${position}`,
    url: `https://files.test/frame-${position}.jpg`,
    width: 1080,
    height: 1920,
    mimeType: "image/jpeg",
    overlay: { ...OVERLAY, text: `Scene ${position + 1}` },
    ...overrides,
  };
}

function master(id: string, overrides: Partial<AssetThumbDto> = {}): AssetThumbDto {
  return {
    id,
    kind: "VIDEO",
    status: "READY",
    version: 1,
    shotId: "s1",
    sceneIndex: 0,
    slideIndex: null,
    url: `https://files.test/${id}.mp4`,
    posterUrl: `https://files.test/${id}-poster.jpg`,
    mimeType: "video/mp4",
    width: 1080,
    height: 1920,
    durationSec: 5,
    ...overrides,
  };
}

const SCENES = [
  { startSec: 0, durationSec: 2.5 },
  { startSec: 2.5, durationSec: 3 },
];

describe("reelRequestOf", () => {
  it("plays each scene's master for its scripted length, with the frame's words and the brand", () => {
    const style: VisualStyleTokens = {
      ...DEFAULT_VISUAL_STYLE,
      palette: { ...DEFAULT_VISUAL_STYLE.palette, accent: "#E0B060" },
      typography: { display: "JETBRAINS_MONO", body: "INTER" },
    };
    const masters = [
      master("master-1"),
      // MockProvider's "video": a poster PNG, so a still.
      master("master-0", {
        kind: "IMAGE",
        url: "https://files.test/master-0.png",
        posterUrl: null,
        mimeType: "image/png",
        durationSec: null,
      }),
    ];
    const request = reelRequestOf(
      { frames: [frame(0), frame(1, { overlay: null })] },
      masters,
      SCENES,
      style,
      "Qahwa Co",
    );
    expect(request).toEqual({
      clips: [
        {
          sceneIndex: 0,
          kind: "IMAGE",
          mimeType: null,
          src: "https://files.test/master-0.png",
          durationSec: 2.5,
          renderedSec: null,
        },
        {
          sceneIndex: 1,
          kind: "VIDEO",
          mimeType: "video/mp4",
          src: "https://files.test/master-1.mp4",
          durationSec: 3,
          renderedSec: 5,
        },
      ],
      overlays: [{ ...OVERLAY, text: "Scene 1", sceneIndex: 0 }],
      fonts: style.typography,
      palette: style.palette,
      brandName: "Qahwa Co",
    });
    // What the Player then plays: the composition's own props.
    const props = toReelProps(request!);
    expect(props.scenes.map((scene) => [scene.kind, scene.durationInFrames])).toEqual([
      ["IMAGE", 75],
      ["VIDEO", 90],
    ]);
    expect(props.endCard).toEqual({ name: "Qahwa Co" });
  });

  it("falls back to the take's length and the default style, and closes on no name", () => {
    const request = reelRequestOf({ frames: [frame(0)] }, [master("master-0")], null);
    expect(request).toMatchObject({
      clips: [{ durationSec: 5, kind: "VIDEO" }],
      fonts: DEFAULT_VISUAL_STYLE.typography,
      palette: DEFAULT_VISUAL_STYLE.palette,
      brandName: null,
    });
  });

  it("is null while any scene has nothing to show or no length", () => {
    const frames = { frames: [frame(0), frame(1)] };
    expect(reelRequestOf({ frames: [] }, [], SCENES)).toBeNull();
    expect(reelRequestOf(frames, [master("master-0")], SCENES)).toBeNull();
    const rendering = master("master-1", { status: "RENDERING" });
    expect(reelRequestOf(frames, [master("master-0"), rendering], SCENES)).toBeNull();
    const untimed = master("master-0", { durationSec: null });
    expect(reelRequestOf({ frames: [frame(0)] }, [untimed], null)).toBeNull();
  });
});

/** A two-scene design: one card each, the words from the copy, a punch cut-in, the pulse bed. */
const SPEC: CompositionSpec = {
  scenes: [
    {
      sceneIndex: 0,
      treatment: "push",
      cutIn: "cut",
      cards: [
        {
          startSec: 0.2,
          endSec: 2.2,
          lines: [
            {
              text: "Iftar's done",
              size: "large",
              emphasis: [
                { wordIndex: 0, kind: "key", tone: "accent", icon: "none", kashidaSplit: 0 },
              ],
            },
          ],
          anim: "type",
          placement: "lower",
          stroke: "underline",
          strokeTone: "accent",
          punch: "hard",
          plate: false,
        },
      ],
      cutaway: { kind: "none", title: "", items: [] },
    },
    {
      sceneIndex: 1,
      treatment: "hold",
      cutIn: "punch",
      cards: [
        {
          startSec: 0.3,
          endSec: 2.6,
          lines: [{ text: "Now the cold brew", size: "large", emphasis: [] }],
          anim: "rise",
          placement: "lower",
          stroke: "none",
          strokeTone: "text",
          punch: "none",
          plate: false,
        },
      ],
      cutaway: { kind: "none", title: "", items: [] },
    },
  ],
  music: { bed: "pulse" },
  endCard: { headline: "Order on the app", line: "Qahwa Co", contact: "", theme: "dark" },
  notes: "Two ideas, one per scene; the hit lands on the ask.",
};

function design(overrides: Partial<VariantDesignDto> = {}): VariantDesignDto {
  return {
    spec: SPEC,
    musicUrl: "https://files.test/motion/music/pulse.m4a",
    review: null,
    iterations: 1,
    ...overrides,
  };
}

describe("designedRequestOf", () => {
  const masters = [
    master("master-0", {
      kind: "IMAGE",
      url: "https://files.test/m0.png",
      posterUrl: null,
      mimeType: "image/png",
      durationSec: null,
    }),
    master("master-1"),
  ];
  const variant = { frames: [frame(0), frame(1)], design: design() };

  it("plays the clips under the variant's spec, with its music and the caption face", () => {
    const request = designedRequestOf(variant, masters, SCENES, null, "Qahwa Co");
    expect(request).toMatchObject({
      spec: SPEC,
      brandName: "Qahwa Co",
      musicSrc: "https://files.test/motion/music/pulse.m4a",
      captionFontUrl: CAPTION_FONT_URL,
      fonts: DEFAULT_VISUAL_STYLE.typography,
    });
    expect(request!.clips.map((clip) => [clip.kind, clip.durationSec])).toEqual([
      ["IMAGE", 2.5],
      ["VIDEO", 3],
    ]);
    // What the Player then plays: the designed composition's props, the hit on the end card.
    const props = toDesignedProps(request!);
    const timeline = designedTimeline(props);
    expect(timeline.scenes.map((scene) => scene.durationInFrames)).toEqual([75, 90]);
    expect(timeline.hitFrame).toBe(165);
    expect(timeline.endCard.from).toBe(165);
  });

  it("is null without a design, or while a scene has nothing to show", () => {
    expect(designedRequestOf({ frames: variant.frames, design: null }, masters, SCENES)).toBeNull();
    expect(designedRequestOf(variant, [masters[0]!], SCENES)).toBeNull();
    expect(designedRequestOf({ frames: [], design: design() }, masters, SCENES)).toBeNull();
  });

  it("names the brand ENMO when the client has no name, and plays silence without a bed", () => {
    const request = designedRequestOf(
      { ...variant, design: design({ musicUrl: null }) },
      masters,
      SCENES,
      null,
      "  ",
    );
    expect(request).toMatchObject({ brandName: "ENMO", musicSrc: null });
  });
});

describe("playerCompositionOf", () => {
  it("picks the designed composition once the variant has a design, else the reel", () => {
    const masters = [master("master-0")];
    const designed = playerCompositionOf({ frames: [frame(0)], design: design() }, masters, null);
    expect(designed?.kind).toBe("designed");
    const reel = playerCompositionOf({ frames: [frame(0)], design: null }, masters, null);
    expect(reel?.kind).toBe("reel");
    expect(playerCompositionOf({ frames: [], design: null }, masters, null)).toBeNull();
  });
});
