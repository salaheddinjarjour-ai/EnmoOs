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
  brandFontFile,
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

/** A filter chain's filters: split on the commas outside '…' quotes. */
function filtersOf(chain: string): string[] {
  const filters: string[] = [];
  let quoted = false;
  let current = "";
  for (const char of chain) {
    if (char === "'") quoted = !quoted;
    if (char === "," && !quoted) {
      filters.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  return [...filters, current];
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
      // Footage is read no further than its scene; a still is looped at 30 fps for its scene.
      "-t",
      "2.500",
      "-i",
      "clip-00.mp4",
      "-loop",
      "1",
      "-framerate",
      "30",
      "-t",
      "3.500",
      "-i",
      "clip-01.png",
      // The silent AAC track, exactly as long as the video.
      "-f",
      "lavfi",
      "-t",
      "6.000",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000",
      "-filter_complex",
      "<graph>",
      "-map",
      "[vout]",
      "-map",
      "2:a",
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

    const [first, second, concat, overlays, ...rest] = graph.split(";");
    expect(rest).toEqual([]);
    const scene = (index: number, duration: string) =>
      [
        `[${index}:v]setpts=PTS-STARTPTS`,
        "fps=30",
        "scale=1080:1920:force_original_aspect_ratio=decrease",
        "pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x1A120B",
        "setsar=1",
        "format=yuv420p",
        `tpad=stop_mode=clone:stop_duration=${duration}`,
        `trim=duration=${duration}`,
        `setpts=PTS-STARTPTS[v${index}]`,
      ].join(",");
    expect(first).toBe(scene(0, "2.500"));
    expect(second).toBe(scene(1, "3.500"));
    expect(concat).toBe("[v0][v1]concat=n=2:v=1:a=0[vcat]");
    expect(overlays!.startsWith("[vcat]")).toBe(true);
    expect(overlays!.endsWith("[vout]")).toBe(true);

    // The poster: the assembled video's first frame.
    expect(plan.posterArgs).toEqual([
      "-hide_banner",
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-i",
      OUTPUT_VIDEO,
      "-frames:v",
      "1",
      "-update",
      "1",
      OUTPUT_POSTER,
    ]);
  });

  it("burns each scene's overlay in with the brand fonts, in the safe zone, while its scene plays", async () => {
    const plan = await planAssembly(request(), halfEm);
    const graph = after(plan.args, "-filter_complex")!;
    const filters = filtersOf(
      graph
        .split(";")[3]!
        .replace(/^\[vcat\]/, "")
        .replace(/\[vout\]$/, ""),
    );

    // Scene 0 (0–2.5s): the headline in the display font, wrapped to two lines at 104px (half-em
    // glyphs: 16 characters fit the 885px safe width), sitting on the bottom of the safe zone
    // (1920 × 0.8 = 1536) over a soft band of the brand's ground colour.
    const enable0 = "enable='between(t,0.000,2.483)'";
    expect(filters.slice(0, 3)).toEqual([
      `drawbox=x=0:y=1246:w=1080:h=352:color=0x1A120B@0.55:t=fill:${enable0}`,
      [
        "drawtext=fontfile=SPACE_GROTESK.ttf",
        "textfile=text-00-0.txt",
        "expansion=none",
        "fontsize=104",
        "fontcolor=0xFDF6EC",
        "x=65+(885-text_w)/2",
        "y=1313",
        enable0,
      ].join(":"),
      [
        "drawtext=fontfile=SPACE_GROTESK.ttf",
        "textfile=text-00-1.txt",
        "expansion=none",
        "fontsize=104",
        "fontcolor=0xFDF6EC",
        "x=65+(885-text_w)/2",
        "y=1427",
        enable0,
      ].join(":"),
    ]);
    // Scene 1 (2.5–6s): the caption in the body font, left-aligned at the top of the safe zone
    // (1920 × 0.12 = 230), with no scrim but a shadow.
    const enable1 = "enable='between(t,2.500,5.983)'";
    expect(filters.slice(3)).toEqual([
      [
        "drawtext=fontfile=INTER.ttf",
        "textfile=text-01-0.txt",
        "expansion=none",
        "fontsize=40",
        "fontcolor=0xFDF6EC",
        "x=65",
        "y=236",
        "shadowcolor=0x000000@0.6",
        "shadowx=2",
        "shadowy=2",
        enable1,
      ].join(":"),
    ]);

    // The words travel in text files, never through the filtergraph.
    expect(plan.texts).toEqual([
      { name: "text-00-0.txt", text: "Iced, after" },
      { name: "text-00-1.txt", text: "iftar." },
      { name: "text-01-0.txt", text: "Cold brew, done properly" },
    ]);
    expect(plan.fonts).toEqual([
      { font: "SPACE_GROTESK", name: "SPACE_GROTESK.ttf" },
      { font: "INTER", name: "INTER.ttf" },
    ]);
    expect(graph).not.toContain("Iced");
  });

  it("aligns right against the safe zone's right edge and centres a block in the middle", async () => {
    const plan = await planAssembly(
      request({
        clips: [clip(0)],
        overlays: [
          overlay(0, { align: "right", position: "center", style: "body", scrim: "strong" }),
        ],
      }),
      halfEm,
    );
    const graph = after(plan.args, "-filter_complex")!;
    const safe = videoSafeArea();
    // One 64px line (18 half-em characters, 83px pitch) centred in the safe area: 230 + 612 + 10.
    expect(graph).toContain(`x=${safe.left + safe.width}-text_w`);
    expect(graph).toContain(":y=852:");
    expect(graph).toContain("color=0x1A120B@0.82:t=fill");
    expect(graph).toContain("fontfile=INTER.ttf");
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

  it("skips overlays of scenes without a clip and joins straight to the output without any", async () => {
    const plan = await planAssembly(
      request({ clips: [clip(3)], overlays: [overlay(1), overlay(3, { text: " " })] }),
      halfEm,
    );
    const graph = after(plan.args, "-filter_complex")!;
    expect(graph.split(";").at(-1)).toBe("[v0]concat=n=1:v=1:a=0[vout]");
    expect(plan.texts).toEqual([]);
    expect(plan.fonts).toEqual([]);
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
  const STILL = Buffer.from("still png bytes");
  const CLIP0 = Buffer.from("clip 0 mp4 bytes");

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "enmo-ffmpeg-test-"));
    scratch = path.join(dir, "scratch");
    await import("node:fs/promises").then((fs) => fs.mkdir(scratch));
    storage = new LocalStorage({ dir: path.join(dir, "files"), publicBaseUrl: "http://x/files" });
    await storage.put("clients/c1/assets/clip0.mp4", CLIP0, "video/mp4");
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
    // ffmpeg ran inside a scratch directory holding the clips, the brand TTFs and the words.
    expect(path.dirname(assembly!.cwd)).toBe(scratch);
    expect(assembly!.files.get("clip-00.mp4")).toEqual(CLIP0);
    expect(assembly!.files.get("clip-01.png")).toEqual(STILL);
    expect(assembly!.files.get("SPACE_GROTESK.ttf")).toEqual(
      readFileSync(brandFontFile("SPACE_GROTESK")),
    );
    expect(assembly!.files.get("INTER.ttf")?.length).toBe(
      readFileSync(brandFontFile("INTER")).length,
    );
    expect(assembly!.files.get("text-00-0.txt")?.toString("utf8")).toBe("Iced, after");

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
