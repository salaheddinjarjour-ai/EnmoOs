import { access, constants, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  REEL_BUNDLE_DIR,
  REEL_COMPOSITION_ID,
  REEL_POSTER_FRAME,
  ReelPropsError,
  toReelProps,
  type ReelProps,
} from "@enmo/motion/props";
import type * as RemotionRenderer from "@remotion/renderer";
import type { HeadlessBrowser } from "@remotion/renderer";
import { extensionForMimeType } from "../storage/keys";
import type { Storage } from "../storage/types";
import { clipMimeType } from "./ffmpeg-args";
import { serveScratchDirectory, type ScratchServer } from "./scratch-server";
import { messageOf, readClipBytes, storageKeyOrRefuse } from "./sources";
import {
  VideoAssemblyError,
  videoPosterKey,
  type VideoAssembleRequest,
  type VideoAssembleResult,
  type VideoAssembler,
  type VideoClip,
} from "./types";

/*
 * RemotionAssembler (VIDEO_ASSEMBLER=remotion): a video variant's scenes rendered as @enmo/motion's
 * EnmoReel composition in a headless Chromium: every clip in scene order (stills with a slow push),
 * crossfades on ENMO's ease, each scene's overlay animated in the brand fonts inside the 9:16 safe
 * zone, and an end card with the client's name. H.264 High, yuv420p (BT.709), CRF 20, 30 fps,
 * 1080×1920, with a silent AAC track, and a JPEG poster from frame 15; both go to Storage.
 *
 * It renders from the Remotion bundle `pnpm --filter @enmo/motion build` writes once
 * (packages/motion/build), so no webpack runs per render. The clips are copied into a scratch
 * directory and served to the browser from 127.0.0.1 while the render runs (scratch-server.ts). One
 * browser serves selectComposition, renderMedia and renderStill; the whole render is bounded by
 * REMOTION_TIMEOUT_MS, and a process runs one render at a time. The browser is REMOTION_BROWSER_EXECUTABLE, else the Chrome Headless Shell
 * Remotion downloads on first use (ensureBrowser). @remotion/renderer is only imported on the
 * first render, so the API boots without loading it. The scratch directory, the server and the
 * browser are gone however the render ends.
 */

type Renderer = typeof RemotionRenderer;

export interface RemotionAssemblerOptions {
  storage: Storage;
  /** For clips that only have a URL. */
  fetch: typeof globalThis.fetch;
  /** REMOTION_BROWSER_EXECUTABLE; null uses Remotion's own Chrome Headless Shell. */
  browserExecutable: string | null;
  /** REMOTION_CONCURRENCY: frames rendered in parallel (browser tabs). */
  concurrency: number;
  /** REMOTION_TIMEOUT_MS: how long one render (browser, frames, poster) may take. */
  timeoutMs: number;
  /** REMOTION_LICENSE_KEY: a Remotion company licence key; null sends nothing to Remotion. */
  licenseKey?: string | null;
  /** The Remotion bundle (a directory with index.html); packages/motion/build by default. */
  serveUrl?: string;
  /** Scratch directory for clips and outputs; the OS temp directory by default. */
  tmpDir?: string;
}

export const REMOTION_DEFAULT_CONCURRENCY = 1;
export const REMOTION_DEFAULT_TIMEOUT_MS = 180_000;
/** How long one delayRender (a font, an image, a video frame) may hold a frame back. */
const DELAY_RENDER_TIMEOUT_MS = 60_000;
/** Frames are captured as JPEG before encoding; the poster is a JPEG at the Adapter's quality. */
const JPEG_QUALITY = 90;
const CRF = 20;
const OUTPUT_VIDEO = "reel.mp4";
const OUTPUT_POSTER = "poster.jpg";

/**
 * Failures of the input rather than of the machine: the props, the bundle, or media the browser
 * can't decode. The same request fails the same way again.
 */
const PERMANENT_FAILURE =
  /invalid reel props|could not find composition|error loading image|no video stream|invalid data found|could not decode|unsupported codec|moov atom not found|could not extract frame/i;

let resolvedBundleDir: string | undefined;

/**
 * packages/motion/build, resolved through the package's own name (as fontsDir() resolves the
 * fonts): in apps/api's tsup bundle import.meta.url is dist/*.js, and @enmo/motion still resolves.
 */
export function reelBundleDir(): string {
  resolvedBundleDir ??= path.join(
    path.dirname(createRequire(import.meta.url).resolve("@enmo/motion/package.json")),
    REEL_BUNDLE_DIR,
  );
  return resolvedBundleDir;
}

/** The scratch file name of a clip: its position in the reel and its type's extension. */
export function clipFileName(clip: VideoClip, position: number): string {
  const number = String(position).padStart(2, "0");
  return `clip-${number}.${extensionForMimeType(clipMimeType(clip))}`;
}

class RenderTimeout extends Error {
  override readonly name = "RenderTimeout";
}

/** Bounds a render: after `ms`, `expired` rejects and `onExpire` callbacks run (cancel, close). */
class Deadline {
  readonly expired: Promise<never>;
  timedOut = false;
  readonly #timer: NodeJS.Timeout;
  readonly #onExpire: (() => void)[] = [];

