import type { FrameOverlayAlign } from "@enmo/shared";
import { extensionForMimeType, mimeTypeForKey } from "../storage/keys";
import {
  LINE_SHADOW,
  VIDEO_FPS,
  VIDEO_SIZE,
  layoutVideoOverlay,
  type OverlayLayout,
  type OverlayLineImage,
  type TextMeasure,
} from "./ffmpeg-overlay";
import { VideoAssemblyError, type VideoAssembleRequest, type VideoClip } from "./types";

/*
 * The ffmpeg invocation behind FfmpegAssembler (DESIGN §F "Adapter formats"), as pure data so it
 * can be checked without the binary. ffmpeg runs with the scratch directory as its working
 * directory and every file in it has a plain generated name, so no path ever needs filtergraph
 * escaping, and overlay words never reach ffmpeg at all: each line is set beforehand as a PNG
 * (renderOverlayLine) and the graph only lays the PNGs on. The graph, per clip in scene order:
 * fps 30, scaled to fit 1080×1920 and padded with the brand's ground colour, held on its last
 * frame and trimmed so it lasts exactly its scene; then concat, a scrim band and one overlay per
 * line while its scene plays. Out comes H.264 High yuv420p at 30 fps with a silent AAC track and
 * the moov atom up front.
 */

/** The assembled video and its poster, in the scratch directory. */
export const OUTPUT_VIDEO = "video.mp4";
export const OUTPUT_POSTER = "poster.png";

/** ffmpeg's own chatter is kept to errors, which end up in a failed assembly's message. */
export const COMMON_ARGS = ["-hide_banner", "-nostdin", "-loglevel", "error", "-y"] as const;

/*
 * Threads. Left alone, ffmpeg starts decoder, filter and encoder threads for every CPU it sees: a
 * 6-second three-scene reel ran 173 threads and peaked at 1.1 GB on a 16-CPU host. A host that
 * caps a web app's processes and memory (Hostinger) can refuse the threads or kill the run, so
 * every decoder and encoder gets two threads and every filtergraph one, whatever the CPU count
 * (the same reel: 30 threads, 520 MB).
 */

/** Before each `-i`: the input's decoder. */
export const INPUT_THREAD_ARGS = ["-threads", "2"] as const;
/** With each output: its encoders and its filtergraphs (-filter_threads is global). */
export const OUTPUT_THREAD_ARGS = ["-threads", "2", "-filter_threads", "1"] as const;

export const ENCODE_ARGS = [
  "-c:v",
  "libx264",
  "-profile:v",
  "high",
  "-pix_fmt",
  "yuv420p",
  "-preset",
  "medium",
  "-crf",
  "20",
  "-r",
  String(VIDEO_FPS),
  "-g",
  String(VIDEO_FPS * 2),
  "-c:a",
  "aac",
  "-b:a",
  "128k",
  "-ar",
  "48000",
  "-ac",
  "2",
  "-movflags",
  "+faststart",
  "-map_metadata",
  "-1",
  ...OUTPUT_THREAD_ARGS,
] as const;

export interface ScratchClip {
  /** File name in the scratch directory. */
  name: string;
  clip: VideoClip;
  /** A still image, looped for the scene, rather than footage. */
  still: boolean;
}

/** An overlay line, set as a PNG under `name` before ffmpeg runs. */
export interface ScratchLine extends OverlayLineImage {
  name: string;
}

export interface AssemblyPlan {
  /** ffmpeg's arguments for the assembly (run with the scratch directory as cwd). */
  args: string[];
  /** ffmpeg's arguments for the poster, the assembled video's first frame. */
  posterArgs: string[];
  /** What the scratch directory must hold before ffmpeg runs. */
  clips: readonly ScratchClip[];
  lines: readonly ScratchLine[];
  /** The video's length: the scenes' durations summed. */
  durationSec: number;
}

/** Seconds as ffmpeg reads them, to the millisecond. */
export function seconds(value: number): string {
  return (Math.round(value * 1000) / 1000).toFixed(3);
}

/** A palette colour, refused unless it is #RRGGBB (it reaches the graph and Pango markup). */
function checkedColour(hex: string): string {
  if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new VideoAssemblyError(`Not a #RRGGBB colour: ${hex}`, { retryable: false });
  }
  return hex;
}

/** "#1A2B3C" → "0x1A2B3C", ffmpeg's colour syntax; anything else is refused. */
export function ffmpegColour(hex: string, opacity?: number): string {
  const colour = `0x${checkedColour(hex).slice(1).toUpperCase()}`;
  return opacity === undefined ? colour : `${colour}@${opacity}`;
}

