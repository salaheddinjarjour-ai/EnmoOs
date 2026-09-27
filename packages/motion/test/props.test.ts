import { DEFAULT_VISUAL_STYLE, type FrameOverlay } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { calculateReelMetadata } from "../src/metadata";
import {
  overlayType,
  parseReelProps,
  REEL_END_CARD_FRAMES,
  REEL_FPS,
  REEL_HEIGHT,
  REEL_SAFE_ZONE,
  REEL_WIDTH,
  reelDurationSec,
  reelMetadata,
  reelSafeArea,
  reelTimeline,
  ReelPropsError,
  SAMPLE_REEL_PROPS,
  sceneFrames,
  toReelProps,
  wordStagger,
  type ReelClipInput,
  type ReelProps,
  type ReelRequest,
} from "../src";

function clip(sceneIndex: number, overrides: Partial<ReelClipInput> = {}): ReelClipInput {
  return {
    sceneIndex,
    kind: "VIDEO",
    mimeType: "video/mp4",
    src: `http://127.0.0.1:9000/clip-${sceneIndex}.mp4`,
    durationSec: 2,
    renderedSec: 5,
    ...overrides,
  };
}

function overlay(sceneIndex: number, overrides: Partial<FrameOverlay> = {}) {
  return {
    sceneIndex,
    text: `Scene ${sceneIndex}`,
    position: "bottom" as const,
    align: "center" as const,
    style: "headline" as const,
    scrim: "soft" as const,
    ...overrides,
  };
}

function request(overrides: Partial<ReelRequest> = {}): ReelRequest {
  return {
    clips: [clip(0), clip(1), clip(2)],
    overlays: [overlay(0), overlay(1), overlay(2)],
    fonts: DEFAULT_VISUAL_STYLE.typography,
    palette: DEFAULT_VISUAL_STYLE.palette,
    brandName: "Café Noor",
    ...overrides,
  };
}

describe("sceneFrames", () => {
  it("rounds on the running total, so scenes start on their scripted frame", () => {
    expect(sceneFrames([2, 2, 2])).toEqual([60, 60, 60]);
    expect(sceneFrames([0.1, 0.2, 0.3])).toEqual([3, 6, 9]);
    // 1.02 s is 30.6 frames: 31, then 61 − 31 = 30, so the total stays 2.04 s ≈ 61 frames.
    expect(sceneFrames([1.02, 1.02])).toEqual([31, 30]);
    expect(sceneFrames([2.5, 2.5, 2.5])).toEqual([75, 75, 75]);
  });

  it("gives a scene too short for a frame one frame, and moves the rest back by it", () => {
    expect(sceneFrames([0.01, 1])).toEqual([1, 29]);
    expect(sceneFrames([0.01, 0.01, 0.01])).toEqual([1, 1, 1]);
  });

  it("follows the frame rate", () => {
    expect(sceneFrames([1, 0.5], 24)).toEqual([24, 12]);
  });
});

