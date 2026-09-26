import {
  ADAPTER_LIMITS,
  COPY_SHAPE_BY_POST_TYPE,
  adapterMasterAt,
  adapterMasterKinds,
  type AdapterFrame,
  type AdapterInput,
  type AdapterMaster,
  type AdapterOutput,
  type FrameCrop,
  type FrameOverlay,
  type FrameOverlayStyle,
  type VariantFormat,
} from "@enmo/shared";
import { clip } from "./text";

/*
 * MockLlm's ADAPTER.adapt fixture: the plan a careful Adapter makes without seeing the pixels.
 * Every frame comes from its own scene's or slide's master, crops centre a little above the middle
 * (where the Visual Director keeps the subject), feed crops ask for a slightly tighter zoom (a
 * 1080-wide master has no pixels to spare, so the renderer holds them at 1), and the copy's words
 * go on their frames in the brand's overlay placement. Feedback strengthens the scrim.
 */

const FOCUS_X = 0.5;
const FOCUS_Y = 0.42;
const ZOOM: Readonly<Record<VariantFormat, number>> = {
  VERTICAL_9_16: 1,
  PORTRAIT_4_5: 1.05,
  SQUARE_1_1: 1.1,
};

/** The same post's variants, however often they are planned (revisions included). */
export function adapterSubject(input: AdapterInput): unknown {
  return {
    clientId: input.brand.clientId,
    post: [input.post.ref, input.post.type, input.post.targetDate],
  };
}

function overlayWords(input: AdapterInput, position: number): string | null {
  const { copy } = input;
  switch (COPY_SHAPE_BY_POST_TYPE[input.post.type]) {
    case "script":
      return copy.scenes?.[position]?.overlayText ?? null;
    case "slides": {
      const slide = copy.slides?.[position];
      return slide ? slide.headline.trim() || slide.body : null;
    }
    case "onScreenText":
      return copy.onScreenText;
  }
}

function overlayStyle(input: AdapterInput): FrameOverlayStyle {
  return COPY_SHAPE_BY_POST_TYPE[input.post.type] === "script" ? "body" : "headline";
}

function overlayFor(input: AdapterInput, position: number): FrameOverlay | null {
  const words = overlayWords(input, position)?.trim();
  if (!words) return null;
  const { overlay } = input.brand.visualStyle;
  return {
    text: clip(words, ADAPTER_LIMITS.overlayTextMaxChars),
    position:
      overlay.position === "TOP" ? "top" : overlay.position === "CENTER" ? "center" : "bottom",
    align: "center",
    style: overlayStyle(input),
    scrim: input.feedback !== null ? "strong" : overlay.scrim ? "soft" : "none",
  };
}

function sourceFor(input: AdapterInput, position: number): AdapterMaster {
  const kinds = adapterMasterKinds(input.post.type);
  return (
    adapterMasterAt(input, position) ??
    input.masters.find((master) => kinds.includes(master.kind)) ??
    input.masters[0]!
  );
}

function crop(format: VariantFormat): FrameCrop {
  return { focusX: FOCUS_X, focusY: FOCUS_Y, zoom: ZOOM[format] };
}

export function mockAdapt(input: AdapterInput): AdapterOutput {
  return {
    variants: input.targets.map((target) => ({
      platform: target.platform,
      format: target.format,
      frames: Array.from({ length: target.frameCount }, (_, position): AdapterFrame => ({
        position,
        sourceAssetId: sourceFor(input, position).assetId,
        crop: crop(target.format),
        overlay: overlayFor(input, position),
      })),
    })),
  };
}

/** The plan with a banned word in its first overlay; null when the brand bans nothing. */
export function mockAdaptWithBannedWord(input: AdapterInput): AdapterOutput | null {
  const term = input.brand.bannedWords.map((word) => word.trim().replace(/^#+/, "")).find(Boolean);
  if (!term) return null;
  const plan = mockAdapt(input);
  const frame = plan.variants[0]?.frames[0];
  if (!frame) return null;
  const words = frame.overlay?.text ?? "";
  const text =
    `${clip(words, ADAPTER_LIMITS.overlayTextMaxChars - term.length - 1)} ${term}`.trim();
  const layout = frame.overlay ?? {
    position: "bottom",
    align: "center",
    style: overlayStyle(input),
    scrim: "soft",
  };
  frame.overlay = { ...layout, text };
  return plan;
}
