import { spawn } from "node:child_process";
import { mkdtemp, copyFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  brandFontForText,
  CLIP_FPS,
  type BrandFont,
  type CaptionWord,
  type VisualStyleTokens,
} from "@enmo/shared";
import { brandFontFile } from "../imaging/fonts";
import { LocalStorage } from "../storage/local";
import type { Storage } from "../storage/types";
import { buildCaptionTrack } from "./clip-captions";
import { COMMON_ARGS, ENCODE_ARGS, OUTPUT_POSTER, OUTPUT_VIDEO, seconds } from "./ffmpeg-args";
import {
  FFMPEG_DEFAULT_TIMEOUT_MS,
  readOutput,
  resolveCommand,
  runFfmpeg,
  type SpawnFunction,
} from "./ffmpeg";
import { VIDEO_SIZE } from "./ffmpeg-overlay";
import { messageOf, storageKeyOrRefuse } from "./sources";
import { VideoAssemblyError, videoPosterKey } from "./types";

/*
 * Cutting one captioned short out of a recording (Phase 2, unit G). FfmpegClipCutter reads the
 * source from Storage (in place on local disk, over HTTP range requests from R2, so a multi-gigabyte
 * file is never copied), seeks to the start, keeps the chosen stretch at 30 fps, reframes it to
 * 1080×1920 by scaling to cover and cropping the middle, burns the word-by-word captions in with
 * libass (clip-captions.ts) and stores the MP4 and its poster. The plan is pure data
 * (planClipCut), so the arguments and the caption file can be checked without the binary.
 * NoClipCutter is the default without FFMPEG_PATH: it says plainly that this server cannot render.
 */

export const CLIP_CAPTIONS_FILE = "captions.ass";

export interface ClipCutRequest {
  /** The recording's key in Storage. */
  sourceKey: string;
  /** The stretch to keep, in ms of the recording. */
  startMs: number;
  endMs: number;
  /** The words spoken in it, timed from the start of the clip (clipCaptionWords). */
  words: readonly CaptionWord[];
  /** The transcript's language ("ar"), which decides the captions' direction with the words. */
  language: string | null;
  /** The client's typography and palette; captions use the body font (Tajawal for Arabic). */
  fonts: VisualStyleTokens["typography"];
  palette: VisualStyleTokens["palette"];
  /** Where the clip goes in Storage; its poster goes to videoPosterKey(outKey). */
  outKey: string;
}

export interface ClipCutResult {
  storageKey: string;
  url: string;
  posterKey: string;
  posterUrl: string;
  /** Frames at CLIP_FPS times 1/CLIP_FPS: the chosen range to within one frame. */
  durationSec: number;
  bytes: number;
  /** How many words the captions show. */
  captionWords: number;
}

export interface ClipCutter {
  /** "none" when this server has no video engine: GET /v1/clips says so. */
  readonly name: "ffmpeg" | "none";
  cut(request: ClipCutRequest): Promise<ClipCutResult>;
}

/** The sentence the team reads when a clip can't be rendered because there is no ffmpeg. */
export const NO_CLIP_ENGINE_MESSAGE =
  "This server has no video engine (ffmpeg), so clips can't be rendered yet. Ask whoever runs the server to set FFMPEG_PATH.";

export class NoClipCutter implements ClipCutter {
  readonly name = "none" as const;

  cut(): Promise<ClipCutResult> {
    return Promise.reject(new VideoAssemblyError(NO_CLIP_ENGINE_MESSAGE, { retryable: false }));
  }
}

export interface ClipCutPlan {
  /** ffmpeg's arguments for the cut (run with the scratch directory as cwd). */
  args: string[];
  /** ffmpeg's arguments for the poster. */
  posterArgs: string[];
  /** The captions file's text. */
  ass: string;
  /** The brand font the captions use; copied into the scratch directory under `fontFile`. */
  font: BrandFont;
  fontFile: string;
  /** The clip's length: whole frames at CLIP_FPS. */
  frames: number;
  durationSec: number;
  captionWords: number;
  rtl: boolean;
}

/** The scratch directory's name for the caption font. */
const FONT_FILE = "caption-font.ttf";

/** The filtergraph: cover 1080×1920, crop the middle, 30 fps, square pixels, captions on top. */
export function clipFilter(): string {
  const { width, height } = VIDEO_SIZE;
  return [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    "setsar=1",
    `fps=${CLIP_FPS}`,
    "format=yuv420p",
    `ass=${CLIP_CAPTIONS_FILE}:fontsdir=.`,
  ].join(",");
}

/**
 * Plans the cut: ffmpeg seeks to the start before opening the input (frame accurate, since the
 * video is re-encoded) and keeps exactly the frames the chosen range spans. `input` is what
 * ffmpeg opens: a path on local disk or the source's public URL.
 */
