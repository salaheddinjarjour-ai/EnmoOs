import { execFile, spawn as nodeSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough, Readable } from "node:stream";
import { promisify } from "node:util";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIP_FPS,
  defaultVisualStyle,
  type CaptionWord,
  type VisualStyleTokens,
} from "@enmo/shared";
import {
  CAPTION_PAGE_WORDS,
  FfmpegClipCutter,
  LocalStorage,
  NO_CLIP_ENGINE_MESSAGE,
  NoClipCutter,
  VideoAssemblyError,
  buildCaptionTrack,
  captionHighlight,
  captionPages,
  clipFilter,
  createClipCutter,
  planClipCut,
  safeInputArgs,
  videoPosterKey,
  type ClipCutRequest,
  type SpawnFunction,
  type Storage,
} from "../src";
import { OUTPUT_POSTER, OUTPUT_VIDEO } from "../src/video/ffmpeg-args";

/*
 * Cutting a captioned 9:16 short out of a recording (Phase 2, unit G): the ffmpeg arguments and the
 * caption file pinned without the binary, the cutter driven by a fake spawn, and, only where
 * FFMPEG_PATH names a real ffmpeg, a real cut measured frame by frame.
 */

const STYLE = defaultVisualStyle();
const FONTS = STYLE.typography;
const PALETTE: VisualStyleTokens["palette"] = { ...STYLE.palette, primary: "#D2691E" };

/** Words 400 ms each, back to back from `startMs`. */
function words(texts: string, startMs = 0, step = 400): CaptionWord[] {
  return texts.split(" ").map((text, i) => ({
    text,
    startMs: startMs + i * step,
    endMs: startMs + (i + 1) * step,
  }));
}

function request(overrides: Partial<ClipCutRequest> = {}): ClipCutRequest {
  return {
    sourceKey: "clients/c1/uploads/u1.mp4",
    startMs: 12_345,
    endMs: 24_678,
    words: words("Welcome to the shop, today we are showing the new collection."),
    language: "en",
    fonts: FONTS,
    palette: PALETTE,
    outKey: "clients/c1/clips/k1-1.mp4",
    ...overrides,
  };
}

/** Each Dialogue event as [start, end, text with the override tags and the direction mark removed]. */
function events(ass: string): { start: string; end: string; raw: string; text: string }[] {
  return ass
    .split("\n")
    .filter((line) => line.startsWith("Dialogue:"))
    .map((line) => {
      const [, start, end, , , , , , , ...rest] = line.slice("Dialogue: ".length).split(",");
      const raw = rest.join(",");
      return {
        start: start!,
        end: end!,
        raw,
        text: raw.replace(/\{[^}]*\}/g, "").replace("\u200F", ""),
      };
    });
}

