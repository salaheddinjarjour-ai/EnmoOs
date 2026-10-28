import { BrandFont, FrameOverlay, HexColor, type AssetKind } from "@enmo/shared";
import { z } from "zod";
import {
  REEL_END_CARD_FRAMES,
  REEL_END_CARD_MAX_TOTAL_SEC,
  REEL_FPS,
  REEL_HEIGHT,
  REEL_WIDTH,
} from "./constants";
import { reelTimeline } from "./timeline";

/*
 * The EnmoReel composition's input props (validated by ReelProps, zod 4 like the rest of the repo;
 * Remotion 4.0.529 takes zod 4 schemas for <Composition schema>, and the composition parses its
 * props again in calculateMetadata, since Remotion only uses the schema in the Studio), and
 * toReelProps, which maps a VideoAssembleRequest-like input (scene clips in seconds, one overlay
 * per scene, the client's palette and fonts) onto them: seconds become frames, stills and footage
 * are told apart, overlays go to their scenes and the end card is added when it fits.
 *
 * Pure (zod and @enmo/shared only, no React), so the API's RemotionAssembler and the web app both
 * import it without pulling Remotion in: `@enmo/motion/props`.
 */

/** More scenes than any script has (COPY_LIMITS.scenesMax is 12). */
export const REEL_SCENES_MAX = 24;
export const REEL_OVERLAYS_PER_SCENE_MAX = 4;
export const REEL_END_CARD_NAME_MAX = 80;

/** Media the browser loads: http(s), a same-origin path, or an inline image (samples). */
export const MediaSrc = z
  .string()
  .min(1)
  .regex(/^(https?:\/\/|\/|data:image\/)/, "Expected an http(s) URL, a path or a data:image URL");

export const ReelSceneKind = z.enum(["VIDEO", "IMAGE"]);
export type ReelSceneKind = z.infer<typeof ReelSceneKind>;

export const ReelScene = z.object({
  /** The script scene it plays (Scene.index); scenes play in array order. */
  sceneIndex: z.int().nonnegative(),
  /** VIDEO plays the clip; IMAGE holds a still with a slow push (Ken Burns). */
  kind: ReelSceneKind,
  src: MediaSrc,
  /** How long the scene runs. */
  durationInFrames: z.int().positive(),
  /** How many frames of footage a VIDEO has, when known: a shorter clip holds its last frame. */
  clipFrames: z.int().positive().nullable(),
  /** The words set over the scene while it plays (the variant frame's overlay). */
  overlays: z.array(FrameOverlay).max(REEL_OVERLAYS_PER_SCENE_MAX),
});
export type ReelScene = z.infer<typeof ReelScene>;

export const ReelPalette = z.object({
  primary: HexColor,
  secondary: HexColor,
  accent: HexColor,
  background: HexColor,
  text: HexColor,
});
export type ReelPalette = z.infer<typeof ReelPalette>;

export const ReelFonts = z.object({ display: BrandFont, body: BrandFont });
export type ReelFonts = z.infer<typeof ReelFonts>;

export const ReelEndCard = z.object({
  /** The client's name, set as a wordmark on the closing card. */
  name: z.string().trim().min(1).max(REEL_END_CARD_NAME_MAX),
});
export type ReelEndCard = z.infer<typeof ReelEndCard>;

export const ReelProps = z.object({
  scenes: z.array(ReelScene).min(1).max(REEL_SCENES_MAX),
  palette: ReelPalette,
  fonts: ReelFonts,
  /** The closing card after the last scene; null for none. */
  endCard: ReelEndCard.nullable(),
});
export type ReelProps = z.infer<typeof ReelProps>;

/** Props that don't describe a reel: bad input, which no retry fixes. */
export class ReelPropsError extends Error {
  override readonly name = "ReelPropsError";
}

