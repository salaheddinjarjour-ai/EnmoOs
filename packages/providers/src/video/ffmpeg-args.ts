import type { FrameOverlayAlign } from "@enmo/shared";
import { extensionForMimeType, mimeTypeForKey } from "../storage/keys";
import {
  VIDEO_FPS,
  VIDEO_SIZE,
  layoutVideoOverlay,
  type OverlayLayout,
  type TextMeasure,
} from "./ffmpeg-overlay";
import { VideoAssemblyError, type VideoAssembleRequest, type VideoClip } from "./types";

/*
 * The ffmpeg invocation behind FfmpegAssembler (DESIGN §F "Adapter formats"), as pure data so it
 * can be checked without the binary. ffmpeg runs with the scratch directory as its working
 * directory and every file in it has a plain generated name, so no path ever needs filtergraph
 * escaping, and overlay words reach ffmpeg as images set by sharp, never through the filtergraph.
 * The graph, per clip in scene order: footage at fps 30, scaled to fit 1080×1920 and padded with
 * the brand's ground colour, held on its last frame and trimmed so it lasts exactly its scene; a
 * still the same way with a slow push through zoompan, in and out by turns; then concat and each
 * overlay's image while its scene plays. Out comes H.264 High yuv420p at 30 fps with a silent AAC
 * track and the moov atom up front. A web host shares its machine, so it runs on two threads at a
 * quicker preset. Only long-standing filters are used, since a static build may be an old one.
 */

/** The assembled video and its poster, in the scratch directory. */
export const OUTPUT_VIDEO = "video.mp4";
export const OUTPUT_POSTER = "poster.png";

/** ffmpeg's own chatter is kept to errors, which end up in a failed assembly's message. */
export const COMMON_ARGS = ["-hide_banner", "-nostdin", "-loglevel", "error", "-y"] as const;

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
] as const;

/** How many threads an assembly may use, for the filters and for the encoder. */
export const ASSEMBLY_THREADS = "2";

const ASSEMBLY_THREAD_ARGS = ["-filter_complex_threads", ASSEMBLY_THREADS] as const;

/**
 * Before each input: left alone, its decoder starts a thread for every CPU the machine has, and a
 * host that caps a web app's processes (Hostinger) refuses them ("Error while opening decoder for
 * input stream: Resource temporarily unavailable").
 */
export const INPUT_THREAD_ARGS = ["-threads", "1"] as const;

/** ENCODE_ARGS at the quicker preset, which also holds fewer frames in memory. */
const ASSEMBLY_ENCODE_ARGS = [
  "-threads",
  ASSEMBLY_THREADS,
  ...ENCODE_ARGS.map((arg) => (arg === "medium" ? "veryfast" : arg)),
];

/** How far a still pushes over its scene: 8% reads as motion without cropping anyone out. */
export const STILL_PUSH = 0.08;

/** A still is fitted this much larger than the video, so the push doesn't step between pixels. */
const STILL_OVERSCAN = 1.5;

/** The size a still is prepared at and pushed from. */
export const STILL_SIZE = {
  width: Math.round(VIDEO_SIZE.width * STILL_OVERSCAN),
  height: Math.round(VIDEO_SIZE.height * STILL_OVERSCAN),
} as const;

export interface ScratchClip {
  /** File name in the scratch directory. */
  name: string;
  clip: VideoClip;
  /** A still image, looped for the scene, rather than footage. */
  still: boolean;
}

/** An overlay's image in the scratch directory. */
export interface ScratchOverlay {
  name: string;
  layout: OverlayLayout;
  align: FrameOverlayAlign;
}

export interface AssemblyPlan {
  /** ffmpeg's arguments for the assembly (run with the scratch directory as cwd). */
  args: string[];
  /** ffmpeg's arguments for the poster, the assembled video's first frame. */
  posterArgs: string[];
  /** What the scratch directory must hold before ffmpeg runs. */
  clips: readonly ScratchClip[];
  overlays: readonly ScratchOverlay[];
  /** The colours the overlays' images are set in. */
  colours: { text: string; scrim: string };
  /** The video's length: the scenes' durations summed. */
  durationSec: number;
}

/** Seconds as ffmpeg reads them, to the millisecond. */
export function seconds(value: number): string {
  return (Math.round(value * 1000) / 1000).toFixed(3);
}

/** "#1A2B3C" → "0x1A2B3C", ffmpeg's colour syntax; anything else is refused. */
export function ffmpegColour(hex: string, opacity?: number): string {
  if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) {
    throw new VideoAssemblyError(`Not a #RRGGBB colour: ${hex}`, { retryable: false });
  }
  const colour = `0x${hex.slice(1).toUpperCase()}`;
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
    const still = isStill(clip, mimeType);
    return {
      // FfmpegAssembler writes every still as a PNG, whatever it was stored as.
      name: `clip-${number}.${still ? "png" : extensionForMimeType(mimeType)}`,
      clip,
      still,
    };
  });
}

