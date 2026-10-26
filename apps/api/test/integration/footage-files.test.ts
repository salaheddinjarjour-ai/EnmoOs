import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline, Transform } from "node:stream";
import { promisify } from "node:util";
import type { Client, ClipCandidate, Upload } from "@enmo/db";
import {
  uploadStorageKey,
  videoPosterKey,
  type ObjectStream,
  type Storage,
  type StorageSpace,
} from "@enmo/providers";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { createTeam, sender, type Team } from "../helpers/route-fixtures";

/*
 * GET /v1/uploads/:id/file and /v1/clips/:id/file|poster: footage is private, so these routes are
 * the only way to read it. A signed-in team member, the same client rules as the other detail
 * routes, byte ranges for a video element, and a body that is piped, never held in memory.
 */

let t: TestApp;
let team: Team;
let sandbox: string;
let client: Client;
const send = sender(() => t.app);
const get = (url: string, headers: Record<string, string> = {}, cookie = team.cookies.editor) =>
  t.app.inject({ method: "GET", url, headers: { ...browserHeaders(cookie), ...headers } });

/** 1000 bytes that tell their own positions apart. */
const BODY = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));

beforeAll(async () => {
  t = await buildTestApp();
  sandbox = await mkdtemp(path.join(tmpdir(), "enmo-footage-files-"));
});

afterAll(async () => {
  await t.close();
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  team = await createTeam();
  client = await createClient();
});

async function putPrivate(key: string, body: Uint8Array, type = "video/mp4") {
  const file = path.join(sandbox, `${randomBytes(6).toString("hex")}.bin`);
  await writeFile(file, body);
  await t.deps.storage.putPrivateFile(key, file, type);
  await rm(file, { force: true });
}

interface UploadOptions {
  forClient?: Client;
  body?: Uint8Array;
  status?: Upload["status"];
  fileName?: string;
  /** Where the object is: the private space (default), the public one (an older upload), or nowhere. */
  space?: StorageSpace | "none";
  mimeType?: string;
}

async function seedUpload(options: UploadOptions = {}): Promise<Upload> {
  const owner = options.forClient ?? client;
  const mimeType = options.mimeType ?? "video/mp4";
  const row = await testDb().upload.create({
    data: {
      clientId: owner.id,
      kind: "FOOTAGE",
      status: options.status ?? "READY",
      fileName: options.fileName ?? "interview.mp4",
      mimeType,
      bytes: (options.body ?? BODY).length,
    },
  });
  if (options.status === "UPLOADING") return row;
  const key = uploadStorageKey({ clientId: owner.id, uploadId: row.id, mimeType });
  const space = options.space ?? "private";
  if (space === "private") await putPrivate(key, options.body ?? BODY, mimeType);
  if (space === "public") await t.deps.storage.put(key, options.body ?? BODY, mimeType);
  return testDb().upload.update({ where: { id: row.id }, data: { storageKey: key } });
}

async function seedClip(
  upload: Upload,
  options: { status?: ClipCandidate["status"]; title?: string; rank?: number } = {},
): Promise<ClipCandidate> {
  const row = await testDb().clipCandidate.create({
    data: {
      uploadId: upload.id,
      clientId: upload.clientId,
      rank: options.rank ?? 1,
      startMs: 0,
      endMs: 20_000,
      title: options.title ?? "The menu story",
      hook: "We rebuilt the menu from scratch",
      reason: "A clear story",
      score: 8,
      status: options.status ?? "READY",
    },
  });
  if ((options.status ?? "READY") !== "READY") return row;
  const key = `clients/${upload.clientId}/clips/${row.id}-0123456789abcdef0123456789abcdef.mp4`;
  await putPrivate(key, BODY, "video/mp4");
  await putPrivate(videoPosterKey(key), Buffer.from("jpeg-poster-bytes"), "image/jpeg");
  return testDb().clipCandidate.update({ where: { id: row.id }, data: { storageKey: key } });
}

/* ── what comes back ── */