/** `props` as ReelProps, or a ReelPropsError naming what is wrong. */
export function parseReelProps(props: unknown): ReelProps {
  const parsed = ReelProps.safeParse(props);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "props"}: ${issue.message}`);
  throw new ReelPropsError(`Invalid reel props: ${issues.join("; ")}`);
}

/* ─── From a VideoAssembleRequest ─────────────────────────────────────────────────────────────── */

/** One scene's footage, as VideoClip in @enmo/providers has it plus where the browser loads it. */
export interface ReelClipInput {
  sceneIndex: number;
  /** IMAGE (or an image/* file) is a still; VIDEO is footage. */
  kind: AssetKind;
  mimeType?: string | null;
  /** The URL the renderer's browser (or the web Player) loads the file from. */
  src: string;
  /** The scene's length: footage is cut to it, a still held for it. */
  durationSec: number;
  /** How long the footage itself runs, when known; a shorter clip holds its last frame. */
  renderedSec?: number | null;
}

/** A scene's overlay (VideoOverlay in @enmo/providers). */
export type ReelOverlayInput = FrameOverlay & { sceneIndex: number };

/** What toReelProps reads: a VideoAssembleRequest whose clips carry a loadable `src`. */
export interface ReelRequest {
  /** In scene order; at least one. */
  clips: readonly ReelClipInput[];
  overlays: readonly ReelOverlayInput[];
  fonts: ReelFonts;
  palette: ReelPalette;
  /** The client's name for the end card; none without it. */
  brandName?: string | null;
}

export interface ReelPropsOptions {
  /** false leaves the end card out even with a brandName. Default true. */
  endCard?: boolean;
}

/**
 * Seconds to whole frames per scene, rounded on the running total so every scene starts on the
 * frame nearest its scripted start and the reel is as long as the script (0.1 + 0.2 + 0.3 s is
 * 3 + 6 + 9 frames, 1.02 + 1.02 s is 31 + 30). A scene too short for one frame still gets one,
 * and pushes the rest back by it.
 */
export function sceneFrames(durationsSec: readonly number[], fps: number = REEL_FPS): number[] {
  const frames: number[] = [];
  let totalSec = 0;
  let boundary = 0;
  for (const seconds of durationsSec) {
    totalSec += seconds;
    const next = Math.max(boundary + 1, Math.round(totalSec * fps));
    frames.push(next - boundary);
    boundary = next;
  }
  return frames;
}

function isStill(clip: ReelClipInput): boolean {
  return clip.kind === "IMAGE" || (clip.mimeType?.startsWith("image/") ?? false);
}

/** Whole frames of footage in `renderedSec` (never rounded up: the last frame must exist). */
function footageFrames(renderedSec: number | null | undefined, fps: number): number | null {
  if (renderedSec === null || renderedSec === undefined) return null;
  if (!Number.isFinite(renderedSec) || renderedSec <= 0) return null;
  return Math.max(1, Math.floor(renderedSec * fps + 1e-6));
}

/**
 * The EnmoReel props for `request`: one scene per clip in order, timed in frames (sceneFrames),
 * each with the overlays of its scene (an overlay goes to the first clip of its sceneIndex; one
 * for a scene without a clip is dropped, as FfmpegAssembler does), the palette and fonts, and an
 * end card with the brand's name unless the reel would then run past
 * REEL_END_CARD_MAX_TOTAL_SEC. Throws ReelPropsError for input that can't make a reel.
 */
export function toReelProps(request: ReelRequest, options: ReelPropsOptions = {}): ReelProps {
  if (request.clips.length === 0) {
    throw new ReelPropsError("A reel needs at least one clip");
  }
  for (const clip of request.clips) {
    if (!Number.isFinite(clip.durationSec) || clip.durationSec <= 0) {
      throw new ReelPropsError(
        `The clip of scene ${clip.sceneIndex} has no length (${clip.durationSec}s)`,
      );
    }
  }

  const frames = sceneFrames(request.clips.map((clip) => clip.durationSec));
  const firstOfScene = new Map<number, number>();
  request.clips.forEach((clip, position) => {
    if (!firstOfScene.has(clip.sceneIndex)) firstOfScene.set(clip.sceneIndex, position);
  });
  const overlays = request.clips.map((): FrameOverlay[] => []);
  for (const { sceneIndex, ...overlay } of request.overlays) {
    const position = firstOfScene.get(sceneIndex);
    if (position !== undefined) overlays[position]!.push(overlay);
  }

  const scenes = request.clips.map((clip, position) => {
    const still = isStill(clip);
    return {
      sceneIndex: clip.sceneIndex,
      kind: still ? ("IMAGE" as const) : ("VIDEO" as const),
      src: clip.src,
      durationInFrames: frames[position]!,
      clipFrames: still ? null : footageFrames(clip.renderedSec, REEL_FPS),
      overlays: overlays[position]!,
    };
  });

  const scenesFrames = frames.reduce((sum, count) => sum + count, 0);
  const name = request.brandName?.trim().slice(0, REEL_END_CARD_NAME_MAX).trim() ?? "";
  const endCardFits =
    (scenesFrames + REEL_END_CARD_FRAMES) / REEL_FPS <= REEL_END_CARD_MAX_TOTAL_SEC;
  const endCard = options.endCard !== false && name && endCardFits ? { name } : null;

  return parseReelProps({
    scenes,
    palette: { ...request.palette },
    fonts: { display: request.fonts.display, body: request.fonts.body },
    endCard,
  });
}

/* ─── Metadata ───────────────────────────────────────────────────────────────────────────────── */

export interface ReelMetadata {
  durationInFrames: number;
  fps: number;
  width: number;
  height: number;
}

/** The composition's size, frame rate and length for `props` (calculateMetadata and the Player). */
export function reelMetadata(props: ReelProps): ReelMetadata {
  return {
    durationInFrames: reelTimeline(props).durationInFrames,
    fps: REEL_FPS,
    width: REEL_WIDTH,
    height: REEL_HEIGHT,
  };
}

/** How long the reel runs, in seconds. */
export function reelDurationSec(props: ReelProps): number {
  return reelTimeline(props).durationInFrames / REEL_FPS;
}
