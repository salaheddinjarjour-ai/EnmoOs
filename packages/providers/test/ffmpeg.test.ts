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
  brandFontDescription,
  brandFontFile,
  videoPosterKey,
  type SpawnFunction,
  type VideoAssembleRequest,
  type VideoClip,
  type VideoOverlay,
} from "../src";
import { OUTPUT_POSTER, OUTPUT_VIDEO, planAssembly } from "../src/video/ffmpeg-args";
import {
  LINE_SHADOW,
  VIDEO_SIZE,
  layoutVideoOverlay,
  measureWithSharp,
  renderOverlayLine,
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
      // Footage is read no further than its scene; a still is looped at 30 fps for its scene. Each
      // input's decoder gets two threads.
      "-threads",
      "2",
      "-t",
      "2.500",
      "-i",
      "clip-00.mp4",
      "-threads",
      "2",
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
      // The overlay lines, each set beforehand as a PNG and decoded once, without extra threads.
      "-threads",
      "1",
      "-i",
      "text-00-0.png",
      "-threads",
      "1",
      "-i",
      "text-00-1.png",
      "-threads",
      "1",
      "-i",
      "text-01-0.png",
      "-filter_complex_threads",
      "1",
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
      // Two encoder threads and one filter thread, whatever the host's CPU count.
      "-threads",
      "2",
      "-filter_threads",
      "1",
      "-t",
      "6.000",
      OUTPUT_VIDEO,
    ]);

    const [first, second, concat, ...overlays] = graph.split(";");
    expect(overlays).toHaveLength(4);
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
    expect(overlays[0]!.startsWith("[vcat]")).toBe(true);
    expect(overlays.at(-1)!.endsWith("[vout]")).toBe(true);

    // The poster: the assembled video's first frame, on the same few threads.
    expect(plan.posterArgs).toEqual([
      "-hide_banner",
      "-nostdin",
      "-loglevel",
      "error",
      "-y",
      "-threads",
      "2",
      "-i",
      OUTPUT_VIDEO,
      "-frames:v",
      "1",
      "-threads",
      "2",
      "-filter_threads",
      "1",
      "-update",
      "1",
      OUTPUT_POSTER,
    ]);
  });

  it("lays each scene's overlay on as lines set beforehand, in the safe zone, while its scene plays", async () => {
    const plan = await planAssembly(request(), halfEm);
    const graph = after(plan.args, "-filter_complex")!;
    const steps = graph.split(";").slice(3);

    // Scene 0 (0–2.5s): the headline in the display font, wrapped to two lines at 104px (half-em
    // glyphs: 16 characters fit the 885px safe width), sitting on the bottom of the safe zone
    // (1920 × 0.8 = 1536) over a soft band of the brand's ground colour. Inputs 0–1 are the clips
    // and 2 the silent track, so the lines' PNGs are inputs 3, 4 and 5.
    const enable0 = "enable='between(t,0.000,2.483)'";
    expect(steps.slice(0, 3)).toEqual([
      `[vcat]drawbox=x=0:y=1246:w=1080:h=352:color=0x1A120B@0.55:t=fill:${enable0}[o1]`,
      `[o1][3:v]overlay=x=65+(885-overlay_w)/2:y=1313:${enable0}[o2]`,
      `[o2][4:v]overlay=x=65+(885-overlay_w)/2:y=1427:${enable0}[o3]`,
    ]);
    // Scene 1 (2.5–6s): the caption in the body font, left-aligned at the top of the safe zone
    // (1920 × 0.12 = 230), with no scrim, so its PNG carries a shadow.
    const enable1 = "enable='between(t,2.500,5.983)'";
    expect(steps.slice(3)).toEqual([`[o3][5:v]overlay=x=65:y=236:${enable1}[vout]`]);

    // The words are set by sharp (Pango, which shapes Arabic), never by ffmpeg.
    expect(plan.lines).toEqual([
      {
        name: "text-00-0.png",
        text: "Iced, after",
        font: "SPACE_GROTESK",
        fontSize: 104,
        colour: "#FDF6EC",
        shadow: false,
      },
      {
        name: "text-00-1.png",
        text: "iftar.",
        font: "SPACE_GROTESK",
        fontSize: 104,
        colour: "#FDF6EC",
        shadow: false,
      },
      {
        name: "text-01-0.png",
        text: "Cold brew, done properly",
        font: "INTER",
        fontSize: 40,
        colour: "#FDF6EC",
        shadow: true,
      },
    ]);
    expect(graph).not.toContain("Iced");
    expect(graph).not.toContain("drawtext");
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
    expect(graph).toContain(`[2:v]overlay=x=${safe.left + safe.width}-overlay_w:y=852:`);
    expect(graph).toContain("color=0x1A120B@0.82:t=fill");
    expect(plan.lines).toEqual([expect.objectContaining({ font: "INTER", shadow: false })]);

    // A shadow widens the PNG by its offset: the words themselves still line up.
    const shadowed = await planAssembly(
      request({
        clips: [clip(0)],
        overlays: [
          overlay(0, { text: "Iced", align: "right", style: "caption", scrim: "none" }),
          overlay(0, { text: "Iced", align: "center", style: "caption", scrim: "none" }),
        ],
      }),
      halfEm,
    );
    const shadowedGraph = after(shadowed.args, "-filter_complex")!;
    expect(shadowedGraph).toContain(`x=${safe.left + safe.width}-(overlay_w-2):`);
    expect(shadowedGraph).toContain(`x=${safe.left}+(${safe.width}-(overlay_w-2))/2:`);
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
    expect(plan.lines).toEqual([]);
    expect(plan.args.filter((arg) => arg.endsWith(".png"))).toEqual([]);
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
    // ffmpeg ran inside a scratch directory holding the clips and each overlay line as a PNG,
    // set in the brand TTF beforehand.
    expect(path.dirname(assembly!.cwd)).toBe(scratch);
    expect(assembly!.files.get("clip-00.mp4")).toEqual(CLIP0);
    expect(assembly!.files.get("clip-01.png")).toEqual(STILL);
    expect([...assembly!.files.keys()].sort()).toEqual([
      "clip-00.mp4",
      "clip-01.png",
      "text-00-0.png",
      "text-00-1.png",
      "text-01-0.png",
    ]);
    expect(assembly!.files.get("text-00-0.png")).toEqual(
      await renderOverlayLine({
        text: "Iced, after",
        font: "SPACE_GROTESK",
        fontSize: 104,
        colour: "#FDF6EC",
        shadow: false,
      }),
    );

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

describe("renderOverlayLine", () => {
  const line = {
    text: "Iced, after",
    font: "SPACE_GROTESK",
    fontSize: 104,
    colour: "#FDF6EC",
    shadow: false,
  } as const;

  it("sets a line in the brand TTF as a PNG cut to its ink, in the text colour", async () => {
    const png = await renderOverlayLine(line);
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    expect((await sharp(png).metadata()).format).toBe("png");
    expect(info.channels).toBe(4);
    // As wide as the layout measured it, so the graph aligns it by its own width.
    expect(info.width).toBe(await measureWithSharp(line.text, line.font, line.fontSize));
    expect(info.height).toBeGreaterThan(line.fontSize * 0.6);
    expect(info.height).toBeLessThan(line.fontSize * 1.2);
    // Its top-left corner is where the ink starts (where drawtext put the top of the words).
    const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3]!;
    expect(Math.max(...Array.from({ length: info.width }, (_, x) => alpha(x, 0)))).toBeGreaterThan(
      0,
    );
    expect(Math.max(...Array.from({ length: info.height }, (_, y) => alpha(0, y)))).toBeGreaterThan(
      0,
    );
    // Solid pixels are the text colour.
    let solid = -1;
    for (let i = 0; i < info.width * info.height; i++) if (data[i * 4 + 3] === 255) solid = i;
    expect([...data.subarray(solid * 4, solid * 4 + 3)]).toEqual([0xfd, 0xf6, 0xec]);
  });

  it("adds a soft shadow down and to the right for words with no scrim behind them", async () => {
    const plain = await sharp(await renderOverlayLine(line)).metadata();
    const shadowed = await renderOverlayLine({ ...line, shadow: true });
    const { data, info } = await sharp(shadowed).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([
      plain.width + LINE_SHADOW.offset,
      plain.height + LINE_SHADOW.offset,
    ]);
    // The bottom-right corner holds only shadow: black at the shadow's opacity.
    const corner = (info.width * info.height - 1) * 4;
    let shadow = -1;
    for (let i = corner; i >= 0; i -= 4) {
      if (data[i + 3]! > 0) {
        shadow = i;
        break;
      }
    }
    expect([...data.subarray(shadow, shadow + 3)]).toEqual([0, 0, 0]);
    let darkest = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 0 && data[i + 1] === 0 && data[i + 2] === 0) {
        darkest = Math.max(darkest, data[i + 3]!);
      }
    }
    expect(darkest / 255).toBeCloseTo(LINE_SHADOW.opacity, 1);
  });

  it("sets Pango's markup characters as text and Arabic in Tajawal", async () => {
    const marked = await sharp(
      await renderOverlayLine({ ...line, text: "Fish & chips <today>" }),
    ).metadata();
    expect(marked.width).toBe(
      await measureWithSharp("Fish & chips <today>", line.font, line.fontSize),
    );
    const arabic = await sharp(
      await renderOverlayLine({ ...line, text: "قهوة مثلجة", font: "TAJAWAL" }),
    ).metadata();
    expect(arabic.width).toBe(await measureWithSharp("قهوة مثلجة", "TAJAWAL", line.fontSize));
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

  it.skipIf(!FFMPEG_PATH)(
    FFMPEG_PATH
      ? `burns Arabic words in shaped as Pango sets them, every letter drawn, with ${FFMPEG_PATH}`
      : "burns Arabic words in shaped (skipped: FFMPEG_PATH is not set, so no ffmpeg binary to run)",
    async () => {
      const ffmpeg = FFMPEG_PATH!;
      const run = promisify(execFile);
      const dir = await mkdtemp(path.join(tmpdir(), "enmo-ffmpeg-arabic-"));
      try {
        const storage = new LocalStorage({
          dir: path.join(dir, "files"),
          publicBaseUrl: "http://x/files",
        });
        const still = await sharp({
          create: { ...VIDEO_SIZE, channels: 3, background: { r: 51, g: 85, b: 119 } },
        })
          .png()
          .toBuffer();
        await storage.put("clients/c1/assets/still0.png", still, "image/png");
        // Final and isolated forms (ة ر) are where a renderer without Arabic shaping draws boxes.
        const arabic = overlay(0, {
          text: "قهوة مثلجة بعد الإفطار، كما يجب",
          position: "center",
          style: "headline",
          scrim: "strong",
        });
        const assembler = new FfmpegAssembler({
          ffmpegPath: ffmpeg,
          storage,
          spawn: nodeSpawn,
          fetch: globalThis.fetch,
          tmpDir: dir,
        });
        const result = await assembler.assemble(
          request({
            clips: [
              clip(0, {
                kind: "IMAGE",
                storageKey: "clients/c1/assets/still0.png",
                mimeType: "image/png",
                durationSec: 1,
                renderedSec: null,
                posterKey: null,
              }),
            ],
            overlays: [arabic],
          }),
        );
        const out = path.join(dir, "out.mp4");
        writeFileSync(out, (await storage.get(result.storageKey!))!.body);
        const framePng = path.join(dir, "frame.png");
        await run(
          ffmpeg,
          ["-hide_banner", "-loglevel", "error", "-y", "-ss", "0.5", "-i", out].concat([
            "-frames:v",
            "1",
            framePng,
          ]),
        );
        const frame = await lumaOf(sharp(framePng));

        // Where the assembler lays the words out, and each line as Pango shapes it on its own.
        const layout = (await layoutVideoOverlay(arabic, request().fonts, measureWithSharp))!;
        expect(layout.font).toBe("TAJAWAL");
        expect(layout.lines.length).toBeGreaterThan(1);
        for (const line of layout.lines) {
          const shaped = await alphaOf(
            sharp({
              text: {
                text: line.text,
                font: brandFontDescription(layout.font, layout.fontSize),
                fontfile: brandFontFile(layout.font),
                rgba: true,
                dpi: 72,
              },
            }),
          );
          const { left, width } = layout.safe;
          const at = { x: Math.round(left + (width - shaped.width) / 2), y: line.y };
          // The words' coverage in the frame against the shaped line's: every 24-px tile matches.
          const mismatch = worstTileMismatch(frame, shaped, at);
          expect(mismatch, `line "${line.text}"`).toBeLessThan(0.12);
        }
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});

/* ─── comparing burned-in words with Pango's ──────────────────────────────────────────────────── */

interface Plane {
  data: Buffer;
  width: number;
  height: number;
}

type Image = ReturnType<typeof sharp>;

async function lumaOf(image: Image): Promise<Plane> {
  const { data, info } = await image.greyscale().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

async function alphaOf(image: Image): Promise<Plane> {
  const { data, info } = await image
    .ensureAlpha()
    .extractChannel(3)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * How far the words burned into `frame` stray from `line` (the line's own coverage, 0–255) placed
 * at `at`: the frame's luma is turned back into coverage between the band behind the words and the
 * words' own colour, and compared tile by tile. The worst tile's mean difference (0 = the same
 * shapes, 1 = opposite), at the best placement within a few pixels (the scale filter and the
 * overlay filter round positions differently).
 */
function worstTileMismatch(frame: Plane, line: Plane, at: { x: number; y: number }): number {
  const TILE = 24;
  const SLACK = 3;
  const lumaAt = (x: number, y: number) => frame.data[y * frame.width + x]!;
  // The band, just above the line; the words' colour, the brightest of the frame where they are.
  const band = lumaAt(at.x, Math.max(0, at.y - 12));
  let ink = band;
  for (let y = at.y; y < at.y + line.height; y++) {
    for (let x = at.x; x < at.x + line.width; x++) ink = Math.max(ink, lumaAt(x, y));
  }
  const coverage = (x: number, y: number) =>
    Math.min(1, Math.max(0, (lumaAt(x, y) - band) / Math.max(1, ink - band)));

  let best = Infinity;
  for (let dy = -SLACK; dy <= SLACK; dy++) {
    for (let dx = -SLACK; dx <= SLACK; dx++) {
      let worst = 0;
      for (let ty = 0; ty < line.height; ty += TILE) {
        for (let tx = 0; tx < line.width; tx += TILE) {
          let sum = 0;
          let count = 0;
          for (let y = ty; y < Math.min(line.height, ty + TILE); y++) {
            for (let x = tx; x < Math.min(line.width, tx + TILE); x++) {
              const expected = line.data[y * line.width + x]! / 255;
              sum += Math.abs(coverage(at.x + dx + x, at.y + dy + y) - expected);
              count++;
            }
          }
          worst = Math.max(worst, sum / count);
        }
      }
      best = Math.min(best, worst);
    }
  }
  return best;
}
