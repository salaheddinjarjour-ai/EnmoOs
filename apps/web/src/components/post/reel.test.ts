import { toReelProps } from "@enmo/motion/props";
import {
  DEFAULT_VISUAL_STYLE,
  type AssetThumbDto,
  type FrameOverlay,
  type VariantFrameDto,
  type VisualStyleTokens,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { reelRequestOf } from "./reel";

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
