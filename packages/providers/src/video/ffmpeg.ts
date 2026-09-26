import type { spawn } from "node:child_process";
import type { Storage } from "../storage/types";
import {
  VideoAssemblyError,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoAssembler,
} from "./types";

/*
 * FfmpegAssembler (DESIGN §F), used when FFMPEG_PATH is set: fetches each scene's clip from
 * Storage into a scratch directory, joins them in scene order trimmed to their scenes, scales to
 * 1080×1920 at 30 fps (H.264 High, yuv420p, +faststart, a silent AAC track), burns each scene's
 * overlay in with drawtext and the brand TTFs inside the 9:16 safe zone, writes a JPEG poster of
 * the first frame, and uploads both. ffmpeg runs through an injected spawn so tests can check the
 * argument list without the binary. Phase 5 U3 implements the assembly.
 */

export type SpawnFunction = typeof spawn;

export interface FfmpegAssemblerOptions {
  /** FFMPEG_PATH. */
  ffmpegPath: string;
  storage: Storage;
  spawn: SpawnFunction;
  /** For clips that only have a URL. */
  fetch: typeof globalThis.fetch;
  /** Scratch directory for clips and outputs; the OS temp directory by default. */
  tmpDir?: string;
}

export class FfmpegAssembler implements VideoAssembler {
  readonly name = "ffmpeg" as const;
  readonly options: FfmpegAssemblerOptions;

  constructor(options: FfmpegAssemblerOptions) {
    this.options = options;
  }

  assemble(_request: VideoAssembleRequest): Promise<VideoAssembleResult> {
    return Promise.reject(
      new VideoAssemblyError("Video assembly with ffmpeg is not implemented yet", {
        retryable: false,
      }),
    );
  }
}