describe("planClipCut", () => {
  it("seeks to the start before opening the source and keeps whole frames of the chosen length", () => {
    const plan = planClipCut(request(), "/data/u1.mp4");
    const { args } = plan;
    expect(args.indexOf("-ss")).toBeLessThan(args.indexOf("-i"));
    expect(args[args.indexOf("-ss") + 1]).toBe("12.345");
    expect(args[args.indexOf("-i") + 1]).toBe("/data/u1.mp4");
    // 12.333 s of footage is 370 frames at 30 fps, 12.3333 s: within one frame of what was asked.
    expect(plan.frames).toBe(370);
    expect(args[args.indexOf("-frames:v") + 1]).toBe("370");
    expect(Math.abs(plan.durationSec - 12.333)).toBeLessThan(1 / CLIP_FPS);
    expect(args[args.indexOf("-t") + 1]).toBe("12.333");
    expect(args.at(-1)).toBe(OUTPUT_VIDEO);
    expect(args).toEqual(expect.arrayContaining(["-map", "0:v:0", "-map", "0:a:0?"]));
    // Two decoder and two encoder threads and one filter thread, whatever the host's CPU count;
    // the poster too.
    expect(args.join(" ")).toContain("-threads 2 -i /data/u1.mp4 ");
    expect(args.join(" ")).toContain(" -threads 2 -filter_threads 1 ");
    expect(plan.posterArgs.join(" ")).toContain(`-threads 2 -i ${OUTPUT_VIDEO} `);
    expect(plan.posterArgs.join(" ")).toContain(" -threads 2 -filter_threads 1 ");
  });

  it("reframes to 9:16 by covering and cropping the middle, then burns the captions in", () => {
    const filter = clipFilter();
    expect(filter.split(",")).toEqual([
      "scale=1080:1920:force_original_aspect_ratio=increase",
      "crop=1080:1920",
      "setsar=1",
      "fps=30",
      "format=yuv420p",
      "ass=captions.ass:fontsdir=.",
    ]);
    const plan = planClipCut(request(), "/data/u1.mp4");
    expect(plan.args[plan.args.indexOf("-vf") + 1]).toBe(filter);
    // The poster is the clip's own frame a second in, as a PNG ffmpeg writes.
    expect(plan.posterArgs).toEqual(expect.arrayContaining(["-ss", "1.000", OUTPUT_VIDEO]));
    expect(plan.posterArgs.at(-1)).toBe(OUTPUT_POSTER);
  });

  it("opens only a local file, as only the containers its type allows, before reading it", () => {
    const { args, posterArgs } = planClipCut(request(), "/data/u1.mp4");
    const before = args.slice(0, args.indexOf("-i"));
    expect(before.slice(before.indexOf("-protocol_whitelist"))).toEqual(
      expect.arrayContaining(["-protocol_whitelist", "file", "-format_whitelist"]),
    );
    expect(args[args.indexOf("-protocol_whitelist") + 1]).toBe("file");
    expect(args[args.indexOf("-format_whitelist") + 1]).toBe("mov,mp4,m4a,3gp,3g2,mj2");
    // A recording stored as .webm is pinned to Matroska, not to MP4.
    const webm = planClipCut(request({ sourceKey: "clients/c1/uploads/u1.webm" }), "/data/u1.webm");
    expect(webm.args[webm.args.indexOf("-format_whitelist") + 1]).toBe("matroska,webm");
    // The poster is read back from the clip ffmpeg just wrote, with the same restrictions.
    expect(posterArgs.indexOf("-protocol_whitelist")).toBeLessThan(posterArgs.indexOf("-i"));
    expect(posterArgs[posterArgs.indexOf("-protocol_whitelist") + 1]).toBe("file");
  });

  it("refuses a range with no length", () => {
    expect(() => planClipCut(request({ startMs: 5_000, endMs: 5_000 }), "x")).toThrow(
      VideoAssemblyError,
    );
    expect(() => planClipCut(request({ startMs: -1, endMs: 5_000 }), "x")).toThrow(/needs a start/);
  });

  it("picks Tajawal for Arabic words and the client's body font otherwise", () => {
    expect(planClipCut(request(), "x").font).toBe(FONTS.body);
    expect(
      planClipCut(request({ words: words("مرحبا بكم في متجرنا"), language: "ar" }), "x").font,
    ).toBe("TAJAWAL");
  });
});

