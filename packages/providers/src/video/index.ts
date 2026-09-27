import { spawn } from "node:child_process";
import type { VideoAssemblerName } from "@enmo/shared";
import type { Storage } from "../storage/types";
import { FfmpegAssembler, type SpawnFunction } from "./ffmpeg";
import { NoopAssembler } from "./noop";
import type { VideoAssembler } from "./types";

export { FfmpegAssembler, type FfmpegAssemblerOptions, type SpawnFunction } from "./ffmpeg";
export { NoopAssembler } from "./noop";

export interface VideoAssemblerConfig {
  /** FFMPEG_PATH; null keeps the NoopAssembler. */
  ffmpegPath: string | null;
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

/** Which assembler the config selects: ffmpeg only when FFMPEG_PATH is set. */
export function videoAssemblerNameFor(config: VideoAssemblerConfig): VideoAssemblerName {
  return config.ffmpegPath ? "ffmpeg" : "noop";
}

/**
 * The VideoAssembler for the config (DESIGN §F): FfmpegAssembler when FFMPEG_PATH is set, else the
 * NoopAssembler. Construction does no I/O and never throws; a wrong FFMPEG_PATH surfaces on the
 * first assembly.
 */
export function createVideoAssembler(
  config: VideoAssemblerConfig,
  deps: VideoAssemblerDeps,
): VideoAssembler {
  if (!config.ffmpegPath) return new NoopAssembler();
  return new FfmpegAssembler({
    ffmpegPath: config.ffmpegPath,
    storage: deps.storage,
    spawn: deps.spawn ?? spawn,
    fetch: deps.fetch ?? globalThis.fetch,
    tmpDir: deps.tmpDir,
  });
}
