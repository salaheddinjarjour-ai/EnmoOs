import type { ChildProcess, spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { Storage } from "../storage/types";
import {
  OUTPUT_POSTER,
  OUTPUT_VIDEO,
  STILL_SIZE,
  planAssembly,
  type AssemblyPlan,
  type ScratchClip,
} from "./ffmpeg-args";
import { measureWithSharp, renderOverlayImage, type TextMeasure } from "./ffmpeg-overlay";
import { messageOf, readClipBytes, storageKeyOrRefuse } from "./sources";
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
 * scenes, stills pushing slowly, scales to 1080×1920 at 30 fps (H.264 High, yuv420p, +faststart, a
 * silent AAC track), burns each scene's overlay in as an image sharp set in the brand TTFs inside
 * the 9:16 safe zone, writes a JPEG poster of the first frame, and uploads both. ffmpeg runs through an injected spawn so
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
/** The poster's JPEG quality, as the Adapter's frames. */
const POSTER_JPEG_QUALITY = 90;
/** How much of ffmpeg's stderr a failure quotes. */
const STDERR_TAIL_CHARS = 1_200;
/**
 * What ffmpeg prints when the host refused it a thread or memory (EAGAIN, ENOMEM): a shared host
 * that caps an account's processes does this while other work is running, and the same request
 * passes once it is done. Live on 17 Nov 2026: "pthread_create failed: Resource temporarily
 * unavailable", which escalated a video that a retry would have made.
 */
const RESOURCE_SHORTAGE =
  /pthread_create failed|Resource temporarily unavailable|Cannot allocate memory/i;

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
      // ffmpeg joins clips; it renders no composition (a design is the Remotion engine's).
      composition: null,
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

  /** The clips and each overlay's image, under their plan names. */
  async #prepare(scratch: string, plan: AssemblyPlan): Promise<void> {
    for (const clip of plan.clips) {
      const bytes = await this.#clipBytes(clip);
      await writeFile(
        path.join(scratch, clip.name),
        clip.still ? await stillAsPng(clip, bytes) : bytes,
      );
    }
    for (const { name, layout, align } of plan.overlays) {
      await writeFile(
        path.join(scratch, name),
        await renderOverlayImage(layout, align, plan.colours),
      );
    }
  }

  #clipBytes({ clip }: ScratchClip): Promise<Uint8Array> {
    return readClipBytes(clip, this.options);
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

/**
 * A still as a PNG at the size it is pushed at: stills arrive as WebP or JPEG, and an old static
 * ffmpeg may not read every WebP, while the sharp that wrote them can.
 */
async function stillAsPng({ clip }: ScratchClip, bytes: Uint8Array): Promise<Buffer> {
  try {
    return await sharp(bytes)
      .resize({ ...STILL_SIZE, fit: "inside" })
      .png({ compressionLevel: 1 })
      .toBuffer();
  } catch (error) {
    throw new VideoAssemblyError(
      `The still of scene ${clip.sceneIndex} can't be read: ${messageOf(error)}`,
      { retryable: false, cause: error },
    );
  }
}

/** A relative FFMPEG_PATH is resolved before ffmpeg runs in the scratch directory. */
export function resolveCommand(ffmpegPath: string): string {
  return ffmpegPath.includes(path.sep) && !path.isAbsolute(ffmpegPath)
    ? path.resolve(ffmpegPath)
    : ffmpegPath;
}

export async function readOutput(scratch: string, name: string): Promise<Buffer> {
  const file = path.join(scratch, name);
  const size = await stat(file).then(
    (info) => info.size,
    () => 0,
  );
  if (size === 0) {
    throw new VideoAssemblyError(`ffmpeg exited cleanly but wrote no ${name}`, {
      retryable: false,
      infrastructure: true,
    });
  }
  return readFile(file);
}

export interface FfmpegRun {
  spawn: SpawnFunction;
  command: string;
  args: readonly string[];
  cwd: string;
  timeoutMs: number;
  /** After the kill, how long to wait for the process to report that it is gone. Default 5 s. */
  killGraceMs?: number;
  /** For messages: "assembling the video". */
  doing: string;
}

/** How long a killed ffmpeg gets to close before the run is given up on anyway. */
export const FFMPEG_KILL_GRACE_MS = 5_000;

/**
 * The only variables ffmpeg is started with: where to find programs and libraries, where temp files
 * go, and what fonts, locale and (on Windows) the system directory need. process.env also holds the
 * database URL, the storage keys, the session secret and the model keys, and ffmpeg parses files
 * that came from outside, so none of that is passed on.
 */
const FFMPEG_ENV_NAMES = [
  "PATH",
  "LD_LIBRARY_PATH",
  "HOME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "XDG_CACHE_HOME",
  "FONTCONFIG_PATH",
  "FONTCONFIG_FILE",
  "LANG",
  "LC_ALL",
  "SYSTEMROOT",
] as const;

/** ffmpeg's environment: the names above that are set in `source` (process.env by default). */
export function ffmpegEnvironment(
  source: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of FFMPEG_ENV_NAMES) {
    const value = source[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/**
 * Runs ffmpeg to completion; a failure says why, with the end of what ffmpeg printed. A run that
 * takes longer than `timeoutMs` is killed (SIGKILL) and fails; if the process doesn't even report
 * closing within `killGraceMs` of that, the run fails anyway so a caller is never held for ever.
 */
export function runFfmpeg(run: FfmpegRun): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const settle = (error?: VideoAssemblyError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      if (error) reject(error);
      else resolve();
    };

    let child: ChildProcess;
    try {
      child = run.spawn(run.command, [...run.args], {
        cwd: run.cwd,
        env: ffmpegEnvironment(),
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
    const failure = (code: number | null, signal: NodeJS.Signals | null) => {
      const printed = stderr.trim().slice(-STDERR_TAIL_CHARS);
      const how = timedOut
        ? `timed out after ${run.timeoutMs} ms`
        : signal
          ? `was killed by ${signal}`
          : `exited with ${code}`;
      return new VideoAssemblyError(
        `ffmpeg ${how} while ${run.doing}${printed ? `: ${printed}` : ""}`,
        {
          // A deterministic error on the same inputs fails the same way again; a kill, ffmpeg's
          // own interrupted exit (255) or a host out of threads or memory for the moment may not.
          retryable: timedOut || signal !== null || code === 255 || RESOURCE_SHORTAGE.test(stderr),
        },
      );
    };
    let graceTimer: NodeJS.Timeout | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      graceTimer = setTimeout(
        () => settle(failure(null, "SIGKILL")),
        run.killGraceMs ?? FFMPEG_KILL_GRACE_MS,
      );
    }, run.timeoutMs);

    child.once("error", (error) => settle(spawnFailure(run, error)));
    child.once("close", (code: number | null, signal: NodeJS.Signals | null) => {
      if (code === 0) {
        settle();
        return;
      }
      settle(failure(code, signal));
    });
  });
}

function spawnFailure(run: FfmpegRun, error: unknown): VideoAssemblyError {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOENT") {
    return new VideoAssemblyError(`FFMPEG_PATH ${run.command} was not found`, {
      retryable: false,
      infrastructure: true,
      cause: error,
    });
  }
  if (code === "EACCES") {
    return new VideoAssemblyError(`FFMPEG_PATH ${run.command} is not executable`, {
      retryable: false,
      infrastructure: true,
      cause: error,
    });
  }
  return new VideoAssemblyError(`Could not start ffmpeg: ${messageOf(error)}`, {
    retryable: true,
    cause: error,
  });
}