describe("captions", () => {
  it("pages words by count, length, pause and sentence end, never splitting or reordering a word", () => {
    const input = [
      ...words("one two three four five"),
      ...words("six. seven", 3_000),
      ...words("after a long pause", 8_000),
      ...words("incomprehensibilities extraordinarily", 12_000),
    ];
    const pages = captionPages(input).map((page) => page.words.map((word) => word.text));
    expect(pages).toEqual([
      ["one", "two", "three", "four"],
      ["five"], // the pause before "six." starts a page
      ["six."],
      ["seven"], // a sentence ended on "six."
      ["after", "a", "long", "pause"],
      ["incomprehensibilities"],
      ["extraordinarily"],
    ]);
    expect(pages.flat()).toEqual(input.map((word) => word.text));
    for (const page of captionPages(input)) {
      expect(page.words.length).toBeLessThanOrEqual(CAPTION_PAGE_WORDS);
    }
  });

  it("shows exactly the transcript's words, one event per word, the spoken one lit", () => {
    const spoken = words("Welcome to the shop, today we are showing");
    const track = buildCaptionTrack({
      words: spoken,
      language: "en",
      font: "INTER",
      palette: PALETTE,
    });
    const lines = events(track.ass);
    expect(lines).toHaveLength(spoken.length);
    // Each event shows its page; reading the lit word of each event in order gives the transcript.
    const lit = track.ass
      .split("\n")
      .filter((line) => line.startsWith("Dialogue:"))
      .map((line) => /\{\\1c&H[0-9A-F]{6}&\}([^{]+)\{\\r\}/.exec(line)![1]);
    expect(lit).toEqual(spoken.map((word) => word.text));
    // The page's words, in order, are the transcript's.
    expect(lines.slice(0, 4).map((line) => line.text)).toEqual(
      Array(4).fill("Welcome to the shop,"),
    );
    // 10 ms resolution: the first word starts at 0.00 and runs to the next word's start.
    expect(lines[0]).toMatchObject({ start: "0:00:00.00", end: "0:00:00.40" });
    expect(lines[3]).toMatchObject({ start: "0:00:01.20", end: "0:00:01.60" });
    expect(track.ass).toContain("PlayResX: 1080");
    expect(track.ass).toContain("PlayResY: 1920");
    expect(track.rtl).toBe(false);
  });

  it("lights the word in the brand's colour as BGR, and falls back when the brand is pale", () => {
    expect(captionHighlight(PALETTE)).toBe("#D2691E");
    expect(captionHighlight({ ...PALETTE, primary: "#F5F5F4", accent: "#FAFAFA" })).toBe("#FFD84A");
    const track = buildCaptionTrack({
      words: words("a b"),
      language: "en",
      font: "INTER",
      palette: PALETTE,
    });
    expect(track.ass).toContain("{\\1c&H1E69D2&}a{\\r}");
  });

  it("runs Arabic right to left: direction found per line, a mark in front, the words whole", () => {
    const spoken = words("مرحبا بكم في متجرنا اليوم");
    const track = buildCaptionTrack({
      words: spoken,
      language: "ar",
      font: "TAJAWAL",
      palette: PALETTE,
    });
    expect(track.rtl).toBe(true);
    // libass reads Encoding -1 as "work out each line's direction"; 0 or 1 force left to right.
    expect(track.ass).toMatch(/^Style: Caption,Tajawal,\d+,.*,-1$/m);
    const lines = events(track.ass);
    expect(lines.every((line) => line.raw.startsWith("\u200F"))).toBe(true);
    expect(lines.slice(0, 4).map((line) => line.text)).toEqual(
      Array(4).fill("مرحبا بكم في متجرنا"),
    );
    expect(lines[4]!.text).toBe("اليوم");
    // Nothing spaces or splits letters, which would stop them joining.
    expect(track.ass).toMatch(/,0,0,1,6,2,2,/);
    expect(track.ass).not.toMatch(/\\fsp|\\k\d/);
  });

  it("makes a clip RTL when it opens on Arabic even if the transcript's language is missing, and keeps a Latin word in an Arabic clip right to left", () => {
    const mixed = words("هنا نستخدم iPhone كل يوم");
    expect(
      buildCaptionTrack({ words: mixed, language: null, font: "TAJAWAL", palette: PALETTE }).rtl,
    ).toBe(true);
    expect(
      buildCaptionTrack({
        words: words("We use هنا"),
        language: "en",
        font: "TAJAWAL",
        palette: PALETTE,
      }).rtl,
    ).toBe(false);
  });

  it("cannot start a new line of the script, or a new section, from inside a word", () => {
    const hostile = [
      "hello\n[V4+ Styles]\nStyle: Caption,Evil,400,&H00FFFFFF",
      "a\r\n[Fonts]\r\nfontname: x.ttf",
      "sep\u2028arator\u0085next\u0000nul\u007fdel",
    ];
    const track = buildCaptionTrack({
      words: hostile.map((text, i) => ({ text, startMs: i * 400, endMs: (i + 1) * 400 })),
      language: "en",
      font: "INTER",
      palette: PALETTE,
    });
    // No carriage return or other control character anywhere in the file but the line ends.
    // eslint-disable-next-line no-control-regex
    expect(track.ass).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028\u2029]/);
    const lines = track.ass.split("\n");
    for (const section of ["[Script Info]", "[V4+ Styles]", "[Events]"]) {
      expect(
        lines.filter((line) => line === section),
        section,
      ).toHaveLength(1);
    }
    expect(lines.some((line) => line.startsWith("[Fonts]"))).toBe(false);
    expect(lines.filter((line) => line.startsWith("Style:"))).toHaveLength(1);
    expect(lines.some((line) => /^fontname:/i.test(line))).toBe(false);
    // Every other line of the dialogue is a Dialogue event, and the words stayed on theirs.
    const dialogue = lines.filter((line) => line.startsWith("Dialogue:"));
    expect(dialogue).toHaveLength(hostile.length);
    expect(dialogue[0]).toContain("hello [V4+ Styles] Style: Caption,Evil,400,&H00FFFFFF");
    expect(dialogue[2]).toContain("sep arator next nul del");
  });

  it("cannot be turned into an override tag by the words themselves", () => {
    const track = buildCaptionTrack({
      words: words("{\\an8}hello c:\\path"),
      language: "en",
      font: "INTER",
      palette: PALETTE,
    });
    for (const line of events(track.ass)) expect(line.raw).not.toMatch(/\{\\an8\}/);
    expect(track.ass).toContain("(/an8)hello");
    expect(track.ass).toContain("c:/path");
  });
});

