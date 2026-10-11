import { execFile, spawn as nodeSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultVisualStyle } from "@enmo/shared";
import {
  FfmpegClipCutter,
  LocalStorage,
  StorageCopyError,
  TranscriptionError,
  VideoAssemblyError,
  audioExtractArgs,
  demuxersFor,
  extractAudio,
  planClipCut,
  safeInputArgs,
  whyNotMedia,
  withLocalCopy,
  type AudioSpawnFunction,
  type ClipCutRequest,
  type Storage,
} from "../src";

/*
 * Uploaded media is untrusted bytes. ffmpeg may only open local files, only as the container its
 * declared type can be, and never a playlist or a text file.
 */

/** The start of an MP4 file: the box size (with NULs) and "ftypisom". */
const MP4_HEAD = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from("ftypisom"),
  Buffer.alloc(16),
]);

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "enmo-ffmpeg-input-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const HLS = [
  "#EXTM3U",
  "#EXT-X-VERSION:3",
  "#EXT-X-TARGETDURATION:2",
  "#EXTINF:1.0,",
  "http://127.0.0.1:9/never.ts",
  "#EXT-X-ENDLIST",
  "",
].join("\n");

describe("demuxersFor and safeInputArgs", () => {
  it("pins each declared type to its own containers, and never to a playlist or script demuxer", () => {
    expect(demuxersFor("video/mp4")).toBe("mov,mp4,m4a,3gp,3g2,mj2");
    expect(demuxersFor("video/quicktime")).toBe("mov,mp4,m4a,3gp,3g2,mj2");
    expect(demuxersFor("video/webm")).toBe("matroska,webm");
    expect(demuxersFor("audio/webm;codecs=opus")).toBe("matroska,webm");
    expect(demuxersFor("audio/mpeg")).toBe("mp3");
    expect(demuxersFor("audio/wav")).toBe("wav");
    for (const type of ["video/mp4", "audio/mpeg", "something/odd", ""]) {
      const names = demuxersFor(type).split(",");
      for (const forbidden of ["hls", "applehttp", "concat", "dash", "sdp", "rtsp", "image2"]) {
        expect(names, `${type} must not allow ${forbidden}`).not.toContain(forbidden);
      }
    }
    // A type the table doesn't know gets every media container, which is still a closed list.
    expect(demuxersFor("something/odd").split(",")).toEqual(
      expect.arrayContaining(["mp4", "matroska", "mp3", "wav", "flac", "ogg", "aac"]),
    );
  });

  it("opens local files only, before anything else", () => {
    expect(safeInputArgs("video/mp4")).toEqual([
      "-protocol_whitelist",
      "file",
      "-format_whitelist",
      "mov,mp4,m4a,3gp,3g2,mj2",
    ]);
  });
});

describe("whyNotMedia", () => {
  const write = async (name: string, body: Buffer | string) => {
    const file = path.join(dir, name);
    await writeFile(file, body);
    return file;
  };

  it("refuses a playlist, a concat script, plain text in any language, and an empty file", async () => {
    expect(await whyNotMedia(await write("a.mp4", HLS))).toMatch(/playlist or a script/);
    expect(await whyNotMedia(await write("b.mp4", "﻿  #EXTM3U\n"))).toMatch(/playlist or a script/);
    expect(await whyNotMedia(await write("c.mp4", "ffconcat version 1.0\nfile 'x.mp4'\n"))).toMatch(
      /playlist or a script/,
    );
    expect(await whyNotMedia(await write("d.mp4", "just some words\n"))).toMatch(/plain text/);
    expect(await whyNotMedia(await write("e.mp4", "مرحبا بكم في متجرنا\n"))).toMatch(/plain text/);
    expect(await whyNotMedia(await write("f.mp4", Buffer.alloc(0)))).toMatch(/empty/);
  });

  it("lets real media through: MP4, MP3 with a tag, MP4 with a long ASCII tail", async () => {
    expect(await whyNotMedia(await write("a.mp4", MP4_HEAD))).toBeNull();
    expect(
      await whyNotMedia(
        await write(
          "b.mp3",
          Buffer.concat([Buffer.from("ID3\x03\x00\x00\x00\x00\x00\x10"), Buffer.alloc(50)]),
        ),
      ),
    ).toBeNull();
    expect(
      await whyNotMedia(await write("c.aac", Buffer.from([0xff, 0xf1, 0x50, 0x80, 0x01]))),
    ).toBeNull();
    expect(
      await whyNotMedia(
        await write("d.mp4", Buffer.concat([MP4_HEAD, Buffer.from("x".repeat(5000))])),
      ),
    ).toBeNull();
  });
});

