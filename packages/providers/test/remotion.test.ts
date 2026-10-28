import { chmod, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  REEL_BLOCK_MAX_HEIGHT,
  REEL_SAFE_ZONE,
  REEL_SCRIM_OPACITY,
  REEL_TEXT_STYLES,
  designedPosterFrame,
  estimateTextWidth,
  type DesignedProps,
  type ReelProps,
} from "@enmo/motion/props";
import * as renderer from "@remotion/renderer";
import { DEFAULT_VISUAL_STYLE, type BrandFont } from "@enmo/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LocalStorage,
  NoopAssembler,
  OVERLAY_SAFE_ZONES,
  REMOTION_DEFAULT_CONCURRENCY,
  REMOTION_DEFAULT_TIMEOUT_MS,
  RemotionAssembler,
  VideoAssemblyError,
  clipFileName,
  createVideoAssembler,
  reelBundleDir,
  videoAssemblerNameFor,
  type RemotionAssemblerOptions,
  type Storage,
  type VideoAssembleRequest,
  type VideoClip,
} from "../src";
import {
  VIDEO_SAFE_ZONE,
  VIDEO_SCRIM_OPACITY,
  VIDEO_TEXT_STYLES,
  measureWithSharp,
} from "../src/video/ffmpeg-overlay";
import { serveScratchDirectory } from "../src/video/scratch-server";
import { designSpec } from "./contact-sheet.test";

/*
 * RemotionAssembler with @remotion/renderer mocked: which clips it serves to the browser, the exact
 * options selectComposition, renderMedia and renderStill get, what goes to Storage, how failures
 * are sorted into retryable and permanent, and that nothing is left behind. The real render is
 * remotion-render.test.ts.
 */

vi.mock("@remotion/renderer", () => ({
  ensureBrowser: vi.fn(),
  openBrowser: vi.fn(),
  selectComposition: vi.fn(),
  renderMedia: vi.fn(),
  renderStill: vi.fn(),
  makeCancelSignal: vi.fn(),
}));

const mocked = vi.mocked(renderer);

const PNG = Buffer.from("89504e470d0a1a0a-still", "utf8");
const MP4 = Buffer.from("000000186674797069736f6d-clip", "utf8");
const VIDEO_OUT = Buffer.from("rendered-mp4");
const POSTER_OUT = Buffer.from("rendered-jpeg");

let dir: string;
let storage: LocalStorage;
let bundle: string;
let tmp: string;
let browser: { close: ReturnType<typeof vi.fn> };
let cancel: ReturnType<typeof vi.fn>;
/** What the clips' URLs answered while renderMedia ran. */
let served: { src: string; status: number; body: string }[];
/** What a designed reel's music URL answered while renderMedia ran. */
let servedMusic: string[];

function clip(sceneIndex: number, overrides: Partial<VideoClip> = {}): VideoClip {
  return {
    sceneIndex,
    kind: "VIDEO",
    storageKey: `clients/c1/assets/clip${sceneIndex}.mp4`,
    url: null,
    mimeType: "video/mp4",
    durationSec: 2,
    renderedSec: 1.5,
    posterKey: null,
    ...overrides,
  };
}

function request(overrides: Partial<VideoAssembleRequest> = {}): VideoAssembleRequest {
  return {
    clips: [
      clip(0, { kind: "IMAGE", storageKey: "clients/c1/assets/still0.png", mimeType: "image/png" }),
      clip(1),
    ],
    overlays: [
      {
        sceneIndex: 0,
        text: "Iftar, iced.",
        position: "bottom",
        align: "left",
        style: "headline",
        scrim: "soft",
      },
      {
        sceneIndex: 1,
        text: "Cold brew for the long evenings",
        position: "center",
        align: "center",
        style: "caption",
        scrim: "none",
      },
    ],
    outKey: "clients/c1/videos/var1-v2.mp4",
    fonts: DEFAULT_VISUAL_STYLE.typography,
    palette: DEFAULT_VISUAL_STYLE.palette,
    brandName: "Café Noor",
    ...overrides,
  };
}

function assembler(overrides: Partial<RemotionAssemblerOptions> = {}): RemotionAssembler {
  return new RemotionAssembler({
    storage,
    fetch: globalThis.fetch,
    browserExecutable: null,
    concurrency: 2,
    timeoutMs: 30_000,
    serveUrl: bundle,
    tmpDir: tmp,
    ...overrides,
  });
}