  constructor(readonly ms: number) {
    let reject!: (error: Error) => void;
    this.expired = new Promise<never>((_, rejectExpired) => {
      reject = rejectExpired;
    });
    // Nothing may be waiting on it when it fires.
    this.expired.catch(() => undefined);
    this.#timer = setTimeout(() => {
      this.timedOut = true;
      for (const callback of this.#onExpire) callback();
      reject(new RenderTimeout(`Remotion timed out after ${ms} ms`));
    }, ms);
  }

  onExpire(callback: () => void): void {
    this.#onExpire.push(callback);
  }

  /** `step`, unless the deadline passes first. */
  race<T>(step: Promise<T>): Promise<T> {
    return Promise.race([step, this.expired]);
  }

  stop(): void {
    clearTimeout(this.#timer);
  }
}

export class RemotionAssembler implements VideoAssembler {
  readonly name = "remotion" as const;
  readonly options: RemotionAssemblerOptions;
  /**
   * Renders queue up and run one at a time in a process: each is a Chromium with
   * REMOTION_CONCURRENCY tabs, and the media queue may hand over several videos at once.
   */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: RemotionAssemblerOptions) {
    this.options = options;
  }

  assemble(request: VideoAssembleRequest): Promise<VideoAssembleResult> {
    const render = this.#queue.then(() => this.#assemble(request));
    this.#queue = render.catch(() => undefined);
    return render;
  }

  async #assemble(request: VideoAssembleRequest): Promise<VideoAssembleResult> {
    const outKey = storageKeyOrRefuse(request.outKey);
    const posterKey = videoPosterKey(outKey);
    refuseUnplayableClips(request.clips);
    const serveUrl = await this.#serveUrl();
    const browserExecutable = await this.#browserExecutable();

    const scratch = await scratchDirectory(this.options.tmpDir);
    let server: ScratchServer | undefined;
    let deadline: Deadline | undefined;
    let durationSec: number;
    try {
      const names = request.clips.map(clipFileName);
      for (const [position, clip] of request.clips.entries()) {
        const bytes = await readClipBytes(clip, this.options);
        await writeFile(path.join(scratch, names[position]!), bytes);
      }
      server = await serveScratchDirectory(scratch);
      const props = reelProps(request, names.map(server.urlOf));
      const renderer = await loadRenderer();

      deadline = new Deadline(this.options.timeoutMs);
      durationSec = await this.#render(renderer, deadline, {
        serveUrl,
        browserExecutable,
        props,
        video: path.join(scratch, OUTPUT_VIDEO),
        poster: path.join(scratch, OUTPUT_POSTER),
      });
      await this.#upload(outKey, await readOutput(scratch, OUTPUT_VIDEO), "video/mp4");
      await this.#upload(posterKey, await readOutput(scratch, OUTPUT_POSTER), "image/jpeg");
    } catch (error) {
      throw renderFailure(error, deadline);
    } finally {
      deadline?.stop();
      await server?.close();
      await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
    }
    return {
      storageKey: outKey,
      durationSec,
      posterKey,
      overlaysBurned: true,
      clipDurationsSec: request.clips.map((clip) => clip.durationSec),
    };
  }

  /** Opens one browser for the whole render and returns the reel's length in seconds. */
  async #render(
    renderer: Renderer,
    deadline: Deadline,
    job: {
      serveUrl: string;
      browserExecutable: string | null;
      props: ReelProps;
      video: string;
      poster: string;
    },
  ): Promise<number> {
    const { serveUrl, browserExecutable, props } = job;
    const { cancelSignal, cancel } = renderer.makeCancelSignal();
    deadline.onExpire(cancel);
    const common = {
      serveUrl,
      inputProps: props,
      browserExecutable,
      chromiumOptions: {},
      timeoutInMilliseconds: DELAY_RENDER_TIMEOUT_MS,
      logLevel: "error",
    } as const;
    const licenseKey = this.options.licenseKey ?? null;

    // Only with Remotion's own browser: it is downloaded once, then found where it was put.
    if (browserExecutable === null) {
      await deadline.race(renderer.ensureBrowser({ logLevel: "error" }));
    }
    const opening = renderer.openBrowser("chrome", {
      browserExecutable,
      chromiumOptions: common.chromiumOptions,
      logLevel: common.logLevel,
    });
    let browser: HeadlessBrowser;
    try {
      browser = await deadline.race(opening);
    } catch (error) {
      // A browser that only opens after the deadline is closed as soon as it does.
      opening.then((late) => late.close({ silent: true })).catch(() => undefined);
      throw error;
    }
    deadline.onExpire(() => void browser.close({ silent: true }).catch(() => undefined));
    try {
      const composition = await deadline.race(
        renderer.selectComposition({
          ...common,
          id: REEL_COMPOSITION_ID,
          puppeteerInstance: browser,
        }),
      );
      await deadline.race(
        renderer.renderMedia({
          ...common,
          composition,
          puppeteerInstance: browser,
          cancelSignal,
          codec: "h264",
          audioCodec: "aac",
          // Reels carry a (silent) audio track, as FfmpegAssembler's do.
          enforceAudioTrack: true,
          pixelFormat: "yuv420p",
          colorSpace: "bt709",
          crf: CRF,
          x264Preset: "medium",
          imageFormat: "jpeg",
          jpegQuality: JPEG_QUALITY,
          concurrency: this.options.concurrency,
          outputLocation: job.video,
          overwrite: true,
          licenseKey,
        }),
      );
      await deadline.race(
        renderer.renderStill({
          ...common,
          composition,
          puppeteerInstance: browser,
          cancelSignal,
          frame: Math.min(REEL_POSTER_FRAME, composition.durationInFrames - 1),
          imageFormat: "jpeg",
          jpegQuality: JPEG_QUALITY,
          output: job.poster,
          overwrite: true,
          licenseKey,
        }),
      );
      return composition.durationInFrames / composition.fps;
    } finally {
      await browser.close({ silent: true }).catch(() => undefined);
    }
  }

  /** The pre-built bundle, or a permanent failure: rendering without it can't work. */
  async #serveUrl(): Promise<string> {
    const dir = this.options.serveUrl ?? reelBundleDir();
    const index = await stat(path.join(dir, "index.html")).catch(() => null);
    if (!index?.isFile()) {
      throw new VideoAssemblyError(
        `The Remotion bundle is missing (${dir}); build it with \`pnpm --filter @enmo/motion build\``,
        { retryable: false },
      );
    }
    return dir;
  }

  /** REMOTION_BROWSER_EXECUTABLE, checked before anything starts; null for Remotion's own. */
  async #browserExecutable(): Promise<string | null> {
    const executable = this.options.browserExecutable;
    if (executable === null) return null;
    const resolved = path.resolve(executable);
    try {
      await access(resolved, constants.X_OK);
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException | null)?.code === "ENOENT";
      throw new VideoAssemblyError(
        `REMOTION_BROWSER_EXECUTABLE ${executable} ${missing ? "was not found" : "is not executable"}`,
        { retryable: false, cause: error },
      );
    }
    return resolved;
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

