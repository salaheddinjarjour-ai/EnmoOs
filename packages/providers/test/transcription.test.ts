import { EventEmitter } from "node:events";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MockTranscription,
  OpenAiTranscription,
  TranscriptionError,
  createTranscriptionProvider,
  AUDIO_EXTRACT_MAX_SECONDS,
  audioExtractArgs,
  languageCode,
  type AudioSpawnFunction,
  type SpawnFunction,
  type TranscribeRequest,
} from "../src";
import { runFfmpeg } from "../src/video/ffmpeg";

/** The start of an MP4 file: what the check that refuses playlists and text lets through. */
const MP4_HEAD = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from("ftypisom"),
  Buffer.alloc(16),
]);

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "enmo-transcription-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const request = (overrides: Partial<TranscribeRequest> = {}): TranscribeRequest => ({
  filePath: path.join(dir, "note.webm"),
  fileName: "note.webm",
  mimeType: "audio/webm",
  bytes: 4000,
  language: null,
  ...overrides,
});

describe("MockTranscription", () => {
  const mock = new MockTranscription();

  it("reads the same file the same way every time, without opening it", async () => {
    const first = await mock.transcribe(request({ filePath: "/no/such/file" }));
    const again = await mock.transcribe(request({ filePath: "/elsewhere" }));
    expect(again).toEqual(first);
    expect(first.language).toBe("en");
    expect(first.text).toBe(first.segments.map((segment) => segment.text).join(" "));
  });

  it("claims no length for the recording: it never opened the file, so it can't know", async () => {
    // The length of its sample sentences used to become the upload's: 0:21 for a 27.6 s clip.
    const result = await mock.transcribe(request({ fileName: "clip.mp4", bytes: 9_400_000 }));
    expect(result.segments.length).toBeGreaterThan(2);
    expect(result.durationSec).toBeNull();
  });

  it("speaks Arabic when asked and times every word inside its segment", async () => {
    const result = await mock.transcribe(request({ language: "ar" }));
    expect(result.language).toBe("ar");
    expect(result.text).toMatch(/[؀-ۿ]/);
    let previousEnd = -1;
    for (const segment of result.segments) {
      expect(segment.startMs).toBeGreaterThan(previousEnd);
      expect(segment.words.length).toBeGreaterThan(2);
      for (const word of segment.words) {
        expect(word.startMs).toBeGreaterThanOrEqual(segment.startMs);
        expect(word.endMs).toBeLessThanOrEqual(segment.endMs);
      }
      previousEnd = segment.endMs;
    }
  });

  it("is what createTranscriptionProvider gives by default", () => {
    expect(
      createTranscriptionProvider(
        { apiUrl: null, apiKey: null, model: "m", ffmpegPath: null },
        { fetch },
      ).name,
    ).toBe("mock");
    expect(
      createTranscriptionProvider(
        { provider: "openai", apiUrl: "https://x/v1", apiKey: "k", model: "m", ffmpegPath: null },
        { fetch },
      ).name,
    ).toBe("openai");
  });
});