function composition(durationInFrames: number) {
  return { id: "EnmoReel", width: 1080, height: 1920, fps: 30, durationInFrames };
}

async function reject(promise: Promise<unknown>): Promise<VideoAssemblyError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(VideoAssemblyError);
  return error as VideoAssemblyError;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "enmo-remotion-"));
  storage = new LocalStorage({ dir: path.join(dir, "files"), publicBaseUrl: "http://x/files" });
  await storage.put("clients/c1/assets/still0.png", PNG, "image/png");
  await storage.put("clients/c1/assets/clip1.mp4", MP4, "video/mp4");
  bundle = path.join(dir, "bundle");
  await mkdir(bundle);
  await writeFile(path.join(bundle, "index.html"), "<!doctype html>");
  tmp = path.join(dir, "tmp");
  await mkdir(tmp);

  served = [];
  servedMusic = [];
  browser = { close: vi.fn(() => Promise.resolve()) };
  cancel = vi.fn();
  mocked.makeCancelSignal.mockReturnValue({
    cancelSignal: () => undefined,
    cancel,
  } as unknown as ReturnType<typeof renderer.makeCancelSignal>);
  mocked.ensureBrowser.mockResolvedValue({ type: "local-puppeteer-browser", path: "/x" });
  mocked.openBrowser.mockResolvedValue(browser as unknown as renderer.HeadlessBrowser);
  mocked.selectComposition.mockImplementation((options) => {
    const props = options.inputProps as ReelProps;
    const frames = props.scenes.reduce((sum, scene) => sum + scene.durationInFrames, 0);
    return Promise.resolve({
      ...composition(frames + (props.endCard ? 45 : 0)),
      props,
    } as unknown as Awaited<ReturnType<typeof renderer.selectComposition>>);
  });
  mocked.renderMedia.mockImplementation(async (options) => {
    const props = options.inputProps as ReelProps | DesignedProps;
    for (const scene of props.scenes) {
      const response = await fetch(scene.src);
      served.push({ src: scene.src, status: response.status, body: await response.text() });
    }
    if ("musicSrc" in props && props.musicSrc) {
      servedMusic.push(await (await fetch(props.musicSrc)).text());
    }
    await writeFile(options.outputLocation!, VIDEO_OUT);
    return { buffer: null, slowestFrames: [], contentType: "video/mp4" };
  });
  mocked.renderStill.mockImplementation(async (options) => {
    await writeFile(options.output!, POSTER_OUT);
    return { buffer: null, contentType: "image/jpeg" };
  });
});

