import { spawn } from "node:child_process";
import type { VideoAssemblerName } from "@enmo/shared";
import type { Storage } from "../storage/types";
import { FfmpegAssembler, type SpawnFunction } from "./ffmpeg";
import { NoopAssembler } from "./noop";
import {
  REMOTION_DEFAULT_CONCURRENCY,
  REMOTION_DEFAULT_TIMEOUT_MS,
  RemotionAssembler,
} from "./remotion";
import type { VideoAssembler } from "./types";

export { FfmpegAssembler, type FfmpegAssemblerOptions, type SpawnFunction } from "./ffmpeg";
export {
  LOCAL_FILES_ONLY,
  canWidenInput,
  demuxersFor,
  refusedByFormatWhitelist,
  safeInputArgs,
  whyNotMedia,
} from "./ffmpeg-input";
export {
  CLIP_CAPTIONS_FILE,
  FfmpegClipCutter,
  NO_CLIP_ENGINE_MESSAGE,
  NoClipCutter,
  clipFilter,
  createClipCutter,
  planClipCut,
  type ClipCutPlan,
  type ClipCutRequest,
  type ClipCutResult,
  type ClipCutter,
  type FfmpegClipCutterOptions,
} from "./clip-cut";
export {
  CAPTION_FONT_FACE,
  CAPTION_PAGE_GAP_MS,
  CAPTION_PAGE_LETTERS,
  CAPTION_PAGE_WORDS,
  buildCaptionTrack,
  captionHighlight,
  captionPages,
  captionsRunRightToLeft,
  type CaptionPage,
  type CaptionTrack,
  type CaptionTrackInput,
} from "./clip-captions";
export {
  MUSIC_CONTENT_TYPE,
  MUSIC_STORAGE_PREFIX,
  ensureMusicBedStored,
  musicBedFile,
  musicBedKey,
  musicDir,
} from "./music";
export { NoopAssembler } from "./noop";
export {
  REMOTION_DEFAULT_CONCURRENCY,
  REMOTION_DEFAULT_TIMEOUT_MS,
  RemotionAssembler,
  clipFileName,
  reelBundleDir,
  type RemotionAssemblerOptions,
} from "./remotion";

/** VIDEO_ASSEMBLER: an engine by name, or "auto" (ffmpeg when FFMPEG_PATH is set, else noop). */
export type VideoAssemblerChoice = "auto" | VideoAssemblerName;

export interface RemotionConfig {
  /** REMOTION_BROWSER_EXECUTABLE; null: Remotion's own Chrome Headless Shell (downloaded once). */
  browserExecutable: string | null;
  /** REMOTION_CONCURRENCY. */
  concurrency: number;
  /** REMOTION_TIMEOUT_MS. */
  timeoutMs: number;
  /** REMOTION_LICENSE_KEY. */
  licenseKey: string | null;
}

export interface VideoAssemblerConfig {
  /** VIDEO_ASSEMBLER; "auto" when left out. */
  assembler?: VideoAssemblerChoice;
  /** FFMPEG_PATH; the ffmpeg engine needs it. */
  ffmpegPath: string | null;
  /** The Remotion engine's settings; its defaults where left out. */
  remotion?: Partial<RemotionConfig>;
}

export interface VideoAssemblerDeps {
  /** Where clips are read from and assembled videos written to. */
  storage: Storage;
  /** Runs ffmpeg; tests inject one. Defaults to child_process.spawn. */
  spawn?: SpawnFunction;
  /** Fetches clips that only have a URL. Defaults to global fetch. */
  fetch?: typeof globalThis.fetch;
  tmpDir?: string;
}

/**
 * Which assembler the config selects: Remotion only when VIDEO_ASSEMBLER=remotion; otherwise
 * ffmpeg when it is chosen or "auto" and FFMPEG_PATH is set (ffmpeg without a path, which the API
 * config refuses, falls back to noop); else noop.
 */
export function videoAssemblerNameFor(config: VideoAssemblerConfig): VideoAssemblerName {
  switch (config.assembler ?? "auto") {
    case "remotion":
      return "remotion";
    case "noop":
      return "noop";
    case "ffmpeg":
    case "auto":
      return config.ffmpegPath ? "ffmpeg" : "noop";
  }
}

/**
 * The VideoAssembler for the config (DESIGN §F): see videoAssemblerNameFor. Construction does no
 * I/O and never throws; a wrong FFMPEG_PATH or browser, or a missing Remotion bundle, surfaces on
 * the first assembly.
 */
export function createVideoAssembler(
  config: VideoAssemblerConfig,
  deps: VideoAssemblerDeps,
): VideoAssembler {
  switch (videoAssemblerNameFor(config)) {
    case "noop":
      return new NoopAssembler();
    case "ffmpeg":
      return new FfmpegAssembler({
        ffmpegPath: config.ffmpegPath!,
        storage: deps.storage,
        spawn: deps.spawn ?? spawn,
        fetch: deps.fetch ?? globalThis.fetch,
        tmpDir: deps.tmpDir,
      });
    case "remotion":
      return new RemotionAssembler({
        storage: deps.storage,
        fetch: deps.fetch ?? globalThis.fetch,
        browserExecutable: config.remotion?.browserExecutable ?? null,
        concurrency: config.remotion?.concurrency ?? REMOTION_DEFAULT_CONCURRENCY,
        timeoutMs: config.remotion?.timeoutMs ?? REMOTION_DEFAULT_TIMEOUT_MS,
        licenseKey: config.remotion?.licenseKey ?? null,
        tmpDir: deps.tmpDir,
      });
  }
}