describe("toReelProps", () => {
  it("turns each clip into a scene in order, timed in frames", () => {
    const props = toReelProps(
      request({
        clips: [clip(2, { durationSec: 1.5 }), clip(0, { durationSec: 2.25 }), clip(1)],
        overlays: [],
      }),
    );
    expect(props.scenes.map((scene) => [scene.sceneIndex, scene.durationInFrames])).toEqual([
      [2, 45],
      [0, 68], // 3.75 s is frame 112.5 → 113; 113 − 45
      [1, 60],
    ]);
    expect(props.scenes.map((scene) => scene.src)).toEqual([
      "http://127.0.0.1:9000/clip-2.mp4",
      "http://127.0.0.1:9000/clip-0.mp4",
      "http://127.0.0.1:9000/clip-1.mp4",
    ]);
  });

  it("tells stills from footage and counts only whole frames of footage", () => {
    const props = toReelProps(
      request({
        clips: [
          clip(0, { kind: "IMAGE", mimeType: "image/png", renderedSec: null }),
          // MockProvider's "video" is a poster PNG: a still, whatever its kind.
          clip(1, { kind: "VIDEO", mimeType: "image/png", renderedSec: 4 }),
          clip(2, { renderedSec: 1.99 }),
          clip(3, { renderedSec: null }),
          clip(4, { renderedSec: 0 }),
          clip(5, { mimeType: null, renderedSec: 2 }),
        ],
        overlays: [],
      }),
    );
    expect(props.scenes.map((scene) => [scene.kind, scene.clipFrames])).toEqual([
      ["IMAGE", null],
      ["IMAGE", null],
      ["VIDEO", 59],
      ["VIDEO", null],
      ["VIDEO", null],
      ["VIDEO", 60],
    ]);
  });

  it("sets each overlay over its own scene, the first clip of it, and drops strays", () => {
    const caption = overlay(1, { text: "Second words", style: "caption", scrim: "none" });
    const props = toReelProps(
      request({
        clips: [clip(0), clip(1), clip(1), clip(2)],
        overlays: [overlay(2), caption, overlay(0), overlay(9), overlay(1, { text: "Also 1" })],
      }),
    );
    const texts = props.scenes.map((scene) => scene.overlays.map((entry) => entry.text));
    expect(texts).toEqual([["Scene 0"], ["Second words", "Also 1"], [], ["Scene 2"]]);
    expect(props.scenes[1]!.overlays[0]).toEqual({
      text: "Second words",
      position: "bottom",
      align: "center",
      style: "caption",
      scrim: "none",
    });
  });

  it("carries the client's palette and fonts", () => {
    const palette = {
      primary: "#112233",
      secondary: "#445566",
      accent: "#E0B060",
      background: "#0A0B0C",
      text: "#FAFAFA",
    };
    const fonts = { display: "JETBRAINS_MONO" as const, body: "SPACE_GROTESK" as const };
    const props = toReelProps(request({ palette, fonts }));
    expect(props.palette).toEqual(palette);
    expect(props.fonts).toEqual(fonts);
  });

  it("closes on the brand's name, unless there is none, it is turned off or the reel is full", () => {
    expect(toReelProps(request()).endCard).toEqual({ name: "Café Noor" });
    expect(toReelProps(request({ brandName: "  Noor  " })).endCard).toEqual({ name: "Noor" });
    expect(toReelProps(request({ brandName: "   " })).endCard).toBeNull();
    expect(toReelProps(request({ brandName: null })).endCard).toBeNull();
    expect(toReelProps(request(), { endCard: false }).endCard).toBeNull();
    // 88.5 s of scenes plus the 1.5 s card is 90 s: it fits; 88.6 s doesn't.
    const fits = request({ clips: [clip(0, { durationSec: 88.5 })] });
    expect(toReelProps(fits).endCard).not.toBeNull();
    const full = request({ clips: [clip(0, { durationSec: 88.6 })] });
    expect(toReelProps(full).endCard).toBeNull();
    const long = toReelProps(request({ brandName: "N".repeat(120) }));
    expect(long.endCard?.name).toHaveLength(80);
  });

  it("refuses what can't make a reel", () => {
    expect(() => toReelProps(request({ clips: [] }))).toThrow(ReelPropsError);
    expect(() => toReelProps(request({ clips: [clip(0, { durationSec: 0 })] }))).toThrow(
      "The clip of scene 0 has no length (0s)",
    );
    expect(() => toReelProps(request({ clips: [clip(0, { durationSec: Number.NaN })] }))).toThrow(
      ReelPropsError,
    );
    expect(() =>
      toReelProps(request({ clips: [clip(0, { src: "javascript:alert(1)" })] })),
    ).toThrow(/scenes\.0\.src/);
    const palette = { ...DEFAULT_VISUAL_STYLE.palette, text: "white" };
    expect(() => toReelProps(request({ palette }))).toThrow(/palette\.text/);
    const long = overlay(0, { text: "x".repeat(91) });
    expect(() => toReelProps(request({ overlays: [long] }))).toThrow(
      /scenes\.0\.overlays\.0\.text/,
    );
  });
});

describe("parseReelProps", () => {
  it("accepts the sample and names what is wrong with anything else", () => {
    expect(parseReelProps(SAMPLE_REEL_PROPS)).toEqual(SAMPLE_REEL_PROPS);
    expect(() => parseReelProps({ ...SAMPLE_REEL_PROPS, scenes: [] })).toThrow(
      /^Invalid reel props: scenes:/,
    );
    expect(() => parseReelProps(null)).toThrow(ReelPropsError);
  });
});