/* ─── a file whose declared type is not its real container ───────────────────────────────────── */

/** ffmpeg's own refusal when the file's container is not on the `-format_whitelist`. */
const WHITELIST_REFUSAL =
  "[mov,mp4,m4a,3gp,3g2,mj2 @ 0x1] Format mov,mp4,m4a,3gp,3g2,mj2 not on whitelist 'mp3'";

describe("retrying with every media container", () => {
  const FORBIDDEN = ["hls", "applehttp", "concat", "dash", "sdp", "rtsp", "image2", "lavfi"];

  it("builds the wider arguments from the closed list of media containers, never a playlist format", () => {
    const declared = safeInputArgs("audio/mpeg");
    const wide = safeInputArgs("audio/mpeg", { anyMedia: true });
    expect(declared).toEqual(["-protocol_whitelist", "file", "-format_whitelist", "mp3"]);
    // Still local files only, still before anything else; only the containers change.
    expect(wide.slice(0, 3)).toEqual(["-protocol_whitelist", "file", "-format_whitelist"]);
    const names = wide[3]!.split(",");
    expect(names).toEqual(
      expect.arrayContaining([
        "mov",
        "mp4",
        "m4a",
        "matroska",
        "webm",
        "mp3",
        "aac",
        "ogg",
        "wav",
        "flac",
      ]),
    );
    for (const forbidden of FORBIDDEN) expect(names).not.toContain(forbidden);
    // The audio and clip builders carry it through, in front of -i.
    const audio = audioExtractArgs("in", "out.mp3", { mimeType: "audio/mpeg", anyMedia: true });
    expect(audio[audio.indexOf("-format_whitelist") + 1]).toBe(wide[3]);
    expect(audio.indexOf("-format_whitelist")).toBeLessThan(audio.indexOf("-i"));
    const request: ClipCutRequest = {
      sourceKey: "clients/c1/uploads/u.mp3",
      startMs: 0,
      endMs: 3_000,
      words: [{ text: "hello", startMs: 0, endMs: 500 }],
      language: "en",
      fonts: defaultVisualStyle().typography,
      palette: defaultVisualStyle().palette,
      outKey: "clients/c1/clips/k-1.mp4",
    };
    const narrow = planClipCut(request, "in.mp3").args;
    const widened = planClipCut(request, "in.mp3", { anyMedia: true }).args;
    expect(narrow[narrow.indexOf("-format_whitelist") + 1]).toBe("mp3");
    expect(widened[widened.indexOf("-format_whitelist") + 1]).toBe(wide[3]);
    expect(widened.indexOf("-protocol_whitelist")).toBeLessThan(widened.indexOf("-i"));
  });

  /** A spawn that records each run's arguments and ends them with the next scripted result. */
  function scripted(results: { code: number; stderr?: string }[]) {
    const runs: string[][] = [];
    const spawn: AudioSpawnFunction = (_command, args) => {
      runs.push([...args]);
      const result = results[runs.length - 1] ?? { code: 0 };
      const child = new EventEmitter();
      const stderr = new PassThrough();
      queueMicrotask(() => {
        if (result.stderr) stderr.write(result.stderr);
        child.emit("close", result.code, null);
      });
      return Object.assign(child, { stderr });
    };
    return { spawn, runs };
  }

  const whitelistOf = (args: string[]) => args[args.indexOf("-format_whitelist") + 1];

  it("tries the audio extraction again, once, with every media container when ffmpeg refuses the declared one", async () => {
    await writeFile(path.join(dir, "note.mp3"), MP4_HEAD);
    const { spawn, runs } = scripted([{ code: 1, stderr: WHITELIST_REFUSAL }, { code: 0 }]);
    await extractAudio("ffmpeg", path.join(dir, "note.mp3"), path.join(dir, "out.mp3"), {
      mimeType: "audio/mpeg",
      spawn,
    });
    expect(runs).toHaveLength(2);
    expect(whitelistOf(runs[0]!)).toBe("mp3");
    expect(whitelistOf(runs[1]!)).toBe(safeInputArgs("audio/mpeg", { anyMedia: true })[3]);
  });

  it("does not try a third time, and does not retry other failures or a type that already had every container", async () => {
    await writeFile(path.join(dir, "note.mp3"), MP4_HEAD);
    const output = path.join(dir, "out.mp3");
    const input = path.join(dir, "note.mp3");

    const twice = scripted([
      { code: 1, stderr: WHITELIST_REFUSAL },
      { code: 1, stderr: WHITELIST_REFUSAL },
    ]);
    const refused = await extractAudio("ffmpeg", input, output, {
      mimeType: "audio/mpeg",
      spawn: twice.spawn,
    }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(TranscriptionError);
    expect(refused).toMatchObject({ retryable: false });
    expect(twice.runs).toHaveLength(2);

    const broken = scripted([{ code: 1, stderr: "Invalid data found when processing input" }]);
    await expect(
      extractAudio("ffmpeg", input, output, { mimeType: "audio/mpeg", spawn: broken.spawn }),
    ).rejects.toBeInstanceOf(TranscriptionError);
    expect(broken.runs).toHaveLength(1);

    const odd = scripted([{ code: 1, stderr: WHITELIST_REFUSAL }]);
    await expect(
      extractAudio("ffmpeg", input, output, { mimeType: "something/odd", spawn: odd.spawn }),
    ).rejects.toBeInstanceOf(TranscriptionError);
    expect(odd.runs).toHaveLength(1);
  });
});

/* ─── fetching a stored object to a local file ───────────────────────────────────────────────── */

describe("withLocalCopy", () => {
  const remote = (): Storage => ({
    driver: "r2",
    put: () => Promise.reject(new Error("unused")),
    putFile: () => Promise.reject(new Error("unused")),
    get: () => Promise.reject(new Error("unused")),
    delete: () => Promise.reject(new Error("unused")),
    exists: () => Promise.resolve(true),
    publicUrl: (key) => `https://assets.example/${key}`,
  });

  it("uses a local file in place", async () => {
    const storage = new LocalStorage({ dir: path.join(dir, "files"), publicBaseUrl: "http://x/f" });
    await storage.put("clients/c1/uploads/u.mp4", MP4_HEAD, "video/mp4");
    const seen = await withLocalCopy(
      storage,
      () => Promise.reject(new Error("no fetch")),
      "clients/c1/uploads/u.mp4",
      (file) => Promise.resolve(file),
    );
    expect(seen).toBe(storage.localPath("clients/c1/uploads/u.mp4"));
  });

  it("downloads anything else into the given directory, and removes it afterwards", async () => {
    const urls: string[] = [];
    const fetchImpl = ((url: string) => {
      urls.push(url);
      return Promise.resolve(new Response(MP4_HEAD));
    }) as unknown as typeof globalThis.fetch;
    const copies = path.join(dir, "copies");
    let during: string[] = [];
    const seen = await withLocalCopy(
      remote(),
      fetchImpl,
      "clients/c1/uploads/u.mp4",
      async (file) => {
        during = await readdir(copies);
        expect(await readFile(file)).toEqual(MP4_HEAD);
        return file;
      },
      { dir: copies },
    );
    expect(urls).toEqual(["https://assets.example/clients/c1/uploads/u.mp4"]);
    expect(path.dirname(seen)).toBe(copies);
    expect(seen.endsWith("u.mp4")).toBe(true);
    expect(during).toHaveLength(1);
    expect(await readdir(copies)).toEqual([]);
  });

  it("says when the object is missing (final) or the storage is failing (worth a retry)", async () => {
    const answer = (status: number) =>
      (() => Promise.resolve(new Response("no", { status }))) as unknown as typeof globalThis.fetch;
    const key = "clients/c1/uploads/u.mp4";
    const missing = await withLocalCopy(remote(), answer(404), key, () => Promise.resolve(1)).catch(
      (error: unknown) => error,
    );
    expect(missing).toBeInstanceOf(StorageCopyError);
    expect(missing).toMatchObject({ status: 404, retryable: false });
    const busy = await withLocalCopy(remote(), answer(503), key, () => Promise.resolve(1)).catch(
      (error: unknown) => error,
    );
    expect(busy).toMatchObject({ status: 503, retryable: true });
  });

  /** A download whose body sends a few bytes and then never ends or fails. */
  const stalled = (() =>
    Promise.resolve(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3]));
          },
        }),
      ),
    )) as unknown as typeof globalThis.fetch;

  it("gives up on a download that never ends, saying how long it waited, and leaves no copy behind", async () => {
    const copies = path.join(dir, "copies");
    const started = Date.now();
    const error = await withLocalCopy(
      remote(),
      stalled,
      "clients/c1/uploads/u.mp4",
      () => Promise.resolve(1),
      { dir: copies, timeoutMs: 150 },
    ).catch((failure: unknown) => failure);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(error).toBeInstanceOf(StorageCopyError);
    expect(error).toMatchObject({ status: 504, retryable: true });
    expect((error as Error).message).toMatch(/took longer than 150 ms/);
    expect(await readdir(copies)).toEqual([]);
  });

  it("refuses a file bigger than the cap, whether the storage says so up front or only as it streams", async () => {
    const key = "clients/c1/uploads/u.mp4";
    const copies = path.join(dir, "copies");
    const big = Buffer.alloc(100);
    let used = 0;
    const use = () => {
      used += 1;
      return Promise.resolve(1);
    };
    const declared = (() =>
      Promise.resolve(
        new Response(big, { headers: { "content-length": "100" } }),
      )) as unknown as typeof globalThis.fetch;
    const streamed = (() =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(big.subarray(0, 60));
              controller.enqueue(big.subarray(60));
              controller.close();
            },
          }),
        ),
      )) as unknown as typeof globalThis.fetch;
    for (const fetchImpl of [declared, streamed]) {
      const error = await withLocalCopy(remote(), fetchImpl, key, use, {
        dir: copies,
        maxBytes: 50,
      }).catch((failure: unknown) => failure);
      expect(error).toBeInstanceOf(StorageCopyError);
      expect(error).toMatchObject({ status: 413, retryable: false });
      expect((error as Error).message).toMatch(/larger than the 50 bytes limit/);
      // Refused up front, nothing is written; refused mid-stream, the part written is removed.
      expect(await readdir(copies).catch(() => [])).toEqual([]);
    }
    expect(used).toBe(0);

    // A file at the cap is fine.
    const exact = (() => Promise.resolve(new Response(big))) as unknown as typeof globalThis.fetch;
    expect(await withLocalCopy(remote(), exact, key, use, { dir: copies, maxBytes: 100 })).toBe(1);
  });
});

