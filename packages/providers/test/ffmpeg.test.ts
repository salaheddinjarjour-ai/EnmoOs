import { execFile, spawn as nodeSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_STYLE, defaultVisualStyle, type FrameOverlay } from "@enmo/shared";
import {
  BRAND_FONT_FILES,
  FfmpegAssembler,
  LocalStorage,
  VideoAssemblyError,
  videoPosterKey,
  type SpawnFunction,
  type VideoAssembleRequest,
  type VideoClip,
  type VideoOverlay,
} from "../src";
import { OUTPUT_POSTER, OUTPUT_VIDEO, planAssembly } from "../src/video/ffmpeg-args";
import {
  VIDEO_SIZE,
  layoutVideoOverlay,
  measureWithSharp,
  renderOverlayImage,
  videoSafeArea,
  type TextMeasure,
} from "../src/video/ffmpeg-overlay";

/*
 * FfmpegAssembler (DESIGN §F "Adapter formats", Phase 5 exit check (e)): the argument builder
 * pinned without the binary, the assembler around it driven by a fake spawn (scratch files in,
 * uploads out, failures explained, the scratch directory always removed), and, only where
 * FFMPEG_PATH names a real ffmpeg, a real assembly probed for its format.
 */

/** Every character half an em wide: wrapping becomes arithmetic. */
const halfEm: TextMeasure = (text, _font, size) => Promise.resolve([...text].length * size * 0.5);

const PALETTE = {
  ...DEFAULT_VISUAL_STYLE.palette,
  background: "#1A120B",
  text: "#FDF6EC",
};

function clip(sceneIndex: number, overrides: Partial<VideoClip> = {}): VideoClip {
  return {
    sceneIndex,
    kind: "VIDEO",
    storageKey: `clients/c1/assets/clip${sceneIndex}.mp4`,
    url: null,
    mimeType: "video/mp4",
    durationSec: 2.5,
    renderedSec: 5,
    posterKey: `clients/c1/assets/clip${sceneIndex}-poster.png`,
    ...overrides,
  };
}

function overlay(sceneIndex: number, overrides: Partial<FrameOverlay> = {}): VideoOverlay {
  return {
    sceneIndex,
    text: "Iced, after iftar.",
    position: "bottom",
    align: "center",
    style: "headline",
    scrim: "soft",
    ...overrides,
  };
}

function request(overrides: Partial<VideoAssembleRequest> = {}): VideoAssembleRequest {
  return {
    clips: [
      clip(0),
      clip(1, {
        kind: "IMAGE",
        storageKey: "clients/c1/assets/still1.png",
        mimeType: "image/png",
        durationSec: 3.5,
        renderedSec: null,
        posterKey: null,
      }),
    ],
    overlays: [
      overlay(0),
      overlay(1, {
        text: "Cold brew, done properly",
        position: "top",
        align: "left",
        style: "caption",
        scrim: "none",
      }),
    ],
    outKey: "clients/c1/videos/var1-v1.mp4",
    fonts: { display: "SPACE_GROTESK", body: "INTER" },
    palette: PALETTE,
    ...overrides,
  };
}

/** The VideoAssemblyError `promise` rejects with. */
async function failure(promise: Promise<unknown>): Promise<VideoAssemblyError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(VideoAssemblyError);
  return error as VideoAssemblyError;
}