describe("reelTimeline", () => {
  function props(frames: number[], endCard: boolean): ReelProps {
    return {
      ...SAMPLE_REEL_PROPS,
      scenes: frames.map((durationInFrames, sceneIndex) => ({
        ...SAMPLE_REEL_PROPS.scenes[0]!,
        sceneIndex,
        durationInFrames,
      })),
      endCard: endCard ? { name: "Noor" } : null,
    };
  }

  it("starts every scene on its scripted frame and runs as long as the scenes plus the card", () => {
    const timeline = reelTimeline(props([60, 45, 90], true));
    expect(timeline.sceneTransitionFrames).toBe(9);
    expect(timeline.scenes).toEqual([
      { from: 0, durationInFrames: 60, sequenceFrames: 69, transitionInFrames: 0 },
      { from: 60, durationInFrames: 45, sequenceFrames: 54, transitionInFrames: 9 },
      { from: 105, durationInFrames: 90, sequenceFrames: 102, transitionInFrames: 9 },
    ]);
    expect(timeline.endCard).toEqual({
      from: 195,
      durationInFrames: REEL_END_CARD_FRAMES,
      transitionInFrames: 12,
    });
    expect(timeline.durationInFrames).toBe(195 + REEL_END_CARD_FRAMES);
    // The sequences overlap by their transitions: they add up to the same length.
    const sequences = timeline.scenes.reduce((sum, scene) => sum + scene.sequenceFrames, 0);
    expect(sequences + REEL_END_CARD_FRAMES - 9 - 9 - 12).toBe(timeline.durationInFrames);
  });

  it("shortens the transitions to half the shortest scene, and cuts a one-frame scene", () => {
    expect(reelTimeline(props([60, 10, 60], false)).sceneTransitionFrames).toBe(5);
    expect(reelTimeline(props([60, 1, 60], false)).sceneTransitionFrames).toBe(0);
    const single = reelTimeline(props([48], true));
    expect(single.sceneTransitionFrames).toBe(0);
    expect(single.scenes[0]).toEqual({
      from: 0,
      durationInFrames: 48,
      sequenceFrames: 60,
      transitionInFrames: 0,
    });
    expect(reelTimeline(props([10], true)).endCard?.transitionInFrames).toBe(5);
    const bare = reelTimeline(props([30, 30], false));
    expect(bare.endCard).toBeNull();
    expect(bare.durationInFrames).toBe(60);
    expect(bare.scenes[1]!.sequenceFrames).toBe(30);
  });
});

describe("reelMetadata", () => {
  it("is always 1080×1920 at 30 fps, as long as the timeline", () => {
    const props = toReelProps(request());
    expect(reelMetadata(props)).toEqual({
      durationInFrames: 180 + REEL_END_CARD_FRAMES,
      fps: REEL_FPS,
      width: REEL_WIDTH,
      height: REEL_HEIGHT,
    });
    expect(reelDurationSec(props)).toBe(7.5);
  });

  it("validates the props before sizing the composition", async () => {
    const options = {
      defaultProps: SAMPLE_REEL_PROPS,
      props: SAMPLE_REEL_PROPS,
      abortSignal: new AbortController().signal,
      compositionId: "EnmoReel",
      isRendering: true,
    };
    await expect(Promise.resolve(calculateReelMetadata(options))).resolves.toMatchObject({
      durationInFrames: 120 + REEL_END_CARD_FRAMES,
      fps: 30,
      width: 1080,
      height: 1920,
      props: SAMPLE_REEL_PROPS,
      defaultCodec: "h264",
    });
    const broken = { ...SAMPLE_REEL_PROPS, fonts: { display: "COMIC_SANS", body: "INTER" } };
    expect(() =>
      calculateReelMetadata({ ...options, props: broken as unknown as ReelProps }),
    ).toThrow(/fonts\.display/);
  });
});

describe("overlay layout", () => {
  it("keeps text inside the 9:16 safe zone: top 12%, bottom 20%, right 12% clear", () => {
    expect(REEL_SAFE_ZONE).toEqual({ top: 0.12, right: 0.12, bottom: 0.2, left: 0.06 });
    expect(reelSafeArea()).toEqual({ left: 65, top: 230, width: 885, height: 1306 });
  });

  it("sets short words at their style's largest step and long ones smaller", () => {
    const fonts = DEFAULT_VISUAL_STYLE.typography;
    const short = overlayType(
      { text: "Iftar, iced.", style: "headline", position: "bottom" },
      fonts,
    );
    expect(short).toEqual({ font: "SPACE_GROTESK", fontSize: 104, lineHeight: 1.1 });
    const long = overlayType(
      {
        text: "Cold brew for the long evenings, poured over hand-cut ice at every branch tonight",
        style: "headline",
        position: "bottom",
      },
      fonts,
    );
    expect(long.fontSize).toBeLessThan(104);
    expect(long.fontSize).toBeGreaterThanOrEqual(44);
    expect(overlayType({ text: "Hi", style: "caption", position: "top" }, fonts)).toEqual({
      font: "INTER",
      fontSize: 40,
      lineHeight: 1.3,
    });
    // A word too wide for the largest step shrinks it even on one line.
    const word = overlayType(
      { text: "Supercalifragilistic", style: "headline", position: "center" },
      fonts,
    );
    expect(word.fontSize).toBeLessThan(104);
  });

  it("reveals a caption's words within the first half of its scene", () => {
    expect(wordStagger(1, 60)).toBe(0);
    expect(wordStagger(5, 90)).toBe(4);
    expect(wordStagger(16, 60)).toBe(2);
    expect(wordStagger(40, 20)).toBe(1);
  });
});