afterEach(async () => {
  vi.clearAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe("RemotionAssembler", () => {
  it("renders the reel from the bundle with the exact encoding options, then stores it and its poster", async () => {
    const result = await assembler({ licenseKey: "rm-company-key" }).assemble(request());

    expect(result).toEqual({
      composition: "EnmoReel",
      storageKey: "clients/c1/videos/var1-v2.mp4",
      durationSec: (60 + 60 + 45) / 30,
      posterKey: "clients/c1/videos/var1-v2-poster.jpg",
      overlaysBurned: true,
      clipDurationsSec: [2, 2],
    });
    expect((await storage.get(result.storageKey!))?.body).toEqual(VIDEO_OUT);
    expect((await storage.get(result.posterKey!))?.body).toEqual(POSTER_OUT);

    // Remotion's own browser, fetched once; one browser for the whole render.
    expect(mocked.ensureBrowser).toHaveBeenCalledWith({ logLevel: "error" });
    expect(mocked.openBrowser).toHaveBeenCalledTimes(1);
    expect(mocked.openBrowser).toHaveBeenCalledWith("chrome", {
      browserExecutable: null,
      chromiumOptions: {},
      logLevel: "error",
    });

    const props = mocked.selectComposition.mock.calls[0]![0].inputProps as ReelProps;
    expect(mocked.selectComposition).toHaveBeenCalledWith({
      serveUrl: bundle,
      id: "EnmoReel",
      inputProps: props,
      puppeteerInstance: browser,
      browserExecutable: null,
      chromiumOptions: {},
      timeoutInMilliseconds: 60_000,
      logLevel: "error",
    });
    const selected = (await mocked.selectComposition.mock.results[0]!.value) as unknown;
    expect(mocked.renderMedia).toHaveBeenCalledWith({
      serveUrl: bundle,
      composition: selected,
      inputProps: props,
      puppeteerInstance: browser,
      browserExecutable: null,
      chromiumOptions: {},
      timeoutInMilliseconds: 60_000,
      logLevel: "error",
      cancelSignal: expect.any(Function) as unknown,
      codec: "h264",
      audioCodec: "aac",
      enforceAudioTrack: true,
      pixelFormat: "yuv420p",
      colorSpace: "bt709",
      crf: 20,
      x264Preset: "medium",
      imageFormat: "jpeg",
      jpegQuality: 90,
      concurrency: 2,
      outputLocation: expect.stringMatching(/enmo-reel-[^/]+\/reel\.mp4$/) as unknown,
      overwrite: true,
      licenseKey: "rm-company-key",
    });
    expect(mocked.renderStill).toHaveBeenCalledWith({
      serveUrl: bundle,
      composition: selected,
      inputProps: props,
      puppeteerInstance: browser,
      browserExecutable: null,
      chromiumOptions: {},
      timeoutInMilliseconds: 60_000,
      logLevel: "error",
      cancelSignal: expect.any(Function) as unknown,
      frame: 15,
      imageFormat: "jpeg",
      jpegQuality: 90,
      output: expect.stringMatching(/enmo-reel-[^/]+\/poster\.jpg$/) as unknown,
      overwrite: true,
      licenseKey: "rm-company-key",
    });
    expect(browser.close).toHaveBeenCalled();
  });

  it("serves each clip to the browser from 127.0.0.1 and describes the scenes in frames", async () => {
    await assembler().assemble(request());
    const props = mocked.selectComposition.mock.calls[0]![0].inputProps as ReelProps;
    expect(props.scenes).toEqual([
      {
        sceneIndex: 0,
        kind: "IMAGE",
        src: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/clip-00\.png$/) as unknown,
        durationInFrames: 60,
        clipFrames: null,
        overlays: [
          {
            text: "Iftar, iced.",
            position: "bottom",
            align: "left",
            style: "headline",
            scrim: "soft",
          },
        ],
      },
      {
        sceneIndex: 1,
        kind: "VIDEO",
        src: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/clip-01\.mp4$/) as unknown,
        durationInFrames: 60,
        clipFrames: 45,
        overlays: [
          {
            text: "Cold brew for the long evenings",
            position: "center",
            align: "center",
            style: "caption",
            scrim: "none",
          },
        ],
      },
    ]);
    expect(props.palette).toEqual(DEFAULT_VISUAL_STYLE.palette);
    expect(props.fonts).toEqual(DEFAULT_VISUAL_STYLE.typography);
    expect(props.endCard).toEqual({ name: "Café Noor" });
    // While the render ran, the browser could load both files; afterwards the server is gone.
    expect(served.map(({ status, body }) => [status, body])).toEqual([
      [200, PNG.toString()],
      [200, MP4.toString()],
    ]);
    await expect(fetch(props.scenes[0]!.src)).rejects.toThrow();
    expect(await readdir(tmp)).toEqual([]);
  });

  it("downloads a clip that only has a URL", async () => {
    const fetchClip = vi.fn(() => Promise.resolve(new Response(MP4)));
    const only = clip(0, { storageKey: null, url: "https://cdn.example/take.mp4?sig=1" });
    await assembler({ fetch: fetchClip as unknown as typeof fetch }).assemble(
      request({ clips: [only], overlays: [] }),
    );
    expect(fetchClip).toHaveBeenCalledWith("https://cdn.example/take.mp4?sig=1", {
      signal: expect.any(AbortSignal) as unknown,
    });
    expect(served).toEqual([
      {
        src: expect.stringMatching(/\/clip-00\.mp4$/) as unknown,
        status: 200,
        body: MP4.toString(),
      },
    ]);
  });

  it("drives REMOTION_BROWSER_EXECUTABLE when set, without fetching Remotion's browser", async () => {
    const executable = path.join(dir, "headless_shell");
    await writeFile(executable, "#!/bin/sh\n");
    await chmod(executable, 0o755);
    await assembler({ browserExecutable: executable }).assemble(request());
    expect(mocked.ensureBrowser).not.toHaveBeenCalled();
    expect(mocked.openBrowser).toHaveBeenCalledWith("chrome", {
      browserExecutable: executable,
      chromiumOptions: {},
      logLevel: "error",
    });
    expect(mocked.renderMedia.mock.calls[0]![0]).toMatchObject({ browserExecutable: executable });
  });

  it("takes the poster from the last frame of a reel shorter than half a second", async () => {
    await assembler().assemble(
      request({ clips: [clip(1, { durationSec: 0.3 })], overlays: [], brandName: null }),
    );
    expect(mocked.renderStill.mock.calls[0]![0]).toMatchObject({ frame: 8 });
  });

  it("renders one reel at a time in a process", async () => {
    let active = 0;
    let most = 0;
    const render = mocked.renderMedia.getMockImplementation()!;
    mocked.renderMedia.mockImplementation(async (options) => {
      active += 1;
      most = Math.max(most, active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      try {
        return await render(options);
      } finally {
        active -= 1;
      }
    });
    const shared = assembler();
    const outcomes = await Promise.allSettled([
      shared.assemble(request()),
      shared.assemble(request({ outKey: "bad key" })),
      shared.assemble(request({ outKey: "clients/c1/videos/var2-v1.mp4" })),
    ]);
    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      "fulfilled",
      "rejected",
      "fulfilled",
    ]);
    expect(mocked.renderMedia).toHaveBeenCalledTimes(2);
    expect(most).toBe(1);
  });
});