/** The value after `flag` in an argument list. */
function after(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

describe("planAssembly: the ffmpeg argument builder", () => {
  it("joins the clips in scene order, trimmed to their scenes, into 1080×1920 H.264 at 30 fps", async () => {
    const plan = await planAssembly(request(), halfEm);
    expect(plan.durationSec).toBe(6);
    expect(plan.clips.map((c) => [c.name, c.still])).toEqual([
      ["clip-00.mp4", false],
      ["clip-01.png", true],
    ]);

    const graph = after(plan.args, "-filter_complex")!;
    const withoutGraph = plan.args.map((arg) => (arg === graph ? "<graph>" : arg));
    expect(withoutGraph).toEqual([
      "-hide_banner",
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-filter_complex_threads",
      "2",
      // Footage is read no further than its scene; a still is one frame that zoompan holds.
      "-t",
      "2.500",
      "-threads",
      "1",
      "-i",
      "clip-00.mp4",
      "-threads",
      "1",
      "-i",
      "clip-01.png",
      // Each overlay's image, set by sharp.
      "-threads",
      "1",
      "-i",
      "overlay-00.png",
      "-threads",
      "1",
      "-i",
      "overlay-01.png",
      // The silent AAC track, exactly as long as the video.
      "-f",
      "lavfi",
      "-t",
      "6.000",
      "-threads",
      "1",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000",
      "-filter_complex",
      "<graph>",
      "-map",
      "[vout]",
      "-map",
      "4:a",
      "-threads",
      "2",
      "-c:v",
      "libx264",
      "-profile:v",
      "high",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-r",
      "30",
      "-g",
      "60",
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
      "-t",
      "6.000",
      OUTPUT_VIDEO,
    ]);

    const [first, second, concat, overlay0, overlay1, ...rest] = graph.split(";");
    expect(rest).toEqual([]);
    expect(first).toBe(
      [
        "[0:v]setpts=PTS-STARTPTS",
        "fps=30",
        "scale=1080:1920:force_original_aspect_ratio=decrease",
        "pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x1A120B",
        "setsar=1",
        "format=yuv420p",
        "tpad=stop_mode=clone:stop_duration=2.500",
        "trim=duration=2.500",
        "setpts=PTS-STARTPTS[v0]",
      ].join(","),
    );
    // A still pushes slowly for exactly its scene's frames: this one is scene 1, so it eases out.
    expect(second).toBe(
      [
        "[1:v]scale=1620:2880:force_original_aspect_ratio=decrease",
        "pad=1620:2880:(ow-iw)/2:(oh-ih)/2:color=0x1A120B",
        "setsar=1",
        "zoompan=z='1.08-0.08*on/105':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=105:s=1080x1920:fps=30",
        "format=yuv420p",
        "trim=duration=3.500",
        "setpts=PTS-STARTPTS[v1]",
      ].join(","),
    );
    expect(concat).toBe("[v0][v1]concat=n=2:v=1:a=0[vcat]");
    expect(overlay0!.startsWith("[vcat][2:v]overlay=")).toBe(true);
    expect(overlay0!.endsWith("[o0]")).toBe(true);
    expect(overlay1!.startsWith("[o0][3:v]overlay=")).toBe(true);
    expect(overlay1!.endsWith("[vout]")).toBe(true);

    // The poster: the assembled video's first frame.
    expect(plan.posterArgs).toEqual([
      "-hide_banner",
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-filter_threads",
      "1",
      "-threads",
      "1",
      "-i",
      OUTPUT_VIDEO,
      "-threads",
      "1",
      "-frames:v",
      "1",
      "-update",
      "1",
      OUTPUT_POSTER,
    ]);
  });

  it("lays each scene's overlay over the video as an image, in the safe zone, while its scene plays", async () => {
    const plan = await planAssembly(request(), halfEm);
    const graph = after(plan.args, "-filter_complex")!;
    const [, , , overlay0, overlay1] = graph.split(";");

    // Scene 0 (0-2.5s): the headline's band, on the bottom of the safe zone.
    expect(overlay0).toBe("[vcat][2:v]overlay=x=0:y=1246:enable='between(t,0.000,2.483)'[o0]");
    // Scene 1 (2.5-6s): no scrim, but the band still sits where the words are.
    const top = plan.overlays[1]!.layout.band.top;
    expect(overlay1).toBe(`[o0][3:v]overlay=x=0:y=${top}:enable='between(t,2.500,5.983)'[vout]`);

    expect(plan.overlays.map(({ name, align, layout }) => [name, align, layout.font])).toEqual([
      ["overlay-00.png", "center", "SPACE_GROTESK"],
      ["overlay-01.png", "left", "INTER"],
    ]);
    expect(plan.overlays[0]!.layout.lines.map((line) => line.text)).toEqual([
      "Iced, after",
      "iftar.",
    ]);
    expect(plan.overlays[0]!.layout).toMatchObject({
      fontSize: 104,
      scrim: { top: 1246, height: 352, opacity: 0.55 },
      band: { top: 1246, height: 352 },
    });
    expect(plan.colours).toEqual({ text: "#FDF6EC", scrim: "#1A120B" });
    // The words never go through the filtergraph, and ffmpeg never sets type.
    expect(graph).not.toContain("Iced");
    expect(graph).not.toContain("drawtext");
  });

  it("sets an overlay's image with the words where its alignment says, on its scrim", async () => {
    const opaque = async (png: Buffer) => {
      const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
      let first = info.width;
      let last = -1;
      let brightest = 0;
      for (let i = 0; i < info.width * info.height; i++) {
        const at = i * info.channels;
        const bright = data[at]! + data[at + 1]! + data[at + 2]!;
        brightest = Math.max(brightest, bright);
        if (data[at + 3]! > 200 && bright > 500) {
          first = Math.min(first, i % info.width);
          last = Math.max(last, i % info.width);
        }
      }
      return { first, last, brightest, width: info.width, height: info.height };
    };
    const safe = videoSafeArea();
    const fonts = { display: "SPACE_GROTESK", body: "INTER" } as const;
    const arabic = "اطلب الآن";
    for (const align of ["left", "center", "right"] as const) {
      const layout = (await layoutVideoOverlay(
        { text: arabic, position: "bottom", style: "body", scrim: "strong" },
        fonts,
        measureWithSharp,
      ))!;
      const png = await renderOverlayImage(layout, align, { text: "#FFFFFF", scrim: "#1A120B" });
      const seen = await opaque(png);
      expect([seen.width, seen.height]).toEqual([1080, layout.band.height]);
      expect(seen.last).toBeGreaterThan(seen.first);
      if (align === "left") expect(seen.first).toBeLessThan(safe.left + 12);
      if (align === "right") expect(seen.last).toBeGreaterThan(safe.left + safe.width - 12);
      if (align === "center") {
        expect(Math.abs((seen.first + seen.last) / 2 - (safe.left + safe.width / 2))).toBeLessThan(
          12,
        );
      }
    }
  });

  it("shrinks and wraps long words within the safe width, and truncates only what can't fit", async () => {
    const safe = videoSafeArea();
    const long = "Cold brew done properly, poured over ice after iftar with friends and family";
    const layout = (await layoutVideoOverlay(
      { text: long, position: "bottom", style: "headline", scrim: "soft" },
      DEFAULT_VISUAL_STYLE.typography,
      halfEm,
    ))!;
    expect(layout.fontSize).toBeLessThan(104);
    expect(layout.lines.map((line) => line.text).join(" ")).toBe(long);
    for (const line of layout.lines) {
      expect([...line.text].length * layout.fontSize * 0.5).toBeLessThanOrEqual(safe.width);
      expect(line.y).toBeGreaterThanOrEqual(safe.top);
      expect(line.y + layout.fontSize).toBeLessThanOrEqual(safe.top + safe.height);
    }

    // A word wider than any line is cut into pieces that fit.
    const word = (await layoutVideoOverlay(
      { text: "A".repeat(80), position: "top", style: "caption", scrim: "none" },
      DEFAULT_VISUAL_STYLE.typography,
      halfEm,
    ))!;
    expect(word.lines.length).toBeGreaterThan(1);
    expect(word.lines.map((line) => line.text).join("")).toBe("A".repeat(80));

    // So much text that no size fits: the smallest size, ending in an ellipsis.
    const flood = (await layoutVideoOverlay(
      { text: Array(400).fill("word").join(" "), position: "top", style: "caption", scrim: "none" },
      DEFAULT_VISUAL_STYLE.typography,
      halfEm,
    ))!;
    expect(flood.fontSize).toBe(26);
    expect(flood.lines.at(-1)!.text.endsWith("…")).toBe(true);
    const bottom = flood.lines.at(-1)!.y + flood.fontSize;
    expect(bottom).toBeLessThanOrEqual(safe.top + safe.height * 0.45 + flood.fontSize);

    // Blank words draw nothing.
    expect(
      await layoutVideoOverlay(
        { text: "  \n ", position: "top", style: "caption", scrim: "soft" },
        DEFAULT_VISUAL_STYLE.typography,
        halfEm,
      ),
    ).toBeNull();
  });

  it("keeps a scene's overlay up across all of its clips", async () => {
    const plan = await planAssembly(
      request({
        clips: [clip(0), clip(0), clip(1)],
        overlays: [overlay(0)],
      }),
      halfEm,
    );
    expect(after(plan.args, "-filter_complex")).toContain("enable='between(t,0.000,4.983)'");
  });

  it("skips overlays of scenes without a clip and joins straight to the output without any", async () => {
    const plan = await planAssembly(
      request({ clips: [clip(3)], overlays: [overlay(1), overlay(3, { text: " " })] }),
      halfEm,
    );
    const graph = after(plan.args, "-filter_complex")!;
    expect(graph.split(";").at(-1)).toBe("[v0]concat=n=1:v=1:a=0[vout]");
    expect(plan.overlays).toEqual([]);
    expect(after(plan.args, "-map")).toBe("[vout]");
  });

  it("names a URL-only clip by its type and refuses requests no retry can assemble", async () => {
    const plan = await planAssembly(
      request({
        clips: [
          clip(0, { storageKey: null, url: "https://cdn.test/c/0.webm?sig=1", mimeType: null }),
        ],
        overlays: [],
      }),
      halfEm,
    );
    expect(plan.clips[0]).toMatchObject({ name: "clip-00.webm", still: false });

    const refused = async (changes: Partial<VideoAssembleRequest>) => {
      const error = await planAssembly(request(changes), halfEm).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(VideoAssemblyError);
      expect((error as VideoAssemblyError).retryable).toBe(false);
      return (error as VideoAssemblyError).message;
    };
    expect(await refused({ clips: [] })).toMatch(/at least one clip/);
    expect(await refused({ clips: [clip(0, { storageKey: null })] })).toMatch(/has no file/);
    expect(await refused({ clips: [clip(0, { durationSec: 0 })] })).toMatch(/has no length/);
    expect(await refused({ palette: { ...PALETTE, background: "black" } })).toMatch(/#RRGGBB/);
  });
});

/* ─── FfmpegAssembler with a fake spawn ───────────────────────────────────────────────────────── */

interface SpawnCall {
  command: string;
  args: string[];
  cwd: string;
  /** The scratch directory's files when ffmpeg started. */
  files: Map<string, Buffer>;
}

interface Outcome {
  code?: number;
  signal?: NodeJS.Signals;
  stderr?: string;
  /** Emits this spawn error instead of running. */
  error?: NodeJS.ErrnoException;
  /** Never exits on its own (only a kill ends it). */
  hang?: boolean;
  /** Writes no output file. */
  silent?: boolean;
}

const FAKE_VIDEO = Buffer.from("\x00\x00\x00\x18ftypisom assembled by the fake ffmpeg");

/** A spawn that plays ffmpeg: records each run and writes the file its last argument names. */
function fakeSpawn(outcome: (call: SpawnCall) => Outcome = () => ({})) {
  const calls: SpawnCall[] = [];
  const spawn = ((command: string, args: string[], options: { cwd: string }) => {
    const child = new EventEmitter() as EventEmitter & {
      stderr: PassThrough;
      kill(signal?: NodeJS.Signals): boolean;
    };
    child.stderr = new PassThrough();
    const close = (code: number | null, signal: NodeJS.Signals | null) =>
      setImmediate(() => child.emit("close", code, signal));
    child.kill = (signal) => {
      close(null, signal ?? "SIGTERM");
      return true;
    };
    const files = new Map(
      readdirSync(options.cwd).map((name) => [name, readFileSync(path.join(options.cwd, name))]),
    );
    const call: SpawnCall = { command, args, cwd: options.cwd, files };
    calls.push(call);
    setImmediate(() => {
      const result = outcome(call);
      if (result.error) {
        child.emit("error", result.error);
        return;
      }
      if (result.hang) return;
      const output = args.at(-1)!;
      void (async () => {
        const code = result.signal ? null : (result.code ?? 0);
        if (!result.silent && code === 0) {
          const bytes =
            output === OUTPUT_POSTER
              ? await sharp({
                  create: { ...VIDEO_SIZE, channels: 3, background: { r: 200, g: 120, b: 40 } },
                })
                  .png()
                  .toBuffer()
              : FAKE_VIDEO;
          writeFileSync(path.join(options.cwd, output), bytes);
        }
        // stderr drains before ffmpeg is seen to exit, as with a real process.
        child.stderr.end(result.stderr ?? "");
        setImmediate(() => close(code, result.signal ?? null));
      })();
    });
    return child;
  }) as unknown as SpawnFunction;
  return { spawn, calls };
}

describe("FfmpegAssembler", () => {
  let dir: string;
  let scratch: string;
  let storage: LocalStorage;
  let STILL: Buffer;
  const CLIP0 = Buffer.from("clip 0 mp4 bytes");

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "enmo-ffmpeg-test-"));
    scratch = path.join(dir, "scratch");
    await import("node:fs/promises").then((fs) => fs.mkdir(scratch));
    storage = new LocalStorage({ dir: path.join(dir, "files"), publicBaseUrl: "http://x/files" });
    await storage.put("clients/c1/assets/clip0.mp4", CLIP0, "video/mp4");
    STILL = await sharp({
      create: { width: 540, height: 960, channels: 3, background: { r: 30, g: 60, b: 90 } },
    })
      .png()
      .toBuffer();
    await storage.put("clients/c1/assets/still1.png", STILL, "image/png");
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function assembler(
    spawn: SpawnFunction,
    overrides: Partial<ConstructorParameters<typeof FfmpegAssembler>[0]> = {},
  ) {
    return new FfmpegAssembler({
      ffmpegPath: "/opt/ffmpeg/bin/ffmpeg",
      storage,
      spawn,
      fetch: () => Promise.reject(new Error("no network in this test")),
      tmpDir: scratch,
      measureText: halfEm,
      ...overrides,
    });
  }

  it("runs ffmpeg on the clips from Storage, uploads the video and its JPEG poster, and cleans up", async () => {
    const { spawn, calls } = fakeSpawn();
    const result = await assembler(spawn).assemble(request());

    // Every clip held for its scene, whatever it ran as rendered: the timings are the scenes'.
    expect(result).toEqual({
      composition: null,
      storageKey: "clients/c1/videos/var1-v1.mp4",
      durationSec: 6,
      posterKey: "clients/c1/videos/var1-v1-poster.jpg",
      overlaysBurned: true,
      clipDurationsSec: [2.5, 3.5],
    });
    expect(calls.map((call) => call.command)).toEqual([
      "/opt/ffmpeg/bin/ffmpeg",
      "/opt/ffmpeg/bin/ffmpeg",
    ]);
    const [assembly, poster] = calls;
    expect(assembly!.args).toEqual((await planAssembly(request(), halfEm)).args);
    expect(poster!.args.at(-1)).toBe(OUTPUT_POSTER);
    // ffmpeg ran inside a scratch directory holding the clips and the overlays' images.
    expect(path.dirname(assembly!.cwd)).toBe(scratch);
    expect(assembly!.files.get("clip-00.mp4")).toEqual(CLIP0);
    const still = await sharp(assembly!.files.get("clip-01.png")).metadata();
    expect([still.format, still.width, still.height]).toEqual(["png", 1620, 2880]);
    const image = await sharp(assembly!.files.get("overlay-00.png")).metadata();
    expect([image.format, image.width, image.height, image.hasAlpha]).toEqual([
      "png",
      1080,
      352,
      true,
    ]);

    expect(await storage.get(result.storageKey!)).toEqual({
      body: FAKE_VIDEO,
      contentType: "video/mp4",
    });
    const stored = await storage.get(videoPosterKey(result.storageKey!));
    expect(stored?.contentType).toBe("image/jpeg");
    const meta = await sharp(stored!.body).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1080, 1920]);
    expect(await readdir(scratch)).toEqual([]);
    expect(Object.keys(BRAND_FONT_FILES)).toContain("SPACE_GROTESK");
  });

  it("downloads a clip that only has a URL", async () => {
    const { spawn, calls } = fakeSpawn();
    const fetched: string[] = [];
    const fetch: typeof globalThis.fetch = (input) => {
      fetched.push(input instanceof Request ? input.url : input.toString());
      return Promise.resolve(new Response(new Uint8Array(Buffer.from("remote clip"))));
    };
    await assembler(spawn, { fetch }).assemble(
      request({
        clips: [clip(0, { storageKey: null, url: "https://cdn.test/0.mp4" })],
        overlays: [],
      }),
    );
    expect(fetched).toEqual(["https://cdn.test/0.mp4"]);
    expect(calls[0]!.files.get("clip-00.mp4")?.toString()).toBe("remote clip");

    const gone = await failure(
      assembler(spawn, {
        fetch: () => Promise.resolve(new Response("gone", { status: 404 })),
      }).assemble(
        request({ clips: [clip(0, { storageKey: null, url: "https://cdn.test/0.mp4" })] }),
      ),
    );
    expect(gone).toMatchObject({
      message: "Downloading the clip of scene 0 answered 404",
      retryable: false,
    });
    const busy = await failure(
      assembler(spawn, {
        fetch: () => Promise.resolve(new Response("busy", { status: 503 })),
      }).assemble(
        request({ clips: [clip(0, { storageKey: null, url: "https://cdn.test/0.mp4" })] }),
      ),
    );
    expect(busy.retryable).toBe(true);
  });

  it("hands ffmpeg every still as a PNG, and refuses one that can't be read", async () => {
    const webp = await sharp(STILL).webp().toBuffer();
    await storage.put("clients/c1/assets/still2.webp", webp, "image/webp");
    const { spawn, calls } = fakeSpawn();
    const still = {
      kind: "IMAGE",
      storageKey: "clients/c1/assets/still2.webp",
      mimeType: "image/webp",
      renderedSec: null,
      posterKey: null,
    } as const;
    await assembler(spawn).assemble(request({ clips: [clip(0, still)], overlays: [] }));
    const written = await sharp(calls[0]!.files.get("clip-00.png")).metadata();
    expect([written.format, written.width, written.height]).toEqual(["png", 1620, 2880]);

    await storage.put("clients/c1/assets/junk.webp", Buffer.from("not an image"), "image/webp");
    const broken = fakeSpawn();
    const error = await failure(
      assembler(broken.spawn).assemble(
        request({
          clips: [clip(0, { ...still, storageKey: "clients/c1/assets/junk.webp" })],
          overlays: [],
        }),
      ),
    );
    expect([error.retryable, error.infrastructure]).toEqual([false, false]);
    expect(broken.calls).toHaveLength(0);
  });

  it("marks a missing binary as the engine's failure, not the request's", async () => {
    const error = await failure(assembler(nodeSpawn).assemble(request()));
    expect(error.message).toContain("was not found");
    expect([error.retryable, error.infrastructure]).toEqual([false, true]);
  });

  it("refuses a clip missing from Storage without running ffmpeg", async () => {
    const { spawn, calls } = fakeSpawn();
    const error = await failure(assembler(spawn).assemble(request({ clips: [clip(7)] })));
    expect(error).toBeInstanceOf(VideoAssemblyError);
    expect(error).toMatchObject({
      message: "The clip of scene 7 (clients/c1/assets/clip7.mp4) is not in storage",
      retryable: false,
    });
    expect(calls).toEqual([]);
    expect(await readdir(scratch)).toEqual([]);
  });

  it("explains a non-zero exit with the end of ffmpeg's stderr, and keeps nothing", async () => {
    const { spawn } = fakeSpawn(() => ({
      code: 1,
      stderr: "[libx264 @ 0x1] broken input\nError while filtering: Invalid argument\n",
    }));
    const error = await failure(assembler(spawn).assemble(request()));
    expect(error).toBeInstanceOf(VideoAssemblyError);
    expect(error.message).toBe(
      "ffmpeg exited with 1 while assembling the video: [libx264 @ 0x1] broken input\nError while filtering: Invalid argument",
    );
    expect(error.retryable).toBe(false);
    expect(await storage.exists("clients/c1/videos/var1-v1.mp4")).toBe(false);
    expect(await readdir(scratch)).toEqual([]);
  });

  it("tells a missing binary, a kill, a hang and a silent success apart", async () => {
    const missing = Object.assign(new Error("spawn /opt/ffmpeg/bin/ffmpeg ENOENT"), {
      code: "ENOENT",
    });
    const notFound = await failure(
      assembler(fakeSpawn(() => ({ error: missing })).spawn).assemble(request()),
    );
    expect(notFound).toMatchObject({
      message: "FFMPEG_PATH /opt/ffmpeg/bin/ffmpeg was not found",
      retryable: false,
    });

    const killed = await failure(
      assembler(fakeSpawn(() => ({ signal: "SIGKILL" })).spawn).assemble(request()),
    );
    expect(killed).toMatchObject({
      message: "ffmpeg was killed by SIGKILL while assembling the video",
      retryable: true,
    });

    const hung = await failure(
      assembler(fakeSpawn(() => ({ hang: true })).spawn, { timeoutMs: 30 }).assemble(request()),
    );
    expect(hung).toMatchObject({
      message: "ffmpeg timed out after 30 ms while assembling the video",
      retryable: true,
    });

    const silent = await failure(
      assembler(fakeSpawn(() => ({ silent: true })).spawn).assemble(request()),
    );
    expect(silent).toMatchObject({
      message: `ffmpeg exited cleanly but wrote no ${OUTPUT_VIDEO}`,
      retryable: false,
    });
    expect(await readdir(scratch)).toEqual([]);
  });

  it("resolves a relative FFMPEG_PATH before running in the scratch directory", async () => {
    const { spawn, calls } = fakeSpawn();
    await assembler(spawn, { ffmpegPath: "./bin/ffmpeg" }).assemble(request({ overlays: [] }));
    expect(calls[0]!.command).toBe(path.resolve("./bin/ffmpeg"));
    await assembler(spawn, { ffmpegPath: "ffmpeg" }).assemble(request({ overlays: [] }));
    expect(calls[2]!.command).toBe("ffmpeg");
  });

  it("refuses an output key Storage would refuse", async () => {
    const { spawn, calls } = fakeSpawn();
    const error = await failure(assembler(spawn).assemble(request({ outKey: "../escape.mp4" })));
    expect(error).toBeInstanceOf(VideoAssemblyError);
    expect(error.retryable).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe("measureWithSharp", () => {
  it("measures words in the brand fonts, wider for longer text and larger sizes", async () => {
    const short = await measureWithSharp("Iced", "SPACE_GROTESK", 100);
    const long = await measureWithSharp("Iced coffee", "SPACE_GROTESK", 100);
    const small = await measureWithSharp("Iced coffee", "SPACE_GROTESK", 50);
    expect(short).toBeGreaterThan(100);
    expect(long).toBeGreaterThan(short);
    expect(small).toBeLessThan(long);
    expect(await measureWithSharp("a < b & c", "INTER", 40)).toBeGreaterThan(0);
  });

  it("keeps the longest overlay the Adapter writes inside the safe width", async () => {
    const text = "Cold brew done properly, poured slow over ice for the long evenings after iftar";
    const layout = (await layoutVideoOverlay(
      { text, position: "bottom", style: "headline", scrim: "soft" },
      defaultVisualStyle().typography,
      measureWithSharp,
    ))!;
    const safe = videoSafeArea();
    for (const line of layout.lines) {
      const width = await measureWithSharp(line.text, layout.font, layout.fontSize);
      expect(width).toBeLessThanOrEqual(safe.width);
    }
    expect(layout.lines.map((line) => line.text).join(" ")).toBe(text);
  });
});

/* ─── a real ffmpeg, when there is one ────────────────────────────────────────────────────────── */

const FFMPEG_PATH = process.env.FFMPEG_PATH?.trim() || null;

describe("FfmpegAssembler with a real ffmpeg", () => {
  it.skipIf(!FFMPEG_PATH)(
    FFMPEG_PATH
      ? `assembles a playable 1080×1920 H.264/AAC MP4 with ${FFMPEG_PATH}`
      : "assembles a playable MP4 (skipped: FFMPEG_PATH is not set, so no ffmpeg binary to run)",
    async () => {
      const ffmpeg = FFMPEG_PATH!;
      const run = promisify(execFile);
      const dir = await mkdtemp(path.join(tmpdir(), "enmo-ffmpeg-real-"));
      try {
        const storage = new LocalStorage({
          dir: path.join(dir, "files"),
          publicBaseUrl: "http://x/files",
        });
        // A 16:9 test-pattern clip (padded to 9:16) and a 9:16 still.
        const clipFile = path.join(dir, "clip.mp4");
        await run(ffmpeg, [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "lavfi",
          "-i",
          "testsrc=size=640x360:rate=25:duration=4",
          "-pix_fmt",
          "yuv420p",
          clipFile,
        ]);
        await storage.put("clients/c1/assets/clip0.mp4", readFileSync(clipFile), "video/mp4");
        const still = await sharp({
          create: { ...VIDEO_SIZE, channels: 3, background: { r: 30, g: 60, b: 90 } },
        })
          .png()
          .toBuffer();
        await storage.put("clients/c1/assets/still1.png", still, "image/png");

        const assembler = new FfmpegAssembler({
          ffmpegPath: ffmpeg,
          storage,
          spawn: nodeSpawn,
          fetch: globalThis.fetch,
          tmpDir: dir,
        });
        const result = await assembler.assemble(request());
        expect(result).toMatchObject({ durationSec: 6, overlaysBurned: true });

        const video = await storage.get(result.storageKey!);
        const out = path.join(dir, "out.mp4");
        writeFileSync(out, video!.body);
        // `ffmpeg -i` with no output describes the streams on stderr (and exits 1).
        const probe = await run(ffmpeg, ["-hide_banner", "-i", out]).catch(
          (error: { stderr: string }) => error,
        );
        expect(probe.stderr).toMatch(/Duration: 00:00:0(5\.9|6\.0)/);
        expect(probe.stderr).toMatch(/Video: h264 \(High\).*yuv420p.*1080x1920.*30 fps/);
        expect(probe.stderr).toMatch(/Audio: aac/);
        // +faststart: the moov atom comes before the media data.
        const bytes = video!.body;
        expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));

        const poster = await storage.get(result.posterKey!);
        const meta = await sharp(poster!.body).metadata();
        expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1080, 1920]);
        const left = await readdir(dir);
        expect(left.filter((name) => name.startsWith("enmo-video-"))).toEqual([]);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