function isStill(clip: VideoClip, mimeType: string): boolean {
  return clip.kind === "IMAGE" || mimeType.startsWith("image/");
}

/** The clip's type: its own, else what its key's or URL's extension implies. */
export function clipMimeType(clip: VideoClip): string {
  if (clip.mimeType) return clip.mimeType;
  const path = clip.storageKey ?? (clip.url ? new URL(clip.url).pathname : "");
  return mimeTypeForKey(path);
}

function scratchClips(clips: readonly VideoClip[]): ScratchClip[] {
  return clips.map((clip, index) => {
    if (!clip.storageKey && !clip.url) {
      throw new VideoAssemblyError(`The clip of scene ${clip.sceneIndex} has no file`, {
        retryable: false,
      });
    }
    if (!Number.isFinite(clip.durationSec) || clip.durationSec <= 0) {
      throw new VideoAssemblyError(
        `The clip of scene ${clip.sceneIndex} has no length (${clip.durationSec}s)`,
        { retryable: false },
      );
    }
    const mimeType = clipMimeType(clip);
    const number = String(index).padStart(2, "0");
    return {
      name: `clip-${number}.${extensionForMimeType(mimeType)}`,
      clip,
      still: isStill(clip, mimeType),
    };
  });
}

/** One input per clip: a still is looped at 30 fps; footage is read no further than its scene. */
function inputArgs(clips: readonly ScratchClip[]): string[] {
  return clips.flatMap(({ name, clip, still }) => [
    ...INPUT_THREAD_ARGS,
    ...(still ? ["-loop", "1", "-framerate", String(VIDEO_FPS)] : []),
    "-t",
    seconds(clip.durationSec),
    "-i",
    name,
  ]);
}

/**
 * A clip as its scene: constant 30 fps, fitted into 1080×1920 on the brand's ground, square
 * pixels, held on its last frame when it runs short and cut to exactly the scene's length.
 */
function clipChain(index: number, durationSec: number, background: string): string {
  const { width, height } = VIDEO_SIZE;
  const duration = seconds(durationSec);
  return [
    `[${index}:v]setpts=PTS-STARTPTS`,
    `fps=${VIDEO_FPS}`,
    `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${background}`,
    "setsar=1",
    "format=yuv420p",
    `tpad=stop_mode=clone:stop_duration=${duration}`,
    `trim=duration=${duration}`,
    `setpts=PTS-STARTPTS[v${index}]`,
  ].join(",");
}

/** A scene's overlay on the timeline. */
export interface TimedOverlay {
  layout: OverlayLayout;
  align: FrameOverlayAlign;
  /** The ffmpeg input of each layout line's PNG, in order. */
  lineInputs: readonly number[];
  /** Whether the lines' PNGs carry LINE_SHADOW (an overlay without a scrim). */
  shadow: boolean;
  startSec: number;
  endSec: number;
}

/**
 * While the overlay's scene plays: from its first frame up to (not including) the next scene's,
 * so two scenes' words never share a frame.
 */
function enableWhile(overlay: TimedOverlay): string {
  const end = Math.max(overlay.startSec, overlay.endSec - 1 / (2 * VIDEO_FPS));
  return `enable='between(t,${seconds(overlay.startSec)},${seconds(end)})'`;
}

/**
 * overlay's x for a line: aligned in the safe area by the width of its words, which is its PNG's
 * own width (overlay_w), less the shadow's offset when the PNG carries one.
 */
function lineX(overlay: TimedOverlay): string {
  const { left, width } = overlay.layout.safe;
  const words = overlay.shadow ? `(overlay_w-${LINE_SHADOW.offset})` : "overlay_w";
  switch (overlay.align) {
    case "left":
      return String(left);
    case "right":
      return `${left + width}-${words}`;
    case "center":
      return `${left}+(${width}-${words})/2`;
  }
}

/** A filter applied to the video so far; an overlay also reads a line's PNG (`input`). */
interface OverlayStep {
  filter: string;
  input?: number;
}

/** An overlay's steps while its scene plays: the scrim band, then each line's PNG laid on. */
function overlaySteps(overlay: TimedOverlay, scrimColour: string): OverlayStep[] {
  const { layout } = overlay;
  const enable = enableWhile(overlay);
  const steps: OverlayStep[] = [];
  if (layout.scrim) {
    const { top, height, opacity } = layout.scrim;
    steps.push({
      filter: `drawbox=x=0:y=${top}:w=${VIDEO_SIZE.width}:h=${height}:color=${ffmpegColour(scrimColour, opacity)}:t=fill:${enable}`,
    });
  }
  overlay.lineInputs.forEach((input, i) => {
    steps.push({
      input,
      filter: `overlay=x=${lineX(overlay)}:y=${layout.lines[i]!.y}:${enable}`,
    });
  });
  return steps;
}