/* ─── a real ffmpeg, when there is one ───────────────────────────────────────────────────────── */

const FFMPEG_PATH = process.env.FFMPEG_PATH?.trim() || null;
const run = promisify(execFile);

describe("uploaded bytes that are not what they say, with a real ffmpeg", () => {
  let server: Server;
  let hits: string[];
  let baseUrl: string;

  beforeEach(async () => {
    hits = [];
    server = createServer((request, response) => {
      hits.push(`${request.method} ${request.url}`);
      response.statusCode = 404;
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const cutRequest = (sourceKey: string): ClipCutRequest => {
    const style = defaultVisualStyle();
    return {
      sourceKey,
      startMs: 0,
      endMs: 3_000,
      words: [{ text: "hello", startMs: 0, endMs: 500 }],
      language: "en",
      fonts: style.typography,
      palette: style.palette,
      outKey: "clients/c1/clips/k-1.mp4",
    };
  };

  it.skipIf(!FFMPEG_PATH)(
    "refuses an HLS playlist declared as video/mp4, in the transcript and the clip, without any request to the network",
    async () => {
      const playlist = HLS.replace("http://127.0.0.1:9", baseUrl);
      const input = path.join(dir, "evil.mp4");
      await writeFile(input, playlist);

      const audio = await extractAudio(FFMPEG_PATH!, input, path.join(dir, "out.mp3"), {
        mimeType: "video/mp4",
      }).catch((error: unknown) => error);
      expect(audio).toBeInstanceOf(TranscriptionError);
      expect(audio).toMatchObject({ retryable: false });
      expect((audio as Error).message).toMatch(/playlist or a script/);

      const storage = new LocalStorage({
        dir: path.join(dir, "files"),
        publicBaseUrl: "http://x/f",
      });
      await storage.put("clients/c1/uploads/evil.mp4", Buffer.from(playlist), "video/mp4");
      const clip = await new FfmpegClipCutter({
        ffmpegPath: FFMPEG_PATH!,
        storage,
        spawn: nodeSpawn,
        tmpDir: dir,
      })
        .cut(cutRequest("clients/c1/uploads/evil.mp4"))
        .catch((error: unknown) => error);
      expect(clip).toBeInstanceOf(VideoAssemblyError);
      expect((clip as Error).message).toMatch(/playlist or a script/);

      expect(hits).toEqual([]);
    },
    60_000,
  );

  it.skipIf(!FFMPEG_PATH)(
    "stops a concat script that the sniffing would not recognise: the demuxer pin refuses it, and without the pin ffmpeg follows it",
    async () => {
      const ffmpeg = FFMPEG_PATH!;
      await run(ffmpeg, [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "libmp3lame",
        path.join(dir, "other.mp3"),
      ]);
      // Another file beside it, named by a script that is declared as video.
      const script = path.join(dir, "evil.mp4");
      await writeFile(script, "ffconcat version 1.0\nfile other.mp3\n");

      const options = { mimeType: "video/mp4" };
      const refused = await run(
        ffmpeg,
        audioExtractArgs(script, path.join(dir, "pinned.mp3"), options),
        { cwd: dir },
      ).catch((error: { stderr: string }) => error);
      expect(refused.stderr).toMatch(/not on whitelist/i);

      // The same call without the two input restrictions reads the other file: the defect.
      const strip = (args: string[], flag: string) => {
        const at = args.indexOf(flag);
        return at === -1 ? args : [...args.slice(0, at), ...args.slice(at + 2)];
      };
      const open = strip(
        strip(audioExtractArgs(script, path.join(dir, "open.mp3"), options), "-protocol_whitelist"),
        "-format_whitelist",
      );
      await run(ffmpeg, open, { cwd: dir });
      expect((await readFile(path.join(dir, "open.mp3"))).length).toBeGreaterThan(100);
      expect(hits).toEqual([]);
    },
    60_000,
  );

  it.skipIf(!FFMPEG_PATH)(
    "still reads real files of every kind an upload may be declared as",
    async () => {
      const ffmpeg = FFMPEG_PATH!;
      const made = async (name: string, type: string, extra: string[]) => {
        const file = path.join(dir, name);
        await run(ffmpeg, [
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-f",
          "lavfi",
          "-i",
          "sine=frequency=440:duration=1",
          ...extra,
          file,
        ]);
        const out = path.join(dir, `${name}.out.mp3`);
        await extractAudio(ffmpeg, file, out, { mimeType: type });
        expect((await readFile(out)).length, name).toBeGreaterThan(100);
      };
      await made("a.mp3", "audio/mpeg", ["-c:a", "libmp3lame"]);
      await made("a.m4a", "audio/mp4", ["-c:a", "aac"]);
      await made("a.weba", "audio/webm;codecs=opus", ["-f", "webm", "-c:a", "libopus"]);
      await made("a.wav", "audio/wav", ["-c:a", "pcm_s16le"]);
      await made("a.ogg", "audio/ogg", ["-c:a", "libvorbis"]);
      await made("a.flac", "audio/flac", ["-c:a", "flac"]);
      await made("a.mov", "video/quicktime", ["-c:a", "aac", "-f", "mov"]);
    },
    60_000,
  );

  it.skipIf(!FFMPEG_PATH)(
    "reads a real m4a that was declared audio/mpeg, and still refuses a playlist declared the same way",
    async () => {
      const ffmpeg = FFMPEG_PATH!;
      const file = path.join(dir, "voice-note.mp3");
      await run(ffmpeg, [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "aac",
        "-f",
        "ipod",
        file,
      ]);
      const out = path.join(dir, "voice-note.out.mp3");
      await extractAudio(ffmpeg, file, out, { mimeType: "audio/mpeg" });
      expect((await readFile(out)).length).toBeGreaterThan(100);

      // The wider list is still a closed list: a concat script declared as audio is refused.
      const script = path.join(dir, "evil.mp3");
      await writeFile(script, "ffconcat version 1.0\nfile voice-note.mp3\n");
      const refused = await extractAudio(ffmpeg, script, path.join(dir, "evil.out.mp3"), {
        mimeType: "audio/mpeg",
      }).catch((error: unknown) => error);
      expect(refused).toBeInstanceOf(TranscriptionError);
      expect(hits).toEqual([]);
    },
    60_000,
  );
});