/** One input per clip: a still is one frame for zoompan; footage is read no further than its scene. */
function inputArgs(clips: readonly ScratchClip[]): string[] {
  return clips.flatMap(({ name, clip, still }) =>
    still
      ? [...INPUT_THREAD_ARGS, "-i", name]
      : ["-t", seconds(clip.durationSec), ...INPUT_THREAD_ARGS, "-i", name],
  );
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

/**
 * A still as its scene: fitted on the brand's ground as footage is, then pushed slowly for exactly
 * the scene's frames, in on even scenes and out on odd ones.
 */
function stillChain(index: number, durationSec: number, background: string): string {
  const { width, height } = VIDEO_SIZE;
  const { width: wide, height: tall } = STILL_SIZE;
  const frames = Math.max(1, Math.round(durationSec * VIDEO_FPS));
  const progress = `on/${frames}`;
  const zoom =
    index % 2 === 0 ? `1+${STILL_PUSH}*${progress}` : `${1 + STILL_PUSH}-${STILL_PUSH}*${progress}`;
  return [
    `[${index}:v]scale=${wide}:${tall}:force_original_aspect_ratio=decrease`,
    `pad=${wide}:${tall}:(ow-iw)/2:(oh-ih)/2:color=${background}`,
    "setsar=1",
    `zoompan=z='${zoom}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=${frames}:s=${width}x${height}:fps=${VIDEO_FPS}`,
    "format=yuv420p",
    `trim=duration=${seconds(durationSec)}`,
    `setpts=PTS-STARTPTS[v${index}]`,
  ].join(",");
}

/** A scene's overlay on the timeline. */
export interface TimedOverlay {
  layout: OverlayLayout;
  align: FrameOverlayAlign;
  /** The overlay's image in the scratch directory. */
  file: string;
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

export interface GraphInput {
  clips: readonly ScratchClip[];
  overlays: readonly TimedOverlay[];
  palette: { background: string };
}

/** The filtergraph: every clip as its scene, joined, then the overlays; its output is [vout]. */
export function filterGraph(input: GraphInput): string {
  const background = ffmpegColour(input.palette.background);
  const chains = input.clips.map(({ clip, still }, index) =>
    (still ? stillChain : clipChain)(index, clip.durationSec, background),
  );
  const joined = input.clips.map((_, index) => `[v${index}]`).join("");
  const concat = `${joined}concat=n=${input.clips.length}:v=1:a=0`;
  if (input.overlays.length === 0) return [...chains, `${concat}[vout]`].join(";");
  // The overlays' images are the inputs after the clips.
  const laid = input.overlays.map((overlay, i) => {
    const from = i === 0 ? "[vcat]" : `[o${i - 1}]`;
    const to = i === input.overlays.length - 1 ? "[vout]" : `[o${i}]`;
    const place = `x=0:y=${overlay.layout.band.top}:${enableWhile(overlay)}`;
    return `${from}[${input.clips.length + i}:v]overlay=${place}${to}`;
  });
  return [...chains, `${concat}[vcat]`, ...laid].join(";");
}

/**
 * Plans the assembly of `request`: the scratch files, the overlays laid out (measured with
 * `measure`) on the scenes' timeline, and both ffmpeg invocations. Throws a VideoAssemblyError
 * that isn't retryable for a request no retry can assemble.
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
    const start = durationSec;
    durationSec += clip.durationSec;
    // A scene may have several clips: its overlay stays up until the last of them ends.
    const scene = starts.get(clip.sceneIndex);
    if (scene) scene.end = durationSec;
    else starts.set(clip.sceneIndex, { start, end: durationSec });
  }

  const overlays: TimedOverlay[] = [];
  for (const [index, overlay] of request.overlays.entries()) {
    const scene = starts.get(overlay.sceneIndex);
    if (!scene) continue;
    const layout = await layoutVideoOverlay(overlay, request.fonts, measure);
    if (!layout) continue;
    overlays.push({
      layout,
      align: overlay.align,
      file: `overlay-${String(index).padStart(2, "0")}.png`,
      startSec: scene.start,
      endSec: scene.end,
    });
  }

  const graph = filterGraph({ clips, overlays, palette: request.palette });
  const total = seconds(durationSec);
  const audioInput = clips.length + overlays.length;
  const args = [
    ...COMMON_ARGS,
    ...ASSEMBLY_THREAD_ARGS,
    ...inputArgs(clips),
    ...overlays.flatMap(({ file }) => [...INPUT_THREAD_ARGS, "-i", file]),
    "-f",
    "lavfi",
    "-t",
    total,
    ...INPUT_THREAD_ARGS,
    "-i",
    "anullsrc=channel_layout=stereo:sample_rate=48000",
    "-filter_complex",
    graph,
    "-map",
    "[vout]",
    "-map",
    `${audioInput}:a`,
    ...ASSEMBLY_ENCODE_ARGS,
    "-t",
    total,
    OUTPUT_VIDEO,
  ];
  const posterArgs = [
    ...COMMON_ARGS,
    "-filter_threads",
    "1",
    ...INPUT_THREAD_ARGS,
    "-i",
    OUTPUT_VIDEO,
    ...INPUT_THREAD_ARGS,
    "-frames:v",
    "1",
    "-update",
    "1",
    OUTPUT_POSTER,
  ];
  return {
    args,
    posterArgs,
    clips,
    overlays: overlays.map(({ file, layout, align }) => ({ name: file, layout, align })),
    colours: {
      // Refused here, with the other colours, rather than by Pango partway through the assembly.
      text: overlays.length > 0 ? (ffmpegColour(request.palette.text), request.palette.text) : "",
      scrim: request.palette.background,
    },
    durationSec: Number(total),
  };
}