describe("RemotionAssembler with a design (ADR-0005)", () => {
  let musicDir: string;

  beforeEach(async () => {
    musicDir = path.join(dir, "music");
    await mkdir(musicDir);
  });

  /** The assembler pointed at this test's own beds directory. */
  const withBeds = (overrides: Partial<RemotionAssemblerOptions> = {}) =>
    assembler({ musicDir, ...overrides });

  function designed(overrides: Partial<VideoAssembleRequest> = {}): VideoAssembleRequest {
    return request({
      composition: { kind: "designed", spec: designSpec(), musicUrl: null },
      ...overrides,
    });
  }

  it("renders EnmoDesigned from the spec, with the bed served beside the clips", async () => {
    await writeFile(path.join(musicDir, "pulse.m4a"), "aac-bytes");
    const result = await withBeds().assemble(designed());
    expect(result).toMatchObject({
      composition: "EnmoDesigned",
      storageKey: "clients/c1/videos/var1-v2.mp4",
      posterKey: "clients/c1/videos/var1-v2-poster.jpg",
      overlaysBurned: true,
      clipDurationsSec: [2, 2],
    });
    const call = mocked.selectComposition.mock.calls[0]![0];
    expect(call.id).toBe("EnmoDesigned");
    const props = call.inputProps as DesignedProps;
    expect(props.spec).toEqual(designSpec());
    expect(
      props.scenes.map((scene) => [scene.sceneIndex, scene.kind, scene.durationInFrames]),
    ).toEqual([
      [0, "IMAGE", 60],
      [1, "VIDEO", 60],
    ]);
    expect(props.brandName).toBe("Café Noor");
    expect(props.musicSrc).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/music\.m4a$/);
    expect(props.captionFontUrl).toBeNull();
    expect(served.map(({ status }) => status)).toEqual([200, 200]);
    expect(servedMusic).toEqual(["aac-bytes"]);
    // The poster is the first card settled, not frame 15.
    expect(mocked.renderStill.mock.calls[0]![0]).toMatchObject({
      frame: designedPosterFrame(props),
      imageFormat: "jpeg",
    });
    expect(designedPosterFrame(props)).not.toBe(15);
  });

  it("renders a silent designed reel when the bed's file is missing", async () => {
    await withBeds().assemble(designed());
    const props = mocked.selectComposition.mock.calls[0]![0].inputProps as DesignedProps;
    expect(props.musicSrc).toBeNull();
    expect(mocked.selectComposition.mock.calls[0]![0].id).toBe("EnmoDesigned");
  });

  it("refuses a design whose scenes are not the reel's", async () => {
    const spec = designSpec();
    spec.scenes = [spec.scenes[0]!];
    const error = await reject(
      assembler().assemble(request({ composition: { kind: "designed", spec, musicUrl: null } })),
    );
    expect(error.retryable).toBe(false);
    expect(error.message).toMatch(/design is for scenes 0 but the reel has scenes 0, 1/);
    expect(mocked.openBrowser).not.toHaveBeenCalled();
  });

  it("renders the requested frames as half-size PNG stills, one browser for all of them", async () => {
    const stills = await withBeds({ licenseKey: "rm-key" }).renderStills(designed(), [3, 40, 999]);
    expect(stills.map((still) => Buffer.from(still).toString())).toEqual([
      POSTER_OUT.toString(),
      POSTER_OUT.toString(),
      POSTER_OUT.toString(),
    ]);
    expect(mocked.openBrowser).toHaveBeenCalledTimes(1);
    expect(mocked.selectComposition.mock.calls[0]![0].id).toBe("EnmoDesigned");
    expect(mocked.renderMedia).not.toHaveBeenCalled();
    const calls = mocked.renderStill.mock.calls.map(([options]) => options);
    expect(calls.map((options) => options.frame)).toEqual([3, 40, 119]);
    for (const options of calls) {
      expect(options).toMatchObject({
        imageFormat: "png",
        scale: 0.5,
        overwrite: true,
        licenseKey: "rm-key",
        output: expect.stringMatching(/enmo-reel-[^/]+\/still-\d\d\.png$/) as unknown,
      });
    }
    expect(browser.close).toHaveBeenCalled();
    expect(await readdir(tmp)).toEqual([]);
    // Without a design the stills come from EnmoReel.
    await assembler().renderStills(request(), [0]);
    expect(mocked.selectComposition.mock.calls.at(-1)![0].id).toBe("EnmoReel");
    expect(await assembler().renderStills(request(), [])).toEqual([]);
  });
});