describe("GET /uploads/:id/file", () => {
  it("serves the whole file with the stored type and no cache", async () => {
    const upload = await seedUpload();
    const response = await get(`/v1/uploads/${upload.id}/file`);

    expect(response.statusCode, response.body).toBe(200);
    expect(response.rawPayload.equals(BODY)).toBe(true);
    expect(response.headers).toMatchObject({
      "content-type": "video/mp4",
      "content-length": "1000",
      "accept-ranges": "bytes",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
    expect(response.headers["content-disposition"]).toBeUndefined();
    expect(response.headers["content-range"]).toBeUndefined();
  });

  it("answers HEAD with the headers and no body", async () => {
    const upload = await seedUpload();
    const response = await t.app.inject({
      method: "HEAD",
      url: `/v1/uploads/${upload.id}/file`,
      headers: browserHeaders(team.cookies.editor),
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe("");
    expect(response.headers).toMatchObject({
      "content-type": "video/mp4",
      "content-length": "1000",
      "cache-control": "private, no-store",
    });
  });

  it.each([
    ["bytes=0-99", 0, 99],
    ["bytes=100-", 100, 999],
    ["bytes=-50", 950, 999],
    ["bytes=990-5000", 990, 999],
    ["bytes=500-500", 500, 500],
  ])("answers 206 for %s with the matching Content-Range and length", async (range, from, to) => {
    const upload = await seedUpload();
    const response = await get(`/v1/uploads/${upload.id}/file`, { range });

    expect(response.statusCode, response.body).toBe(206);
    expect(response.rawPayload.equals(BODY.subarray(from, to + 1))).toBe(true);
    expect(response.headers).toMatchObject({
      "content-range": `bytes ${from}-${to}/1000`,
      "content-length": String(to - from + 1),
      "accept-ranges": "bytes",
      "content-type": "video/mp4",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
  });

  it.each([
    "bytes=1000-",
    "bytes=2000-3000",
    "bytes=-0",
    "bytes=abc",
    "bytes=5-2",
    "bytes=0-1,5-6",
    "bytes=-",
    "bytes=",
  ])("answers 416 for %s and says how long the file is", async (range) => {
    const upload = await seedUpload();
    const response = await get(`/v1/uploads/${upload.id}/file`, { range });

    expect(response.statusCode).toBe(416);
    expect(response.headers["content-range"]).toBe("bytes */1000");
    expect(response.rawPayload.length).toBe(0);
  });

  it("ignores a range in a unit it does not know, as HTTP allows", async () => {
    const upload = await seedUpload();
    const response = await get(`/v1/uploads/${upload.id}/file`, { range: "items=0-5" });
    expect(response.statusCode).toBe(200);
    expect(response.rawPayload.length).toBe(1000);
  });

  it("offers a download with a safe name only when asked", async () => {
    const upload = await seedUpload({ fileName: 'C:\\clips\\../Intérview "final";\r\n.mp4' });
    const plain = await get(`/v1/uploads/${upload.id}/file?download=0`);
    expect(plain.headers["content-disposition"]).toBeUndefined();

    const response = await get(`/v1/uploads/${upload.id}/file?download=1`);
    expect(response.statusCode).toBe(200);
    const disposition = String(response.headers["content-disposition"]);
    expect(disposition).toMatch(
      /^attachment; filename="[\x20-\x7e]+"; filename\*=UTF-8''[\w%.-]+$/,
    );
    expect(disposition).not.toMatch(/[\r\n\\/]|"[^"]*"[^;]*"/);
    expect(disposition).toContain("filename*=UTF-8''Int%C3%A9rview%20final.mp4");
    expect(disposition).toContain('filename="Int_rview final.mp4"');

    const nameless = await seedUpload({ fileName: '..."/' });
    expect((await get(`/v1/uploads/${nameless.id}/file?download=1`)).headers).toMatchObject({
      "content-disposition": `attachment; filename="recording"; filename*=UTF-8''recording`,
    });
  });

  it("serves an older upload that is still in the public space", async () => {
    const upload = await seedUpload({ space: "public" });
    const whole = await get(`/v1/uploads/${upload.id}/file`);
    expect(whole.statusCode).toBe(200);
    expect(whole.rawPayload.equals(BODY)).toBe(true);
    expect(whole.headers["cache-control"]).toBe("private, no-store");
    const part = await get(`/v1/uploads/${upload.id}/file`, { range: "bytes=10-19" });
    expect(part.statusCode).toBe(206);
    expect(part.rawPayload.equals(BODY.subarray(10, 20))).toBe(true);
  });

  it("serves an empty file, and refuses every range of it", async () => {
    const upload = await seedUpload({ body: Buffer.alloc(0) });
    const whole = await get(`/v1/uploads/${upload.id}/file`);
    expect(whole.statusCode).toBe(200);
    expect(whole.headers["content-length"]).toBe("0");
    const ranged = await get(`/v1/uploads/${upload.id}/file`, { range: "bytes=0-" });
    expect(ranged.statusCode).toBe(416);
    expect(ranged.headers["content-range"]).toBe("bytes */0");
  });
});

/* ── who may read it ── */

describe("who may read a stored file", () => {
  it("needs a session", async () => {
    const upload = await seedUpload();
    const clip = await seedClip(upload);
    for (const url of [
      `/v1/uploads/${upload.id}/file`,
      `/v1/clips/${clip.id}/file`,
      `/v1/clips/${clip.id}/poster`,
    ]) {
      const response = await t.app.inject({ method: "GET", url, headers: browserHeaders() });
      expect(response.statusCode, url).toBe(401);
      expect(response.rawPayload.includes(BODY.subarray(0, 32))).toBe(false);
      expect(response.headers["content-type"]).toMatch(/json/);
    }
  });

  it("gives another client's upload, an archived client's, a missing id and an unfinished upload the same 404", async () => {
    const other = await createClient();
    const foreign = await seedUpload({ forClient: other });
    const archivedClient = await createClient({ archivedAt: new Date() });
    const archived = await seedUpload({ forClient: archivedClient });
    const unfinished = await seedUpload({ status: "UPLOADING" });
    const lost = await seedUpload({ space: "none" });

    const missing = await get(`/v1/uploads/nope/file?clientId=${client.id}`);
    expect(missing.statusCode).toBe(404);
    for (const [id, clientId] of [
      [foreign.id, client.id],
      [archived.id, archivedClient.id],
      [unfinished.id, client.id],
      [lost.id, client.id],
    ] as const) {
      const response = await get(`/v1/uploads/${id}/file?clientId=${clientId}`);
      expect(response.statusCode, id).toBe(404);
      expect(response.json()).toEqual(missing.json());
    }
    // The same upload is found under its own client, and (without a client filter) by id.
    expect((await get(`/v1/uploads/${foreign.id}/file?clientId=${other.id}`)).statusCode).toBe(200);
    expect((await get(`/v1/uploads/${foreign.id}/file`)).statusCode).toBe(200);
    // An archived client's footage is not found even without a filter.
    expect((await get(`/v1/uploads/${archived.id}/file`)).statusCode).toBe(404);
  });

  it("is open to every role that may read uploads", async () => {
    const upload = await seedUpload();
    for (const role of ["admin", "manager", "editor"] as const) {
      const response = await send("GET", `/v1/uploads/${upload.id}/file`, team.cookies[role]);
      expect(response.statusCode, role).toBe(200);
    }
  });
});

describe("GET /clips/:id/file and /poster", () => {
  it("serves the rendered clip and its poster, with ranges and a download name from the title", async () => {
    const upload = await seedUpload();
    const clip = await seedClip(upload, { title: "The menu / story" });

    const file = await get(`/v1/clips/${clip.id}/file`);
    expect(file.statusCode).toBe(200);
    expect(file.rawPayload.equals(BODY)).toBe(true);
    expect(file.headers).toMatchObject({
      "content-type": "video/mp4",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "accept-ranges": "bytes",
    });

    const part = await get(`/v1/clips/${clip.id}/file`, { range: "bytes=0-99" });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe("bytes 0-99/1000");
    expect((await get(`/v1/clips/${clip.id}/file`, { range: "bytes=1000-" })).statusCode).toBe(416);

    const download = await get(`/v1/clips/${clip.id}/file?download=1`);
    expect(download.headers["content-disposition"]).toContain('filename="story.mp4"');

    const poster = await get(`/v1/clips/${clip.id}/poster`);
    expect(poster.statusCode).toBe(200);
    expect(poster.body).toBe("jpeg-poster-bytes");
    expect(poster.headers["content-type"]).toBe("image/jpeg");
    expect(poster.headers["cache-control"]).toBe("private, no-store");
  });

  it("gives a clip of another client, of an archived client, a missing one and an unrendered one the same 404", async () => {
    const upload = await seedUpload();
    const clip = await seedClip(upload);
    const other = await createClient();
    const foreignClip = await seedClip(await seedUpload({ forClient: other }));
    const archivedClient = await createClient({ archivedAt: new Date() });
    const archivedClip = await seedClip(await seedUpload({ forClient: archivedClient }));
    const waiting = await seedClip(upload, { status: "RENDERING", rank: 2 });
    const dropped = await seedClip(upload, { status: "DISMISSED", rank: 3 });

    const missing = await get(`/v1/clips/nope/file?clientId=${client.id}`);
    expect(missing.statusCode).toBe(404);
    for (const part of ["file", "poster"]) {
      for (const [id, clientId] of [
        [foreignClip.id, client.id],
        [archivedClip.id, archivedClient.id],
      ] as const) {
        const response = await get(`/v1/clips/${id}/${part}?clientId=${clientId}`);
        expect(response.statusCode, `${part} ${id}`).toBe(404);
        expect(response.json()).toEqual(missing.json());
      }
      // Of this client, but with no rendered file (yet, or any more).
      for (const unrendered of [waiting, dropped]) {
        const response = await get(`/v1/clips/${unrendered.id}/${part}?clientId=${client.id}`);
        expect(response.statusCode, `${part} ${unrendered.status}`).toBe(404);
      }
      expect((await get(`/v1/clips/${clip.id}/${part}?clientId=${client.id}`)).statusCode).toBe(
        200,
      );
    }
  });
});

/* ── private means private ── */

describe("a private file has no public way in", () => {
  it("is not reachable through /files, with or without the private directory in the path", async () => {
    const upload = await seedUpload();
    const key = upload.storageKey!;
    for (const url of [`/files/${key}`, `/files/.private/${key}`, `/files/%2eprivate/${key}`]) {
      const response = await t.app.inject({ method: "GET", url });
      expect(response.statusCode, url).toBe(404);
      expect(response.rawPayload.includes(BODY.subarray(0, 32))).toBe(false);
    }
  });

  it("carries no storage link or key in the JSON of the file routes' errors", async () => {
    const upload = await seedUpload({ space: "none" });
    const response = await get(`/v1/uploads/${upload.id}/file`);
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain(upload.storageKey!);
    expect(response.body).not.toMatch(/files\.|\/files\/|clients\//);
  });
});

/* ── no storage link leaves the API ── */

describe("the JSON of the upload and clip routes", () => {
  it("carries the API paths of the files and never a storage link or key", async () => {
    const upload = await seedUpload();
    // An older row in the public space, with the public URL it was stored under.
    const older = await seedUpload({ space: "public" });
    const olderUrl = t.deps.storage.publicUrl(older.storageKey!);
    await testDb().upload.update({ where: { id: older.id }, data: { url: olderUrl } });
    const clip = await seedClip(upload);
    const posterKey = videoPosterKey(clip.storageKey!);
    await testDb().clipCandidate.update({
      where: { id: clip.id },
      data: {
        url: t.deps.storage.publicUrl(clip.storageKey!),
        posterUrl: t.deps.storage.publicUrl(posterKey),
      },
    });
    const unfinished = await seedUpload({ status: "UPLOADING" });
    const waiting = await seedClip(upload, { status: "RENDERING", rank: 2 });

    const bodies = [
      (await get(`/v1/uploads?clientId=${client.id}&includeArchived=true`)).body,
      (await get(`/v1/uploads/${upload.id}`)).body,
      (await get(`/v1/uploads/${older.id}`)).body,
      (await get(`/v1/uploads/${unfinished.id}`)).body,
      (await send("PATCH", `/v1/uploads/${upload.id}`, team.cookies.editor, { note: "keep this" }))
        .body,
      (await send("POST", `/v1/uploads/${older.id}/archive`, team.cookies.editor)).body,
      (await get(`/v1/clips?uploadId=${upload.id}`)).body,
    ];
    for (const body of bodies) {
      expect(() => JSON.parse(body) as unknown).not.toThrow();
      for (const secret of [
        upload.storageKey!,
        older.storageKey!,
        clip.storageKey!,
        posterKey,
        olderUrl,
        t.deps.config.PUBLIC_ASSET_BASE_URL,
        "/files/",
        ".private",
        `clients/${client.id}/uploads`,
        `clients/${client.id}/clips`,
        "assets.enmo.marketing",
      ]) {
        expect(body, secret).not.toContain(secret);
      }
    }

    const detail = JSON.parse(bodies[1]!) as { url: string | null; posterUrl: string | null };
    expect(detail).toMatchObject({ url: `/v1/uploads/${upload.id}/file`, posterUrl: null });
    expect(JSON.parse(bodies[2]!)).toMatchObject({ url: `/v1/uploads/${older.id}/file` });
    // Nothing to read before the upload is stored.
    expect(JSON.parse(bodies[3]!)).toMatchObject({ url: null, posterUrl: null });
    const clips = (
      JSON.parse(bodies[6]!) as {
        items: { id: string; url: string | null; posterUrl: string | null }[];
      }
    ).items;
    expect(clips.find((item) => item.id === clip.id)).toMatchObject({
      url: `/v1/clips/${clip.id}/file`,
      posterUrl: `/v1/clips/${clip.id}/poster`,
    });
    // A clip that is still being cut has no file to point at.
    expect(clips.find((item) => item.id === waiting.id)).toMatchObject({
      url: null,
      posterUrl: null,
    });
    // And each path really serves the file, for a signed-in person.
    expect((await get(detail.url!)).statusCode).toBe(200);
    expect((await get(`/v1/clips/${clip.id}/poster`)).statusCode).toBe(200);
  });
});

/* ── streaming ── */

/** Wraps what Storage opens, to see how the bytes travel: in how many pieces, and whether closed. */
function watchOpenObject() {
  const seen = { chunks: [] as number[], sources: [] as ObjectStream["body"][] };
  const storage: Storage = t.deps.storage;
  const original = storage.openObject.bind(storage);
  const spy = vi.spyOn(storage, "openObject").mockImplementation(async (space, key, range) => {
    const object = await original(space, key, range);
    if (!object) return object;
    seen.sources.push(object.body);
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        seen.chunks.push(chunk.length);
        done(null, chunk);
      },
    });
    // pipeline() passes backpressure along and destroys the source when the counter is destroyed.
    pipeline(object.body, counter, () => undefined);
    return { ...object, body: counter };
  });
  const getSpy = vi.spyOn(storage, "get");
  return { seen, spy, getSpy };
}

function listen(): Promise<string> {
  return t.app.listen({ host: "127.0.0.1", port: 0 }).then(() => {
    const { port } = t.app.server.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  });
}

let origin: Promise<string> | undefined;

describe("how the bytes travel", () => {
  const FIVE_MB = randomBytes(5 * 1024 * 1024);

  it("streams a 5 MB file in pieces and never reads it into memory whole", async () => {
    const upload = await seedUpload({ body: FIVE_MB });
    const { seen, spy, getSpy } = watchOpenObject();
    try {
      const response = await get(`/v1/uploads/${upload.id}/file`);
      expect(response.statusCode).toBe(200);
      expect(createHash("sha256").update(response.rawPayload).digest("hex")).toBe(
        createHash("sha256").update(FIVE_MB).digest("hex"),
      );
      // Many pieces, none of them the file: it came through a stream, 64 KB or so at a time.
      expect(seen.chunks.length).toBeGreaterThan(20);
      expect(Math.max(...seen.chunks)).toBeLessThanOrEqual(64 * 1024);
      expect(seen.chunks.reduce((sum, size) => sum + size, 0)).toBe(FIVE_MB.length);
      expect(getSpy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      getSpy.mockRestore();
    }
  });

  it("reads only the bytes of a range from the storage", async () => {
    const upload = await seedUpload({ body: FIVE_MB });
    const { seen, spy } = watchOpenObject();
    try {
      const response = await get(`/v1/uploads/${upload.id}/file`, {
        range: "bytes=1048576-1048675",
      });
      expect(response.statusCode).toBe(206);
      expect(response.rawPayload.equals(FIVE_MB.subarray(1_048_576, 1_048_676))).toBe(true);
      expect(seen.chunks.reduce((sum, size) => sum + size, 0)).toBe(100);
    } finally {
      spy.mockRestore();
    }
  });

  it("closes the stored file when the browser goes away mid-download", async () => {
    const big = Buffer.alloc(32 * 1024 * 1024, 1);
    const upload = await seedUpload({ body: big });
    const { seen, spy } = watchOpenObject();
    try {
      const base = await (origin ??= listen());
      await new Promise<void>((resolve, reject) => {
        const request = http.get(
          `${base}/v1/uploads/${upload.id}/file`,
          { headers: browserHeaders(team.cookies.editor) },
          (response) => {
            expect(response.statusCode).toBe(200);
            response.once("data", () => {
              // One piece arrived: the person closes the tab.
              request.destroy();
              response.destroy();
              resolve();
            });
          },
        );
        request.on("error", () => undefined);
        setTimeout(() => reject(new Error("no data arrived")), 10_000).unref();
      });
      const deadline = Date.now() + 5_000;
      while (!seen.sources[0]?.destroyed && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      expect(seen.sources[0]?.destroyed).toBe(true);
      // And it stopped reading long before the end of the file.
      expect(seen.chunks.reduce((sum, size) => sum + size, 0)).toBeLessThan(big.length);
    } finally {
      spy.mockRestore();
    }
  });
});

/* ── a real player seeking ── */

const FFMPEG_PATH = process.env.FFMPEG_PATH?.trim() || null;

describe("seeking in a real video", () => {
  it.skipIf(!FFMPEG_PATH)(
    FFMPEG_PATH
      ? `lets a player jump into the middle of the file over ranged requests (${FFMPEG_PATH})`
      : "lets a player seek (skipped: FFMPEG_PATH is not set, so no player to run)",
    async () => {
      const ffmpeg = FFMPEG_PATH!;
      const run = promisify(execFile);
      // Eight seconds of picture and tone; the MP4's index sits at the end, so a player has to
      // ask for bytes from the middle and the end of the file, as a browser's video element does.
      const source = path.join(sandbox, "seek-source.mp4");
      await run(ffmpeg, [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=320x240:rate=25:duration=8",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=8",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-shortest",
        source,
      ]);
      const upload = await seedUpload({ body: await readFile(source) });
      const base = await (origin ??= listen());
      const asked: Array<{ start: number; end: number } | undefined> = [];
      const storage: Storage = t.deps.storage;
      const original = storage.openObject.bind(storage);
      const spy = vi.spyOn(storage, "openObject").mockImplementation((space, key, range) => {
        asked.push(range);
        return original(space, key, range);
      });
      try {
        // Start at 5 s and decode one second, the way a clip preview starts at its range.
        const done = await run(ffmpeg, [
          "-hide_banner",
          "-v",
          "warning",
          "-stats",
          "-headers",
          `Cookie: ${team.cookies.editor}\r\n`,
          "-ss",
          "5",
          "-t",
          "1",
          "-i",
          `${base}/v1/uploads/${upload.id}/file`,
          "-f",
          "null",
          "-",
        ]);
        const counts = [...done.stderr.matchAll(/frame=\s*(\d+)/g)].map((m) => Number(m[1]));
        expect(Math.max(0, ...counts), done.stderr).toBeGreaterThanOrEqual(20);
        expect(done.stderr).not.toMatch(/error|403|404|416/i);
        // It asked for the middle of the file, not for all of it from the start.
        expect(asked.some((range) => range !== undefined && range.start > 0)).toBe(true);
      } finally {
        spy.mockRestore();
      }
    },
    60_000,
  );
});