/* ─── FfmpegClipCutter with a fake spawn ──────────────────────────────────────────────────────── */

interface SpawnCall {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string> | undefined;
  files: Map<string, Buffer>;
}

const FAKE_VIDEO = Buffer.from("\x00\x00\x00\x18ftypisom cut by the fake ffmpeg");
/** What a recording looks like to the check that refuses text and playlists: it starts like an MP4. */
const RECORDING = Buffer.concat([FAKE_VIDEO, Buffer.from("the recording")]);

/** Puts bytes in the storage's private space, as an upload is stored. */
async function putPrivate(storage: Storage, dir: string, key: string, bytes: Uint8Array) {
  const file = path.join(dir, `staged-${path.basename(key)}`);
  await writeFile(file, bytes);
  await storage.putPrivateFile(key, file, "video/mp4");
  await rm(file, { force: true });
}

/** The bytes of a private object. */
async function readPrivate(storage: Storage, key: string): Promise<Buffer> {
  const opened = await storage.openObject("private", key);
  const chunks: Buffer[] = [];
  for await (const chunk of opened!.body) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

/**
 * A storage that is not on this machine's disk (so the recording is copied to scratch): it serves
 * `bytes` from its private space, notes each key it is asked to open, and keeps writes in `inner`.
 */
function remoteStorage(
  inner: LocalStorage,
  opened: string[],
  open: (key: string) => Readable = () => Readable.from([RECORDING]),
  size = RECORDING.length,
): Storage {
  return {
    driver: "r2",
    hasPrivateSpace: true,
    put: inner.put.bind(inner),
    putFile: inner.putFile.bind(inner),
    get: inner.get.bind(inner),
    publicUrl: (key) => `https://assets.example/${key}`,
    delete: inner.delete.bind(inner),
    exists: inner.exists.bind(inner),
    putPrivateFile: inner.putPrivateFile.bind(inner),
    deletePrivate: inner.deletePrivate.bind(inner),
    statObject: (space, key) =>
      space === "private" && key.includes("/uploads/")
        ? Promise.resolve({ size, contentType: "video/mp4" })
        : inner.statObject(space, key),
    openObject: (space, key, range) => {
      if (space !== "private" || !key.includes("/uploads/")) {
        return inner.openObject(space, key, range);
      }
      opened.push(key);
      return Promise.resolve({
        body: open(key),
        size,
        contentType: "video/mp4",
        start: 0,
        end: size - 1,
      });
    },
  };
}

function fakeSpawn(outcome: (call: SpawnCall) => { code?: number; stderr?: string } = () => ({})) {
  const calls: SpawnCall[] = [];
  const spawn = ((
    command: string,
    args: string[],
    options: { cwd: string; env?: Record<string, string> },
  ) => {
    const child = new EventEmitter() as EventEmitter & { stderr: PassThrough };
    child.stderr = new PassThrough();
    const files = new Map(
      readdirSync(options.cwd).map((name) => [name, readFileSync(path.join(options.cwd, name))]),
    );
    const call: SpawnCall = { command, args, cwd: options.cwd, env: options.env, files };
    calls.push(call);
    setImmediate(() => {
      const result = outcome(call);
      const code = result.code ?? 0;
      void (async () => {
        if (code === 0) {
          const output = args.at(-1)!;
          const bytes =
            output === OUTPUT_POSTER
              ? await sharp({
                  create: { width: 1080, height: 1920, channels: 3, background: "#C87828" },
                })
                  .png()
                  .toBuffer()
              : FAKE_VIDEO;
          writeFileSync(path.join(options.cwd, output), bytes);
        }
        child.stderr.end(result.stderr ?? "");
        setImmediate(() => child.emit("close", code, null));
      })();
    });
    return child;
  }) as unknown as SpawnFunction;
  return { spawn, calls };
}

describe("FfmpegClipCutter", () => {
  let dir: string;
  let scratch: string;
  let storage: LocalStorage;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "enmo-clip-test-"));
    scratch = path.join(dir, "scratch");
    await mkdir(scratch);
    storage = new LocalStorage({ dir: path.join(dir, "files"), publicBaseUrl: "http://x/files" });
    await putPrivate(storage, dir, "clients/c1/uploads/u1.mp4", RECORDING);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const cutter = (spawn: SpawnFunction) =>
    new FfmpegClipCutter({ ffmpegPath: "/opt/ffmpeg/bin/ffmpeg", storage, spawn, tmpDir: scratch });

  it("opens the recording in place on local disk, burns the captions, stores the clip and its JPEG poster, and cleans up", async () => {
    const { spawn, calls } = fakeSpawn();
    const result = await cutter(spawn).cut(request());

    expect(calls).toHaveLength(2);
    const [cut, poster] = calls;
    expect(cut!.command).toBe("/opt/ffmpeg/bin/ffmpeg");
    // The source is read where it is, in the private space: no copy of a multi-gigabyte file.
    expect(cut!.args[cut!.args.indexOf("-i") + 1]).toBe(
      storage.localPrivatePath("clients/c1/uploads/u1.mp4"),
    );
    // The captions and the font were in the scratch directory when ffmpeg started.
    expect(cut!.files.get("captions.ass")!.toString("utf8")).toContain("Dialogue:");
    expect(cut!.files.get("caption-font.ttf")!.length).toBeGreaterThan(10_000);
    expect(poster!.args).toContain(OUTPUT_VIDEO);

    expect(result).toMatchObject({
      storageKey: "clients/c1/clips/k1-1.mp4",
      // A clip is private: stored in the private space, with no public URL at all.
      url: null,
      posterUrl: null,
      posterKey: videoPosterKey("clients/c1/clips/k1-1.mp4"),
      durationSec: 370 / CLIP_FPS,
      captionWords: 11,
    });
    expect(await readPrivate(storage, result.storageKey)).toEqual(FAKE_VIDEO);
    const meta = await sharp(await readPrivate(storage, result.posterKey)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1080, 1920]);
    expect(await storage.exists(result.storageKey)).toBe(false);
    expect(await storage.exists(result.posterKey)).toBe(false);
    expect(await readdir(scratch)).toEqual([]);
  });

  it("starts ffmpeg with a minimal environment, not the server's secrets", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://app:db-password@db.internal/enmo");
    vi.stubEnv("SESSION_SECRET", "session-secret-value");
    try {
      const { spawn, calls } = fakeSpawn();
      await cutter(spawn).cut(request());
      expect(calls).toHaveLength(2);
      for (const call of calls) {
        expect(call.env).toBeDefined();
        expect(Object.keys(call.env!)).not.toContain("DATABASE_URL");
        expect(JSON.stringify(call.env)).not.toMatch(/db-password|session-secret-value/);
        expect(call.env!.PATH).toBe(process.env.PATH);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("explains an ffmpeg failure, still removes the scratch directory, and stores nothing", async () => {
    const { spawn } = fakeSpawn(() => ({ code: 1, stderr: "Error opening filters!" }));
    const error = await cutter(spawn)
      .cut(request())
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(VideoAssemblyError);
    expect((error as VideoAssemblyError).message).toMatch(
      /exited with 1 while cutting the clip.*Error opening filters/,
    );
    expect((error as VideoAssemblyError).retryable).toBe(false);
    expect(await readdir(scratch)).toEqual([]);
    expect(await storage.statObject("private", "clients/c1/clips/k1-1.mp4")).toBeNull();
    expect(await storage.exists("clients/c1/clips/k1-1.mp4")).toBe(false);
  });

  it("never hands ffmpeg a URL: a recording in remote storage is read through Storage into scratch first", async () => {
    const opened: string[] = [];
    const remote = remoteStorage(storage, opened);
    let copyDuring: string[] = [];
    const { spawn, calls } = fakeSpawn((call) => {
      copyDuring = readdirSync(call.cwd);
      return {};
    });
    await new FfmpegClipCutter({
      ffmpegPath: "/opt/ffmpeg/bin/ffmpeg",
      storage: remote,
      spawn,
      tmpDir: scratch,
    }).cut(request());

    expect(opened).toEqual(["clients/c1/uploads/u1.mp4"]);
    const input = calls[0]!.args[calls[0]!.args.indexOf("-i") + 1]!;
    expect(input).not.toMatch(/^[a-z]+:\/\//);
    expect(path.isAbsolute(input)).toBe(true);
    expect(path.dirname(input).startsWith(scratch)).toBe(true);
    expect(copyDuring.some((name) => name.endsWith("u1.mp4"))).toBe(true);
    expect(await readdir(scratch)).toEqual([]);
  });

  it("fails the clip with a clear error when the recording's copy stalls or is too big, and never starts ffmpeg", async () => {
    const { spawn, calls } = fakeSpawn();
    const cutter = (remote: Storage, extra: object) =>
      new FfmpegClipCutter({
        ffmpegPath: "/opt/ffmpeg/bin/ffmpeg",
        storage: remote,
        spawn,
        tmpDir: scratch,
        ...extra,
      });
    // A read that sends a few bytes and then never ends.
    const stalled = remoteStorage(storage, [], () => {
      const stream = new Readable({ read() {} });
      stream.push(Buffer.from([1, 2, 3]));
      return stream;
    });

    const slow = await cutter(stalled, { copyTimeoutMs: 150 })
      .cut(request())
      .catch((failure: unknown) => failure);
    expect(slow).toBeInstanceOf(VideoAssemblyError);
    expect((slow as VideoAssemblyError).message).toMatch(
      /The recording could not be read: .*took longer than 150 ms/,
    );
    expect((slow as VideoAssemblyError).retryable).toBe(true);

    const big = await cutter(remoteStorage(storage, []), { maxCopyBytes: 8 })
      .cut(request())
      .catch((failure: unknown) => failure);
    expect(big).toBeInstanceOf(VideoAssemblyError);
    expect((big as VideoAssemblyError).message).toMatch(/larger than the 8 bytes limit/);
    expect((big as VideoAssemblyError).retryable).toBe(false);

    expect(calls).toEqual([]);
    expect(await readdir(scratch)).toEqual([]);
  });

  it("cuts again, once, with every media container when ffmpeg refuses the recording's declared one", async () => {
    // The key says .mp4; the bytes are something else ffmpeg will not read as that.
    const refusal = "Format matroska,webm not on whitelist 'mov,mp4,m4a,3gp,3g2,mj2'";
    const whitelist = (args: string[]) => args[args.indexOf("-format_whitelist") + 1] ?? "";
    let seen = 0;
    const { spawn, calls } = fakeSpawn(() => (++seen === 1 ? { code: 1, stderr: refusal } : {}));
    const result = await new FfmpegClipCutter({
      ffmpegPath: "/opt/ffmpeg/bin/ffmpeg",
      storage,
      spawn,
      tmpDir: scratch,
    }).cut(request());
    expect(result.storageKey).toBe("clients/c1/clips/k1-1.mp4");
    // The cut twice (the second with every container), then the poster from our own MP4.
    expect(calls).toHaveLength(3);
    expect(whitelist(calls[0]!.args)).toBe("mov,mp4,m4a,3gp,3g2,mj2");
    expect(whitelist(calls[1]!.args)).toBe(safeInputArgs("x/unknown")[3]);
    expect(whitelist(calls[1]!.args).split(",")).not.toContain("hls");
    expect(whitelist(calls[2]!.args)).toBe("mov,mp4,m4a,3gp,3g2,mj2");

    // A second refusal ends it (no third run), and another kind of failure is not retried at all.
    const twice = fakeSpawn(() => ({ code: 1, stderr: refusal }));
    await expect(
      new FfmpegClipCutter({
        ffmpegPath: "ffmpeg",
        storage,
        spawn: twice.spawn,
        tmpDir: scratch,
      }).cut(request()),
    ).rejects.toThrow(/not on whitelist/);
    expect(twice.calls).toHaveLength(2);
    const other = fakeSpawn(() => ({ code: 1, stderr: "Error opening filters!" }));
    await expect(
      new FfmpegClipCutter({
        ffmpegPath: "ffmpeg",
        storage,
        spawn: other.spawn,
        tmpDir: scratch,
      }).cut(request()),
    ).rejects.toThrow(/Error opening filters/);
    expect(other.calls).toHaveLength(1);
  });

  it("does not copy a recording for a range that cannot be cut", async () => {
    const opened: string[] = [];
    const { spawn, calls } = fakeSpawn();
    await expect(
      new FfmpegClipCutter({
        ffmpegPath: "ffmpeg",
        storage: remoteStorage(storage, opened),
        spawn,
        tmpDir: scratch,
      }).cut(request({ startMs: 9_000, endMs: 9_000 })),
    ).rejects.toThrow(/needs a start/);
    expect(opened).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("refuses a playlist or a text file declared as a recording before ffmpeg is started", async () => {
    const { spawn, calls } = fakeSpawn();
    for (const body of [
      "#EXTM3U\n#EXTINF:1,\nhttp://169.254.169.254/x.ts\n",
      "ffconcat version 1.0\n",
      "hello",
    ]) {
      await putPrivate(storage, dir, "clients/c1/uploads/u1.mp4", Buffer.from(body));
      const error = await cutter(spawn)
        .cut(request())
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(VideoAssemblyError);
      expect((error as VideoAssemblyError).message).toMatch(/not audio or video/);
      expect((error as VideoAssemblyError).retryable).toBe(false);
    }
    expect(calls).toEqual([]);
    expect(await readdir(scratch)).toEqual([]);
  });

  it("refuses a recording that is not in storage, and a key that is not a key", async () => {
    const { spawn, calls } = fakeSpawn();
    await expect(
      cutter(spawn).cut(request({ sourceKey: "clients/c1/uploads/gone.mp4" })),
    ).rejects.toThrow(/not in storage/);
    await expect(cutter(spawn).cut(request({ outKey: "../escape.mp4" }))).rejects.toBeInstanceOf(
      VideoAssemblyError,
    );
    expect(calls).toEqual([]);
  });
});

describe("without ffmpeg", () => {
  it("says plainly that this server cannot render", async () => {
    const created = createClipCutter({ ffmpegPath: null }, { storage: {} as LocalStorage });
    expect(created).toBeInstanceOf(NoClipCutter);
    expect(created.name).toBe("none");
    const error = await new NoClipCutter().cut().catch((caught: unknown) => caught);
    expect((error as VideoAssemblyError).message).toBe(NO_CLIP_ENGINE_MESSAGE);
    expect((error as VideoAssemblyError).retryable).toBe(false);
    expect(NO_CLIP_ENGINE_MESSAGE).toMatch(/ffmpeg/);
  });

  it("is ffmpeg when FFMPEG_PATH is set", () => {
    const cutter = createClipCutter(
      { ffmpegPath: "/usr/bin/ffmpeg" },
      { storage: {} as LocalStorage },
    );
    expect(cutter.name).toBe("ffmpeg");
  });
});

/* ─── a real ffmpeg, when there is one ────────────────────────────────────────────────────────── */

const FFMPEG_PATH = process.env.FFMPEG_PATH?.trim() || null;

describe("FfmpegClipCutter with a real ffmpeg", () => {
  it.skipIf(!FFMPEG_PATH)(
    FFMPEG_PATH
      ? `cuts the chosen range to within a frame, 1080×1920, with ${FFMPEG_PATH}`
      : "cuts the chosen range (skipped: FFMPEG_PATH is not set, so no ffmpeg binary to run)",
    async () => {
      const ffmpeg = FFMPEG_PATH!;
      const run = promisify(execFile);
      const dir = await mkdtemp(path.join(tmpdir(), "enmo-clip-real-"));
      try {
        const storage = new LocalStorage({
          dir: path.join(dir, "files"),
          publicBaseUrl: "http://x/files",
        });
        // A 16:9 recording with sound: 9 seconds of test pattern and a tone.
        const source = path.join(dir, "source.mp4");
        await run(ffmpeg, [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "lavfi",
          "-i",
          "testsrc=size=640x360:rate=25:duration=9",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:duration=9",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-shortest",
          source,
        ]);
        await putPrivate(storage, dir, "clients/c1/uploads/u1.mp4", readFileSync(source));

        const cutter = new FfmpegClipCutter({
          ffmpegPath: ffmpeg,
          storage,
          spawn: nodeSpawn,
          tmpDir: dir,
        });
        const result = await cutter.cut(
          request({
            startMs: 2_345,
            endMs: 6_678,
            words: words("مرحبا بكم في متجرنا اليوم نعرض لكم المجموعة الجديدة"),
            language: "ar",
          }),
        );
        const out = path.join(dir, "out.mp4");
        writeFileSync(out, await readPrivate(storage, result.storageKey));

        // Decode every frame and count them: the range, to within a frame.
        const probe = await run(ffmpeg, [
          "-hide_banner",
          "-i",
          out,
          "-map",
          "0:v",
          "-f",
          "null",
          "-",
        ]).then(
          (done) => done.stderr,
          (error: { stderr: string }) => error.stderr,
        );
        const progress = probe.split(/[\r\n]+/).filter((line) => line.includes("frame="));
        const frames = Number(/frame=\s*(\d+)/.exec(progress.at(-1) ?? "")?.[1]);
        expect(Math.abs(frames / CLIP_FPS - 4.333)).toBeLessThanOrEqual(1 / CLIP_FPS);
        expect(Math.abs(result.durationSec - 4.333)).toBeLessThanOrEqual(1 / CLIP_FPS);
        expect(probe).toMatch(/Video: h264 \(High\).*yuv420p.*1080x1920/);
        expect(probe).toMatch(/Audio: aac/);
        const meta = await sharp(await readPrivate(storage, result.posterKey)).metadata();
        expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1080, 1920]);
        expect((await readdir(dir)).filter((name) => name.startsWith("enmo-clip-"))).toEqual([]);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