export interface GraphInput {
  clips: readonly ScratchClip[];
  overlays: readonly TimedOverlay[];
  palette: { background: string };
}

/** The filtergraph: every clip as its scene, joined, then the overlays; its output is [vout]. */
export function filterGraph(input: GraphInput): string {
  const background = ffmpegColour(input.palette.background);
  const chains = input.clips.map((clip, index) =>
    clipChain(index, clip.clip.durationSec, background),
  );
  const joined = input.clips.map((_, index) => `[v${index}]`).join("");
  const steps = input.overlays.flatMap((overlay) =>
    overlaySteps(overlay, input.palette.background),
  );
  const concat = `${joined}concat=n=${input.clips.length}:v=1:a=0`;
  if (steps.length === 0) return [...chains, `${concat}[vout]`].join(";");
  // Each step reads the video so far ([vcat], then [o1], [o2]…); the last one writes [vout].
  const labelled = steps.map((step, i) => {
    const from = i === 0 ? "[vcat]" : `[o${i}]`;
    const to = i === steps.length - 1 ? "[vout]" : `[o${i + 1}]`;
    const line = step.input === undefined ? "" : `[${step.input}:v]`;
    return `${from}${line}${step.filter}${to}`;
  });
  return [...chains, `${concat}[vcat]`, ...labelled].join(";");
}

/**
 * Plans the assembly of `request`: the scratch files (the clips and a PNG per overlay line), the
 * overlays laid out (measured with `measure`) on the scenes' timeline, and both ffmpeg
 * invocations. Throws a VideoAssemblyError that isn't retryable for a request no retry can
 * assemble.
 */
export async function planAssembly(
  request: VideoAssembleRequest,
  measure: TextMeasure,
): Promise<AssemblyPlan> {
  if (request.clips.length === 0) {
    throw new VideoAssemblyError("A video variant needs at least one clip", { retryable: false });
  }
  const clips = scratchClips(request.clips);

  const starts = new Map<number, { start: number; end: number }>();
  let durationSec = 0;
  for (const { clip } of clips) {
    if (!starts.has(clip.sceneIndex)) {
      starts.set(clip.sceneIndex, { start: durationSec, end: durationSec + clip.durationSec });
    }
    durationSec += clip.durationSec;
  }

  // Inputs: the clips, the silent track, then the lines' PNGs.
  const audioInput = clips.length;
  const lines: ScratchLine[] = [];
  const overlays: TimedOverlay[] = [];
  for (const [index, overlay] of request.overlays.entries()) {
    const scene = starts.get(overlay.sceneIndex);
    if (!scene) continue;
    const layout = await layoutVideoOverlay(overlay, request.fonts, measure);
    if (!layout) continue;
    const colour = checkedColour(request.palette.text);
    // Without a scrim, a soft shadow keeps the words off the footage.
    const shadow = layout.scrim === null;
    const lineInputs = layout.lines.map((line, i) => {
      lines.push({
        name: `text-${String(index).padStart(2, "0")}-${i}.png`,
        text: line.text,
        font: layout.font,
        fontSize: layout.fontSize,
        colour,
        shadow,
      });
      return audioInput + lines.length;
    });
    overlays.push({
      layout,
      align: overlay.align,
      lineInputs,
      shadow,
      startSec: scene.start,
      endSec: scene.end,
    });
  }

  const graph = filterGraph({ clips, overlays, palette: request.palette });
  const total = seconds(durationSec);
  const args = [
    ...COMMON_ARGS,
    ...inputArgs(clips),
    "-f",
    "lavfi",
    "-t",
    total,
    "-i",
    "anullsrc=channel_layout=stereo:sample_rate=48000",
    // A line is one small still, decoded once: its decoder needs no threads of its own.
    ...lines.flatMap(({ name }) => ["-threads", "1", "-i", name]),
    // -filter_threads (OUTPUT_THREAD_ARGS) is only for simple graphs; this is the complex one's.
    "-filter_complex_threads",
    "1",
    "-filter_complex",
    graph,
    "-map",
    "[vout]",
    "-map",
    `${audioInput}:a`,
    ...ENCODE_ARGS,
    "-t",
    total,
    OUTPUT_VIDEO,
  ];
  const posterArgs = [
    ...COMMON_ARGS,
    ...INPUT_THREAD_ARGS,
    "-i",
    OUTPUT_VIDEO,
    "-frames:v",
    "1",
    ...OUTPUT_THREAD_ARGS,
    "-update",
    "1",
    OUTPUT_POSTER,
  ];
  return { args, posterArgs, clips, lines, durationSec: Number(total) };
}
