import type { FrameOverlayPosition, FrameOverlayScrim, FrameOverlayStyle } from "@enmo/shared";

/*
 * The fixed geometry and timing of the EnmoReel composition: every reel is the 9:16 master size
 * at 30 fps, as FfmpegAssembler writes it, so an engine swap changes the motion, never the format.
 * Pure data (no React), shared by the composition, toReelProps and the API's RemotionAssembler.
 */

/** The composition's id in the Remotion bundle (Root.tsx registers it under this name). */
export const REEL_COMPOSITION_ID = "EnmoReel";

export const REEL_WIDTH = 1080;
export const REEL_HEIGHT = 1920;
export const REEL_FPS = 30;

/**
 * Margins kept free of text, as fractions of the reel's width (left, right) or height: the
 * full-screen safe zone of the Adapter's frames and the ffmpeg overlays (OVERLAY_SAFE_ZONES
 * .fullScreen in @enmo/providers imaging/adapt-overlay, VIDEO_SAFE_ZONE in video/ffmpeg-overlay).
 * Reels, Stories and TikTok draw their header over the top, the caption and buttons over the
 * bottom and the action rail down the right edge.
 */
export const REEL_SAFE_ZONE = { top: 0.12, right: 0.12, bottom: 0.2, left: 0.06 } as const;

export interface ReelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The part of the reel overlay text may cover, in whole pixels. */
export function reelSafeArea(): ReelRect {
  const left = Math.round(REEL_WIDTH * REEL_SAFE_ZONE.left);
  const right = Math.round(REEL_WIDTH * REEL_SAFE_ZONE.right);
  const top = Math.round(REEL_HEIGHT * REEL_SAFE_ZONE.top);
  const bottom = Math.round(REEL_HEIGHT * REEL_SAFE_ZONE.bottom);
  return { left, top, width: REEL_WIDTH - left - right, height: REEL_HEIGHT - top - bottom };
}

export interface ReelTextStyle {
  /** Which of the brand's typography tokens sets it. */
  font: "display" | "body";
  /** Pixel sizes on the 1080-wide reel, largest first: the largest that fits is used. */
  sizes: readonly number[];
  /** Line pitch as a multiple of the size. */
  lineHeight: number;
}

/** The type steps of the Adapter's frames and the ffmpeg overlays, so a reel reads like its cover. */
export const REEL_TEXT_STYLES: Readonly<Record<FrameOverlayStyle, ReelTextStyle>> = {
  headline: { font: "display", sizes: [104, 92, 80, 70, 60, 52, 44], lineHeight: 1.1 },
  body: { font: "body", sizes: [64, 56, 50, 44, 40, 36], lineHeight: 1.3 },
  caption: { font: "body", sizes: [40, 36, 32, 28, 26], lineHeight: 1.3 },
};

/** How much of the safe area's height a text block may take: a caption on the scene, not a poster. */
export const REEL_BLOCK_MAX_HEIGHT: Readonly<Record<FrameOverlayPosition, number>> = {
  top: 0.45,
  center: 0.6,
  bottom: 0.45,
};

/** The scrim's opacity under the text (the frames' and the ffmpeg overlays' strengths). */
export const REEL_SCRIM_OPACITY: Readonly<Record<FrameOverlayScrim, number>> = {
  none: 0,
  soft: 0.55,
  strong: 0.82,
};

/** ENMO's motion curve, cubic-bezier(.2,.8,.2,1): quick out of the gate, a long settle, no bounce. */
export const ENMO_EASE = [0.2, 0.8, 0.2, 1] as const;

/** The crossfade between two scenes (0.3 s), shortened for scenes too short to hold it. */
export const REEL_TRANSITION_FRAMES = 9;
/** The end card after the last scene (1.5 s) and the slide that brings it in (0.4 s). */
export const REEL_END_CARD_FRAMES = 45;
export const REEL_END_CARD_TRANSITION_FRAMES = 12;
/**
 * The longest reel an end card is added to: the script cap (COPY_LIMITS.scriptMaxSec), which is
 * also Instagram's Reels limit, so the card never pushes a reel past what a platform takes.
 */
export const REEL_END_CARD_MAX_TOTAL_SEC = 90;

/** The frame the poster is taken from (0.5 s in: the first overlay has settled). */
export const REEL_POSTER_FRAME = 15;

/** A still's slow push over its scene: from 1 to this scale, never back. */
export const REEL_KEN_BURNS_SCALE = 1.08;

/** Where the Remotion bundle is written, relative to the package root (scripts/build.ts). */
export const REEL_BUNDLE_DIR = "build";
