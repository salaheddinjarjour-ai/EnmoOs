import type { ChildProcess, spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { brandFontFile } from "../imaging/fonts";
import { assertStorageKey } from "../storage/keys";
import type { Storage } from "../storage/types";
import {
  OUTPUT_POSTER,
  OUTPUT_VIDEO,
  planAssembly,
  type AssemblyPlan,
  type ScratchClip,
} from "./ffmpeg-args";
import { measureWithSharp, type TextMeasure } from "./ffmpeg-overlay";
import {
  VideoAssemblyError,
  videoPosterKey,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoAssembler,
} from "./types";

/*
 * FfmpegAssembler (DESIGN §F), used when FFMPEG_PATH is set: fetches each scene's clip from
 * Storage (or its URL) into a scratch directory, joins them in scene order trimmed to their
 * scenes, scales to 1080×1920 at 30 fps (H.264 High, yuv420p, +faststart, a silent AAC track),
 * burns each scene's overlay in with drawtext and the brand TTFs inside the 9:16 safe zone, writes
 * a JPEG poster of the first frame, and uploads both. ffmpeg runs through an injected spawn so
 * tests can check the argument list without the binary (ffmpeg-args.ts builds it). The scratch
 * directory is removed whatever happens.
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
  /** How long one ffmpeg run may take before it is killed. Default 10 minutes. */
  timeoutMs?: number;
  /** How overlay words are measured for wrapping; the brand TTFs through sharp by default. */
  measureText?: TextMeasure;
}

export const FFMPEG_DEFAULT_TIMEOUT_MS = 10 * 60_000;
/** A clip download that takes longer than this is abandoned (and retried later). */
const CLIP_FETCH_TIMEOUT_MS = 60_000;
/** The poster's JPEG quality, as the Adapter's frames. */
const POSTER_JPEG_QUALITY = 90;
/** How much of ffmpeg's stderr a failure quotes. */
const STDERR_TAIL_CHARS = 1_200;

export class FfmpegAssembler implements VideoAssembler {
  readonly name = "ffmpeg" as const;
  readonly options: FfmpegAssemblerOptions;

  constructor(options: FfmpegAssemblerOptions) {
    this.options = options;
  }

  async assemble(request: VideoAssembleRequest): Promise<VideoAssembleResult> {
    const outKey = storageKeyOrRefuse(request.outKey);
    const posterKey = videoPosterKey(outKey);
    const plan = await planAssembly(request, this.options.measureText ?? measureWithSharp);

    const scratch = await this.#scratchDirectory();
    try {
      await this.#prepare(scratch, plan);
      await this.#ffmpeg(plan.args, scratch, "assembling the video");
      const video = await readOutput(scratch, OUTPUT_VIDEO);
      await this.#ffmpeg(plan.posterArgs, scratch, "extracting the poster");
      const poster = await sharp(await readOutput(scratch, OUTPUT_POSTER))
        .jpeg({ quality: POSTER_JPEG_QUALITY })
        .toBuffer();
      await this.#upload(outKey, video, "video/mp4");
      await this.#upload(posterKey, poster, "image/jpeg");
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
    }
    return {
      storageKey: outKey,
      durationSec: plan.durationSec,
      posterKey,
      overlaysBurned: true,
      clipDurationsSec: request.clips.map((clip) => clip.durationSec),
    };
  }