describe("RemotionAssembler failures", () => {
  it("refuses bad input before starting a browser", async () => {
    const cases: [Partial<VideoAssembleRequest>, RegExp][] = [
      [{ outKey: "../escape.mp4" }, /Invalid storage key/],
      [{ clips: [] }, /at least one clip/],
      [{ clips: [clip(0, { storageKey: null, url: null })] }, /has no file/],
      [{ clips: [clip(0, { durationSec: 0 })] }, /has no length/],
      [{ clips: [clip(0, { storageKey: "clients/c1/assets/gone.mp4" })] }, /is not in storage/],
    ];
    for (const [overrides, message] of cases) {
      const error = await reject(assembler().assemble(request(overrides)));
      expect(error.retryable).toBe(false);
      expect(error.message).toMatch(message);
    }
    expect(mocked.openBrowser).not.toHaveBeenCalled();
    expect(await readdir(tmp)).toEqual([]);
  });

  it("refuses props that don't describe a reel, and cleans up", async () => {
    const palette = { ...DEFAULT_VISUAL_STYLE.palette, text: "white" };
    const error = await reject(assembler().assemble(request({ palette })));
    expect(error.retryable).toBe(false);
    expect(error.message).toMatch(
      /^Remotion could not render the reel: Invalid reel props: palette\.text/,
    );
    expect(mocked.openBrowser).not.toHaveBeenCalled();
    expect(await readdir(tmp)).toEqual([]);
  });

  it("is permanent without the bundle or with a browser that isn't there", async () => {
    const noBundle = await reject(
      assembler({ serveUrl: path.join(dir, "nowhere") }).assemble(request()),
    );
    expect(noBundle.retryable).toBe(false);
    expect(noBundle.message).toMatch(
      /Remotion bundle is missing .*pnpm --filter @enmo\/motion build/,
    );

    const missing = await reject(
      assembler({ browserExecutable: path.join(dir, "no-chrome") }).assemble(request()),
    );
    expect(missing.retryable).toBe(false);
    expect(missing.message).toMatch(/REMOTION_BROWSER_EXECUTABLE .*no-chrome was not found/);

    const plain = path.join(dir, "not-executable");
    await writeFile(plain, "");
    const notExecutable = await reject(assembler({ browserExecutable: plain }).assemble(request()));
    expect(notExecutable.message).toMatch(/is not executable/);
    expect(mocked.openBrowser).not.toHaveBeenCalled();
  });

  it("retries a crashed or unreachable browser, and gives up on media it can't decode", async () => {
    mocked.renderMedia.mockRejectedValueOnce(new Error("Protocol error: Target closed"));
    const crash = await reject(assembler().assemble(request()));
    expect(crash).toMatchObject({
      retryable: true,
      message: "Remotion failed: Protocol error: Target closed",
    });
    expect(browser.close).toHaveBeenCalled();

    mocked.openBrowser.mockRejectedValueOnce(new Error("Failed to launch the browser process"));
    expect((await reject(assembler().assemble(request()))).retryable).toBe(true);

    mocked.renderMedia.mockRejectedValueOnce(
      new Error("Error loading image with src: http://127.0.0.1:1234/clip-00.png"),
    );
    expect((await reject(assembler().assemble(request()))).retryable).toBe(false);

    mocked.selectComposition.mockRejectedValueOnce(
      new Error("Invalid reel props: scenes.0.src: Expected an http(s) URL"),
    );
    expect((await reject(assembler().assemble(request()))).retryable).toBe(false);

    mocked.renderStill.mockRejectedValueOnce(new Error("No video stream found in clip-01.mp4"));
    expect((await reject(assembler().assemble(request()))).retryable).toBe(false);
    expect(await readdir(tmp)).toEqual([]);
  });

  it("cancels a render that runs past REMOTION_TIMEOUT_MS and closes its browser", async () => {
    mocked.renderMedia.mockImplementation(() => new Promise(() => undefined));
    const error = await reject(assembler({ timeoutMs: 50 }).assemble(request()));
    expect(error).toMatchObject({ retryable: true, message: "Remotion timed out after 50 ms" });
    expect(cancel).toHaveBeenCalled();
    expect(browser.close).toHaveBeenCalled();
    expect(mocked.renderStill).not.toHaveBeenCalled();
    expect(await readdir(tmp)).toEqual([]);
  });

  it("retries when Storage refuses the result", async () => {
    const failing: Storage = {
      driver: "r2",
      get: (key) => storage.get(key),
      put: () => Promise.reject(new Error("R2 said 503")),
      putFile: (key, filePath, type) => storage.putFile(key, filePath, type),
      publicUrl: (key) => storage.publicUrl(key),
      delete: (key) => storage.delete(key),
      exists: (key) => storage.exists(key),
      hasPrivateSpace: storage.hasPrivateSpace,
      putPrivateFile: (key, filePath, type) => storage.putPrivateFile(key, filePath, type),
      deletePrivate: (key) => storage.deletePrivate(key),
      statObject: (space, key) => storage.statObject(space, key),
      openObject: (space, key, range) => storage.openObject(space, key, range),
    };
    const error = await reject(assembler({ storage: failing }).assemble(request()));
    expect(error).toMatchObject({
      retryable: true,
      message: "Could not store clients/c1/videos/var1-v2.mp4: R2 said 503",
    });
  });

  it("retries when Remotion writes nothing", async () => {
    mocked.renderStill.mockResolvedValueOnce({ buffer: null, contentType: "image/jpeg" });
    const error = await reject(assembler().assemble(request()));
    expect(error).toMatchObject({
      retryable: true,
      message: "Remotion finished but wrote no poster.jpg",
    });
  });
});