export function planClipCut(request: ClipCutRequest, input: string): ClipCutPlan {
  const lengthMs = request.endMs - request.startMs;
  if (!Number.isFinite(lengthMs) || request.startMs < 0 || lengthMs <= 0) {
    throw new VideoAssemblyError(
      `A clip needs a start and an end after it (${request.startMs} to ${request.endMs} ms)`,
      { retryable: false },
    );
  }
  const frames = Math.max(1, Math.round((lengthMs / 1000) * CLIP_FPS));
  const durationSec = frames / CLIP_FPS;
  const text = request.words.map((word) => word.text).join(" ");
  const font = brandFontForText(request.fonts.body, text);
  const track = buildCaptionTrack({
    words: request.words,
    language: request.language,
    font,
    palette: request.palette,
  });
  const args = [
    ...COMMON_ARGS,
    "-ss",
    seconds(request.startMs / 1000),
    "-i",
    input,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-vf",
    clipFilter(),
    ...ENCODE_ARGS,
    "-frames:v",
    String(frames),
    "-t",
    seconds(durationSec),
    OUTPUT_VIDEO,
  ];
  const posterArgs = [
    ...COMMON_ARGS,
    "-ss",
    seconds(Math.min(1, durationSec / 2)),
    "-i",
    OUTPUT_VIDEO,
    "-frames:v",
    "1",
    "-update",
    "1",
    OUTPUT_POSTER,
  ];
  return {
    args,
    posterArgs,
    ass: track.ass,
    font,
    fontFile: FONT_FILE,
    frames,
    durationSec,
    captionWords: request.words.length,
    rtl: track.rtl,
  };
}

export interface FfmpegClipCutterOptions {
  /** FFMPEG_PATH. */
  ffmpegPath: string;
  storage: Storage;
  spawn: SpawnFunction;
  tmpDir?: string;
  /** How long one ffmpeg run may take before it is killed. */
  timeoutMs?: number;
}

export class FfmpegClipCutter implements ClipCutter {
  readonly name = "ffmpeg" as const;
  readonly options: FfmpegClipCutterOptions;

  constructor(options: FfmpegClipCutterOptions) {
    this.options = options;
  }

  async cut(request: ClipCutRequest): Promise<ClipCutResult> {
    const outKey = storageKeyOrRefuse(request.outKey);
    const sourceKey = storageKeyOrRefuse(request.sourceKey);
    const posterKey = videoPosterKey(outKey);
    const { storage } = this.options;
    if (!(await storage.exists(sourceKey))) {
      throw new VideoAssemblyError(`The recording (${sourceKey}) is not in storage`, {
        retryable: false,
      });
    }
    const input =
      storage instanceof LocalStorage ? storage.localPath(sourceKey) : storage.publicUrl(sourceKey);
    const plan = planClipCut(request, input);

    const scratch = await mkdtemp(path.join(this.options.tmpDir ?? tmpdir(), "enmo-clip-")).catch(
      (error: unknown) => {
        throw new VideoAssemblyError(`Could not create a scratch directory: ${messageOf(error)}`, {
          retryable: true,
          cause: error,
        });
      },
    );
    try {
      await writeFile(path.join(scratch, CLIP_CAPTIONS_FILE), plan.ass, "utf8");
      await copyFile(brandFontFile(plan.font), path.join(scratch, plan.fontFile));
      await this.#ffmpeg(plan.args, scratch, "cutting the clip");
      await readOutput(scratch, OUTPUT_VIDEO);
      await this.#ffmpeg(plan.posterArgs, scratch, "extracting the poster");
      const poster = await sharp(await readOutput(scratch, OUTPUT_POSTER))
        .jpeg({ quality: 90 })
        .toBuffer();
      const file = path.join(scratch, OUTPUT_VIDEO);
      const bytes = (await stat(file)).size;
      const stored = await this.#store(() => storage.putFile(outKey, file, "video/mp4"), outKey);
      const storedPoster = await this.#store(
        () => storage.put(posterKey, poster, "image/jpeg"),
        posterKey,
      );
      return {
        storageKey: outKey,
        url: stored.url,
        posterKey,
        posterUrl: storedPoster.url,
        durationSec: plan.durationSec,
        bytes,
        captionWords: plan.captionWords,
      };
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  #ffmpeg(args: readonly string[], cwd: string, doing: string): Promise<void> {
    return runFfmpeg({
      spawn: this.options.spawn,
      command: resolveCommand(this.options.ffmpegPath),
      args,
      cwd,
      timeoutMs: this.options.timeoutMs ?? FFMPEG_DEFAULT_TIMEOUT_MS,
      doing,
    });
  }

  async #store(put: () => Promise<{ url: string }>, key: string): Promise<{ url: string }> {
    try {
      return await put();
    } catch (error) {
      throw new VideoAssemblyError(`Could not store ${key}: ${messageOf(error)}`, {
        retryable: true,
        cause: error,
      });
    }
  }
}

/** The cutter FFMPEG_PATH selects: ffmpeg when it is set, else NoClipCutter. */
export function createClipCutter(
  config: { ffmpegPath: string | null },
  deps: { storage: Storage; spawn?: SpawnFunction; tmpDir?: string },
): ClipCutter {
  if (!config.ffmpegPath) return new NoClipCutter();
  return new FfmpegClipCutter({
    ffmpegPath: config.ffmpegPath,
    storage: deps.storage,
    spawn: deps.spawn ?? spawn,
    tmpDir: deps.tmpDir,
  });
}