  async #scratchDirectory(): Promise<string> {
    try {
      return await mkdtemp(path.join(this.options.tmpDir ?? tmpdir(), "enmo-video-"));
    } catch (error) {
      throw new VideoAssemblyError(`Could not create a scratch directory: ${messageOf(error)}`, {
        retryable: true,
        cause: error,
      });
    }
  }

  /** The clips, the brand fonts and one text file per overlay line, under their plan names. */
  async #prepare(scratch: string, plan: AssemblyPlan): Promise<void> {
    for (const clip of plan.clips) {
      await writeFile(path.join(scratch, clip.name), await this.#clipBytes(clip));
    }
    for (const { font, name } of plan.fonts) {
      await copyFile(brandFontFile(font), path.join(scratch, name));
    }
    for (const { name, text } of plan.texts) {
      await writeFile(path.join(scratch, name), text, "utf8");
    }
  }

  async #clipBytes({ clip }: ScratchClip): Promise<Uint8Array> {
    const scene = `the clip of scene ${clip.sceneIndex}`;
    if (clip.storageKey) {
      let stored;
      try {
        stored = await this.options.storage.get(clip.storageKey);
      } catch (error) {
        throw new VideoAssemblyError(`Could not read ${scene} from storage: ${messageOf(error)}`, {
          retryable: true,
          cause: error,
        });
      }
      if (!stored) {
        throw new VideoAssemblyError(
          `${capitalise(scene)} (${clip.storageKey}) is not in storage`,
          {
            retryable: false,
          },
        );
      }
      return stored.body;
    }
    let response: Response;
    try {
      response = await this.options.fetch(clip.url!, {
        signal: AbortSignal.timeout(CLIP_FETCH_TIMEOUT_MS),
      });
    } catch (error) {
      throw new VideoAssemblyError(`Could not download ${scene}: ${messageOf(error)}`, {
        retryable: true,
        cause: error,
      });
    }
    if (!response.ok) {
      const status = response.status;
      throw new VideoAssemblyError(`Downloading ${scene} answered ${status}`, {
        retryable: status === 408 || status === 429 || status >= 500,
      });
    }
    return new Uint8Array(await response.arrayBuffer());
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

  async #upload(key: string, body: Uint8Array, contentType: string): Promise<void> {
    try {
      await this.options.storage.put(key, body, contentType);
    } catch (error) {
      throw new VideoAssemblyError(`Could not store ${key}: ${messageOf(error)}`, {
        retryable: true,
        cause: error,
      });
    }
  }
}

function storageKeyOrRefuse(key: string): string {
  try {
    return assertStorageKey(key);
  } catch (error) {
    throw new VideoAssemblyError(messageOf(error), { retryable: false, cause: error });
  }
}

/** A relative FFMPEG_PATH is resolved before ffmpeg runs in the scratch directory. */
function resolveCommand(ffmpegPath: string): string {
  return ffmpegPath.includes(path.sep) && !path.isAbsolute(ffmpegPath)
    ? path.resolve(ffmpegPath)
    : ffmpegPath;
}

async function readOutput(scratch: string, name: string): Promise<Buffer> {
  const file = path.join(scratch, name);
  const size = await stat(file).then(
    (info) => info.size,
    () => 0,
  );
  if (size === 0) {
    throw new VideoAssemblyError(`ffmpeg exited cleanly but wrote no ${name}`, {
      retryable: false,
    });
  }
  return readFile(file);
}

interface FfmpegRun {
  spawn: SpawnFunction;
  command: string;
  args: readonly string[];
  cwd: string;
  timeoutMs: number;
  /** For messages: "assembling the video". */
  doing: string;
}

/** Runs ffmpeg to completion; a failure says why, with the end of what ffmpeg printed. */
function runFfmpeg(run: FfmpegRun): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (error?: VideoAssemblyError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };

    let child: ChildProcess;
    try {
      child = run.spawn(run.command, [...run.args], {
        cwd: run.cwd,
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      reject(spawnFailure(run, error));
      return;
    }

    let stderr = "";
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_TAIL_CHARS * 4);
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, run.timeoutMs);

    child.once("error", (error) => settle(spawnFailure(run, error)));
    child.once("close", (code: number | null, signal: NodeJS.Signals | null) => {
      if (code === 0) {
        settle();
        return;
      }
      const printed = stderr.trim().slice(-STDERR_TAIL_CHARS);
      const how = timedOut
        ? `timed out after ${run.timeoutMs} ms`
        : signal
          ? `was killed by ${signal}`
          : `exited with ${code}`;
      settle(
        new VideoAssemblyError(`ffmpeg ${how} while ${run.doing}${printed ? `: ${printed}` : ""}`, {
          // A deterministic error on the same inputs fails the same way again; a kill or ffmpeg's
          // own interrupted exit (255) may not.
          retryable: timedOut || signal !== null || code === 255,
        }),
      );
    });
  });
}

function spawnFailure(run: FfmpegRun, error: unknown): VideoAssemblyError {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOENT") {
    return new VideoAssemblyError(`FFMPEG_PATH ${run.command} was not found`, {
      retryable: false,
      cause: error,
    });
  }
  if (code === "EACCES") {
    return new VideoAssemblyError(`FFMPEG_PATH ${run.command} is not executable`, {
      retryable: false,
      cause: error,
    });
  }
  return new VideoAssemblyError(`Could not start ffmpeg: ${messageOf(error)}`, {
    retryable: true,
    cause: error,
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