describe("choosing the Remotion engine", () => {
  const storageOnly = {
    storage: new LocalStorage({ dir: ".data/unused", publicBaseUrl: "http://x" }),
  };

  it("is used only when VIDEO_ASSEMBLER=remotion, with its defaults", () => {
    expect(videoAssemblerNameFor({ assembler: "remotion", ffmpegPath: "/usr/bin/ffmpeg" })).toBe(
      "remotion",
    );
    expect(videoAssemblerNameFor({ assembler: "auto", ffmpegPath: null })).toBe("noop");
    expect(videoAssemblerNameFor({ ffmpegPath: "/usr/bin/ffmpeg" })).toBe("ffmpeg");
    expect(videoAssemblerNameFor({ assembler: "noop", ffmpegPath: "/usr/bin/ffmpeg" })).toBe(
      "noop",
    );
    expect(videoAssemblerNameFor({ assembler: "ffmpeg", ffmpegPath: null })).toBe("noop");

    const remotion = createVideoAssembler({ assembler: "remotion", ffmpegPath: null }, storageOnly);
    expect(remotion).toBeInstanceOf(RemotionAssembler);
    expect(remotion.name).toBe("remotion");
    expect((remotion as RemotionAssembler).options).toMatchObject({
      browserExecutable: null,
      concurrency: REMOTION_DEFAULT_CONCURRENCY,
      timeoutMs: REMOTION_DEFAULT_TIMEOUT_MS,
      licenseKey: null,
    });
    expect([REMOTION_DEFAULT_CONCURRENCY, REMOTION_DEFAULT_TIMEOUT_MS]).toEqual([1, 180_000]);
    const tuned = createVideoAssembler(
      {
        assembler: "remotion",
        ffmpegPath: null,
        remotion: { browserExecutable: "/opt/chrome", concurrency: 3, timeoutMs: 60_000 },
      },
      storageOnly,
    ) as RemotionAssembler;
    expect(tuned.options).toMatchObject({
      browserExecutable: "/opt/chrome",
      concurrency: 3,
      timeoutMs: 60_000,
    });
    expect(
      createVideoAssembler({ assembler: "noop", ffmpegPath: "/x" }, storageOnly),
    ).toBeInstanceOf(NoopAssembler);
  });

  it("renders from @enmo/motion's build directory and names clips by position and type", () => {
    expect(reelBundleDir()).toBe(path.resolve(import.meta.dirname, "../../motion/build"));
    expect(clipFileName(clip(4), 0)).toBe("clip-00.mp4");
    expect(clipFileName(clip(0, { mimeType: "image/jpeg" }), 11)).toBe("clip-11.jpg");
    expect(clipFileName(clip(0, { mimeType: null, storageKey: "a/b.webm" }), 2)).toBe(
      "clip-02.webm",
    );
  });
});