const verbose = {
  language: "arabic",
  duration: 7.5,
  text: " مرحبا بكم. هذا اختبار. ",
  segments: [
    { start: 0, end: 3.2, text: " مرحبا بكم." },
    { start: 3.2, end: 7.5, text: " هذا اختبار." },
  ],
  words: [
    { word: "مرحبا", start: 0.1, end: 0.9 },
    { word: "بكم", start: 1, end: 1.6 },
    { word: "هذا", start: 3.3, end: 3.8 },
    { word: "اختبار", start: 4, end: 5 },
  ],
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function openAi(
  fetchImpl: typeof globalThis.fetch,
  extra: Partial<ConstructorParameters<typeof OpenAiTranscription>[0]> = {},
) {
  return new OpenAiTranscription({
    apiUrl: "https://stt.example/v1/",
    apiKey: "sk-test-not-real",
    model: "whisper-1",
    fetch: fetchImpl,
    ffmpegPath: null,
    tmpDir: path.join(dir, "tmp"),
    ...extra,
  });
}

describe("OpenAiTranscription", () => {
  it("posts the file as multipart with the key, the model and the language, and keeps word timings", async () => {
    await writeFile(path.join(dir, "note.webm"), "audio bytes");
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn((url: string, init?: RequestInit) => {
      calls.push({ url, init: init! });
      return Promise.resolve(jsonResponse(verbose));
    }) as unknown as typeof globalThis.fetch;

    const result = await openAi(fetchImpl).transcribe(request({ language: "ar" }));

    expect(calls[0]!.url).toBe("https://stt.example/v1/audio/transcriptions");
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.init.headers).toEqual({ authorization: "Bearer sk-test-not-real" });
    const form = calls[0]!.init.body as FormData;
    expect(form.get("model")).toBe("whisper-1");
    expect(form.get("language")).toBe("ar");
    expect(form.get("response_format")).toBe("verbose_json");
    expect(form.getAll("timestamp_granularities[]")).toEqual(["word", "segment"]);
    expect((form.get("file") as File).name).toBe("note.webm");

    expect(result.language).toBe("ar");
    expect(result.durationSec).toBe(7.5);
    expect(result.text).toBe("مرحبا بكم. هذا اختبار.");
    expect(result.segments).toEqual([
      {
        startMs: 0,
        endMs: 3200,
        text: "مرحبا بكم.",
        words: [
          { startMs: 100, endMs: 900, text: "مرحبا" },
          { startMs: 1000, endMs: 1600, text: "بكم" },
        ],
      },
      {
        startMs: 3200,
        endMs: 7500,
        text: "هذا اختبار.",
        words: [
          { startMs: 3300, endMs: 3800, text: "هذا" },
          { startMs: 4000, endMs: 5000, text: "اختبار" },
        ],
      },
    ]);
  });

  it("does not send a language it was not given, and takes a server that only timed the text", async () => {
    await writeFile(path.join(dir, "note.webm"), "audio bytes");
    let form: FormData | undefined;
    const fetchImpl = ((_url: string, init: RequestInit) => {
      form = init.body as FormData;
      return Promise.resolve(jsonResponse({ text: "hello there", language: "english" }));
    }) as unknown as typeof globalThis.fetch;

    const result = await openAi(fetchImpl).transcribe(request());

    expect(form!.has("language")).toBe(false);
    expect(result).toEqual({
      language: "en",
      text: "hello there",
      segments: [],
      durationSec: null,
    });
  });

  it("marks a busy or broken service retryable and a refusal not", async () => {
    await writeFile(path.join(dir, "note.webm"), "audio bytes");
    const answer = (status: number) =>
      (() =>
        Promise.resolve(new Response("nope", { status }))) as unknown as typeof globalThis.fetch;

    await expect(openAi(answer(429)).transcribe(request())).rejects.toMatchObject({
      retryable: true,
    });
    await expect(openAi(answer(503)).transcribe(request())).rejects.toMatchObject({
      retryable: true,
    });
    await expect(openAi(answer(401)).transcribe(request())).rejects.toMatchObject({
      retryable: false,
      message: "The transcription service answered 401: nope",
    });
    const down = (() =>
      Promise.reject(new Error("ECONNRESET"))) as unknown as typeof globalThis.fetch;
    await expect(openAi(down).transcribe(request())).rejects.toMatchObject({ retryable: true });
  });

  it("never puts the key in an error", async () => {
    await writeFile(path.join(dir, "note.webm"), "audio bytes");
    const fetchImpl = (() =>
      Promise.resolve(new Response("bad", { status: 400 }))) as unknown as typeof globalThis.fetch;
    const error = await openAi(fetchImpl)
      .transcribe(request())
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TranscriptionError);
    expect(JSON.stringify(error) + String((error as Error).message)).not.toContain(
      "sk-test-not-real",
    );
  });

  it("makes every word one clean line: a service that sends a line break or control character inside a word", async () => {
    await writeFile(path.join(dir, "note.webm"), "audio bytes");
    const fetchImpl = (() =>
      Promise.resolve(
        jsonResponse({
          language: "english",
          text: "hello there",
          segments: [{ start: 0, end: 2, text: "hello there" }],
          words: [
            { word: " hello\n[V4+ Styles]\r\n", start: 0, end: 1 },
            { word: "\n", start: 1, end: 1.2 },
            { word: "the\u0000re\u2028", start: 1.2, end: 2 },
          ],
        }),
      )) as unknown as typeof globalThis.fetch;
    const result = await openAi(fetchImpl).transcribe(request());
    expect(result.segments[0]!.words.map((word) => word.text)).toEqual([
      "hello [V4+ Styles]",
      "the re",
    ]);
  });

  it("needs ffmpeg for video, and says so without calling the service", async () => {
    await writeFile(path.join(dir, "clip.mp4"), "video bytes");
    const fetchImpl = vi.fn();
    const error = await openAi(fetchImpl as unknown as typeof globalThis.fetch)
      .transcribe(
        request({
          filePath: path.join(dir, "clip.mp4"),
          fileName: "clip.mp4",
          mimeType: "video/mp4",
        }),
      )
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      retryable: false,
      message: expect.stringContaining("FFMPEG_PATH") as string,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends only the speech of a video, taken out by ffmpeg, and removes it afterwards", async () => {
    await writeFile(path.join(dir, "clip.mp4"), MP4_HEAD);
    const argsSeen: string[][] = [];
    const spawn: AudioSpawnFunction = (_command, args) => {
      argsSeen.push([...args]);
      const child = new EventEmitter();
      void writeFile(args.at(-1)!, "mp3 bytes").then(() => child.emit("close", 0));
      return Object.assign(child, { stderr: null });
    };
    let sentName = "";
    const fetchImpl = ((_url: string, init: RequestInit) => {
      sentName = ((init.body as FormData).get("file") as File).name;
      return Promise.resolve(jsonResponse({ text: "ok", language: "en" }));
    }) as unknown as typeof globalThis.fetch;

    const result = await openAi(fetchImpl, { ffmpegPath: "/usr/bin/ffmpeg", spawn }).transcribe(
      request({
        filePath: path.join(dir, "clip.mp4"),
        fileName: "clip.mp4",
        mimeType: "video/mp4",
        bytes: 2e9,
      }),
    );

    expect(result.text).toBe("ok");
    expect(sentName).toBe("speech.mp3");
    expect(argsSeen[0]).toEqual(
      expect.arrayContaining(["-i", path.join(dir, "clip.mp4"), "-vn", "-ac", "1"]),
    );
    expect(await readdir(path.join(dir, "tmp"))).toEqual([]);
  });

  it("opens the upload as a local file and as only the containers its type allows", async () => {
    await writeFile(path.join(dir, "clip.mp4"), MP4_HEAD);
    const argsSeen: string[][] = [];
    const spawn: AudioSpawnFunction = (_command, args) => {
      argsSeen.push([...args]);
      const child = new EventEmitter();
      void writeFile(args.at(-1)!, "mp3 bytes").then(() => child.emit("close", 0));
      return Object.assign(child, { stderr: null });
    };
    const fetchImpl = (() =>
      Promise.resolve(jsonResponse({ text: "ok" }))) as unknown as typeof globalThis.fetch;
    await openAi(fetchImpl, { ffmpegPath: "/usr/bin/ffmpeg", spawn }).transcribe(
      request({
        filePath: path.join(dir, "clip.mp4"),
        fileName: "clip.mp4",
        mimeType: "video/mp4",
        bytes: 2e9,
      }),
    );
    const args = argsSeen[0]!;
    expect(args.indexOf("-protocol_whitelist")).toBeLessThan(args.indexOf("-i"));
    expect(args[args.indexOf("-protocol_whitelist") + 1]).toBe("file");
    expect(args.indexOf("-format_whitelist")).toBeLessThan(args.indexOf("-i"));
    expect(args[args.indexOf("-format_whitelist") + 1]).toBe("mov,mp4,m4a,3gp,3g2,mj2");
    expect(audioExtractArgs("a", "b", { mimeType: "video/webm" })).toContain("matroska,webm");
    expect(audioExtractArgs("a", "b", { mimeType: "audio/mpeg" })).toContain("mp3");
  });

  it("refuses a playlist or a text file declared as video before ffmpeg is started", async () => {
    let started = 0;
    const spawn: AudioSpawnFunction = () => {
      started += 1;
      return Object.assign(new EventEmitter(), { stderr: null });
    };
    for (const body of [
      "#EXTM3U\n#EXTINF:1,\nhttp://169.254.169.254/latest/x.ts\n",
      "ffconcat version 1.0\nfile 'x'\n",
      "plain words",
    ]) {
      await writeFile(path.join(dir, "clip.mp4"), body);
      const error = await openAi(vi.fn() as unknown as typeof globalThis.fetch, {
        ffmpegPath: "/usr/bin/ffmpeg",
        spawn,
      })
        .transcribe(
          request({
            filePath: path.join(dir, "clip.mp4"),
            fileName: "clip.mp4",
            mimeType: "video/mp4",
            bytes: 2e9,
          }),
        )
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TranscriptionError);
      expect(error).toMatchObject({
        retryable: false,
        message: expect.stringContaining("not audio or video") as string,
      });
    }
    expect(started).toBe(0);
    expect(await readdir(path.join(dir, "tmp")).catch(() => [])).toEqual([]);
  });

  it("reports an ffmpeg failure as final", async () => {
    await writeFile(path.join(dir, "clip.mp4"), MP4_HEAD);
    const spawn: AudioSpawnFunction = () => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 1));
      return Object.assign(child, { stderr: null });
    };
    await expect(
      openAi(vi.fn() as unknown as typeof globalThis.fetch, {
        ffmpegPath: "ffmpeg",
        spawn,
      }).transcribe(
        request({
          filePath: path.join(dir, "clip.mp4"),
          fileName: "clip.mp4",
          mimeType: "video/mp4",
        }),
      ),
    ).rejects.toMatchObject({
      retryable: false,
      message: expect.stringContaining("exited with 1") as string,
    });
  });

  it("stops an ffmpeg that never exits, fails the transcript for good, and leaves no file behind", async () => {
    await writeFile(path.join(dir, "clip.mp4"), MP4_HEAD);
    const signals: (NodeJS.Signals | number | undefined)[] = [];
    const spawn: AudioSpawnFunction = () => {
      const child = new EventEmitter();
      // A process that waits for ever, until it is killed.
      return Object.assign(child, {
        stderr: null,
        kill: (signal?: NodeJS.Signals | number) => {
          signals.push(signal);
          queueMicrotask(() => child.emit("close", null, signal));
          return true;
        },
      });
    };
    const error = await openAi(vi.fn() as unknown as typeof globalThis.fetch, {
      ffmpegPath: "ffmpeg",
      spawn,
      ffmpegTimeoutMs: 40,
    })
      .transcribe(
        request({
          filePath: path.join(dir, "clip.mp4"),
          fileName: "clip.mp4",
          mimeType: "video/mp4",
        }),
      )
      .catch((e: unknown) => e);
    expect(signals).toEqual(["SIGKILL"]);
    expect(error).toBeInstanceOf(TranscriptionError);
    expect(error).toMatchObject({
      retryable: false,
      message: expect.stringMatching(/timed out after 40 ms/) as string,
    });
    expect(await readdir(path.join(dir, "tmp"))).toEqual([]);
  });

  it("caps what ffmpeg may write: the length, and a size just past what the service takes", async () => {
    await writeFile(path.join(dir, "clip.mp4"), MP4_HEAD);
    const argsSeen: string[][] = [];
    const spawn: AudioSpawnFunction = (_command, args) => {
      argsSeen.push([...args]);
      const child = new EventEmitter();
      void writeFile(args.at(-1)!, "mp3 bytes").then(() => child.emit("close", 0));
      return Object.assign(child, { stderr: null });
    };
    const fetchImpl = (() =>
      Promise.resolve(jsonResponse({ text: "ok" }))) as unknown as typeof globalThis.fetch;
    await openAi(fetchImpl, { ffmpegPath: "ffmpeg", spawn, maxUploadBytes: 5_000_000 }).transcribe(
      request({
        filePath: path.join(dir, "clip.mp4"),
        fileName: "clip.mp4",
        mimeType: "video/mp4",
      }),
    );
    const args = argsSeen[0]!;
    // Both are output options, so they sit before the output path.
    expect(args.slice(-5, -1)).toEqual([
      "-t",
      String(AUDIO_EXTRACT_MAX_SECONDS),
      "-fs",
      String(5_000_000 + 1024 * 1024),
    ]);
    expect(
      audioExtractArgs("a", "b", {
        mimeType: "audio/mpeg",
        maxSeconds: 60,
        maxBytes: 2_000_000,
      }).slice(-5),
    ).toEqual(["-t", "60", "-fs", "2000000", "b"]);
  });

  it("gives up on an ffmpeg that ignores being killed, instead of holding the worker", async () => {
    const child = new EventEmitter();
    let killed = 0;
    const run = runFfmpeg({
      spawn: (() =>
        Object.assign(child, {
          stderr: null,
          kill: () => {
            killed += 1;
            return true;
          },
        })) as unknown as SpawnFunction,
      command: "ffmpeg",
      args: [],
      cwd: dir,
      timeoutMs: 20,
      killGraceMs: 20,
      doing: "extracting the speech",
    });
    await expect(run).rejects.toThrow(/timed out after 20 ms/);
    expect(killed).toBe(1);
  });
});

describe("languageCode", () => {
  it("maps English names to codes, keeps codes, and falls back to the language asked for", () => {
    expect(languageCode("Arabic", null)).toBe("ar");
    expect(languageCode("fr", null)).toBe("fr");
    expect(languageCode("klingon quartet", "ar")).toBe("ar");
    expect(languageCode(undefined, "ar")).toBe("ar");
    expect(languageCode(undefined, null)).toBeNull();
  });
});