async function loadRenderer(): Promise<Renderer> {
  try {
    return await import("@remotion/renderer");
  } catch (error) {
    throw new VideoAssemblyError(`Could not load @remotion/renderer: ${messageOf(error)}`, {
      retryable: false,
      cause: error,
    });
  }
}

/** What no render can fix, refused before any download: no clips, a clip without file or length. */
function refuseUnplayableClips(clips: readonly VideoClip[]): void {
  if (clips.length === 0) {
    throw new VideoAssemblyError("A video variant needs at least one clip", { retryable: false });
  }
  for (const clip of clips) {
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
  }
}

/** The EnmoReel props for the request, each clip loaded from `urls` (the scratch server). */
function reelProps(request: VideoAssembleRequest, urls: readonly string[]): ReelProps {
  return toReelProps({
    clips: request.clips.map((clip, position) => ({
      sceneIndex: clip.sceneIndex,
      kind: clip.kind,
      mimeType: clipMimeType(clip),
      src: urls[position]!,
      durationSec: clip.durationSec,
      renderedSec: clip.renderedSec,
    })),
    overlays: request.overlays,
    fonts: request.fonts,
    palette: request.palette,
    brandName: request.brandName ?? null,
  });
}

async function scratchDirectory(tmpDir: string | undefined): Promise<string> {
  try {
    return await mkdtemp(path.join(tmpDir ?? tmpdir(), "enmo-reel-"));
  } catch (error) {
    throw new VideoAssemblyError(`Could not create a scratch directory: ${messageOf(error)}`, {
      retryable: true,
      cause: error,
    });
  }
}

async function readOutput(scratch: string, name: string): Promise<Buffer> {
  const file = path.join(scratch, name);
  const size = await stat(file).then(
    (info) => info.size,
    () => 0,
  );
  if (size === 0) {
    throw new VideoAssemblyError(`Remotion finished but wrote no ${name}`, { retryable: true });
  }
  return readFile(file);
}

/**
 * Any failure as a VideoAssemblyError: bad props and undecodable media are permanent; a timeout,
 * a crashed or unreachable browser and anything unrecognised may pass, so they are retryable.
 */
function renderFailure(error: unknown, deadline?: Deadline): VideoAssemblyError {
  if (error instanceof VideoAssemblyError) return error;
  if (deadline?.timedOut || error instanceof RenderTimeout) {
    return new VideoAssemblyError(`Remotion timed out after ${deadline?.ms ?? "?"} ms`, {
      retryable: true,
      cause: error,
    });
  }
  const message = messageOf(error);
  if (error instanceof ReelPropsError || PERMANENT_FAILURE.test(message)) {
    return new VideoAssemblyError(`Remotion could not render the reel: ${message}`, {
      retryable: false,
      cause: error,
    });
  }
  return new VideoAssemblyError(`Remotion failed: ${message}`, { retryable: true, cause: error });
}