describe("the reel matches the frames and the ffmpeg overlays", () => {
  it("keeps the same safe zone, type steps and scrims", () => {
    expect(REEL_SAFE_ZONE).toEqual(OVERLAY_SAFE_ZONES.fullScreen);
    expect(REEL_SAFE_ZONE).toEqual(VIDEO_SAFE_ZONE);
    expect(REEL_SCRIM_OPACITY).toEqual(VIDEO_SCRIM_OPACITY);
    for (const style of ["headline", "body", "caption"] as const) {
      expect(REEL_TEXT_STYLES[style]).toEqual(VIDEO_TEXT_STYLES[style]);
    }
    expect(REEL_BLOCK_MAX_HEIGHT).toEqual({ top: 0.45, center: 0.6, bottom: 0.45 });
  });

  it("never estimates text much narrower than the brand TTFs set it", async () => {
    const samples = [
      "The quick brown fox jumps over the lazy dog",
      "Iftar, iced. Cold brew for the long evenings",
      "NEW SEASON DROP — LIMITED RUN",
      "WWWWW MMMMM wwwww",
      "OOOO QQQQ GGGG DDDD",
      "Café crème brûlée, 50% OFF #1",
    ];
    const fonts: BrandFont[] = ["SPACE_GROTESK", "INTER", "JETBRAINS_MONO"];
    for (const font of fonts) {
      for (const text of samples) {
        const measured = await measureWithSharp(text, font, 100);
        // The layout keeps 6% of the width spare on top of this.
        expect(estimateTextWidth(text, font, 100) / measured, `${font}: ${text}`).toBeGreaterThan(
          0.97,
        );
      }
    }
  });
});

describe("the scratch server", () => {
  it("serves plain names with byte ranges and nothing else", async () => {
    await writeFile(path.join(tmp, "clip-00.mp4"), "0123456789");
    await writeFile(path.join(tmp, ".hidden"), "secret");
    const server = await serveScratchDirectory(tmp);
    try {
      const whole = await fetch(server.urlOf("clip-00.mp4"));
      expect(whole.status).toBe(200);
      expect(whole.headers.get("content-type")).toBe("video/mp4");
      expect(whole.headers.get("access-control-allow-origin")).toBe("*");
      expect(await whole.text()).toBe("0123456789");

      const part = await fetch(server.urlOf("clip-00.mp4"), { headers: { Range: "bytes=2-5" } });
      expect(part.status).toBe(206);
      expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
      expect(await part.text()).toBe("2345");
      const tail = await fetch(server.urlOf("clip-00.mp4"), { headers: { Range: "bytes=-3" } });
      expect(await tail.text()).toBe("789");
      const beyond = await fetch(server.urlOf("clip-00.mp4"), { headers: { Range: "bytes=20-" } });
      expect(beyond.status).toBe(416);

      const head = await fetch(server.urlOf("clip-00.mp4"), { method: "HEAD" });
      expect([head.status, head.headers.get("content-length")]).toEqual([200, "10"]);
      for (const name of [".hidden", "missing.mp4", "..%2Fescape", "a%2Fb.mp4"]) {
        expect((await fetch(`${server.origin}/${name}`)).status).toBe(404);
      }
      expect((await fetch(server.urlOf("clip-00.mp4"), { method: "POST" })).status).toBe(405);
    } finally {
      await server.close();
    }
    await expect(fetch(server.urlOf("clip-00.mp4"))).rejects.toThrow();
  });
});
