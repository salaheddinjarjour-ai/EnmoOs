import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import v8 from "node:v8";
import vm from "node:vm";
import {
  LocalStorage,
  MockTranscription,
  TranscriptionError,
  type Storage,
  type TranscriptionProvider,
} from "@enmo/providers";
import type { TranscriptDto, UploadDto, UploadListResponse } from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadTranscribeProcessor } from "../../src/jobs/processors/upload-transcribe";
import type { QueuedJob } from "../../src/jobs/types";
import {
  cancelTusUpload,
  failAbandonedUploads,
  UPLOAD_CREATE_RATE_LIMIT,
  UPLOAD_MAX_IN_FLIGHT_BYTES_PER_USER,
  UPLOAD_MAX_IN_FLIGHT_PER_USER,
} from "../../src/services/uploads";
import { browserHeaders, buildTestApp, TEST_ORIGIN, type TestApp } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import { obliterateQueues, queuedJobs, seedCampaign } from "../helpers/route-fixtures";

/*
 * Uploads, voice notes and transcripts (Phase 2, unit B): the tus endpoint (create, resume, finish,
 * refusals, who may touch what), the REST routes, and the upload.transcribe job.
 */

const MB = 1024 * 1024;

let t: TestApp;
let cookie: string;
let userId: string;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await obliterateQueues(t.deps);
  const editor = await createUser({ role: "EDITOR" });
  userId = editor.id;
  cookie = await sessionCookieFor(editor);
});

/* ── helpers ── */

function metadataHeader(values: Record<string, string>): string {
  return Object.entries(values)
    .map(([key, value]) => `${key} ${Buffer.from(value).toString("base64")}`)
    .join(",");
}

function tusHeaders(who: string | undefined, extra: Record<string, string> = {}) {
  return { ...browserHeaders(who), "tus-resumable": "1.0.0", ...extra };
}

interface StartOptions {
  clientId: string;
  kind?: string;
  fileName?: string;
  type?: string;
  length: number;
  campaignId?: string;
  cookie?: string;
  /** The app to ask; the shared one by default. */
  app?: TestApp["app"];
}

function start(options: StartOptions) {
  return (options.app ?? t.app).inject({
    method: "POST",
    url: "/v1/uploads/tus",
    headers: tusHeaders(options.cookie ?? cookie, {
      "upload-length": String(options.length),
      "upload-metadata": metadataHeader({
        clientId: options.clientId,
        kind: options.kind ?? "VOICE_NOTE",
        filename: options.fileName ?? "note.webm",
        filetype: options.type ?? "audio/webm;codecs=opus",
        ...(options.campaignId ? { campaignId: options.campaignId } : {}),
      }),
    }),
  });
}

function send(
  id: string,
  offset: number,
  body: Buffer,
  who: string | undefined = cookie,
  app: TestApp["app"] = t.app,
) {
  return app.inject({
    method: "PATCH",
    url: `/v1/uploads/tus/${id}`,
    headers: tusHeaders(who, {
      "content-type": "application/offset+octet-stream",
      "upload-offset": String(offset),
    }),
    payload: body,
  });
}

function idOf(location: string | undefined): string {
  const id = location?.split("/").pop();
  if (!id) throw new Error(`No upload id in Location ${String(location)}`);
  return id;
}

/** Starts an upload and sends all of it in the given chunk sizes; returns its id. */
async function uploadAll(options: StartOptions, content: Buffer, chunk = content.length) {
  const created = await start({ ...options, length: content.length });
  expect(created.statusCode, created.body).toBe(201);
  const id = idOf(created.headers.location);
  for (let offset = 0; offset < content.length; offset += chunk) {
    const sent = await send(id, offset, content.subarray(offset, offset + chunk), options.cookie);
    expect(sent.statusCode, sent.body).toBe(204);
  }
  return id;
}

/** Finishing (moving the file into Storage, queueing the transcript) happens after the last PATCH. */
async function untilStored(id: string, patience = 200) {
  for (let i = 0; i < patience; i++) {
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    if (row.status !== "UPLOADING") return row;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`Upload ${id} never left UPLOADING`);
}

const get = <T>(url: string, who: string | undefined = cookie) =>
  t.app.inject({ method: "GET", url, headers: browserHeaders(who) }).then((response) => ({
    status: response.statusCode,
    body: response.json<T>(),
  }));

function job(uploadId: string, attemptsMade = 0): QueuedJob {
  return { name: "upload.transcribe", data: { uploadId }, attemptsMade, opts: { attempts: 3 } };
}

/** The smallest MP4 its length can be read from: ftyp, then moov holding a version 0 mvhd. */
function mp4Lasting(duration: number, timescale: number): Buffer {
  const box = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + body.length);
    head.write(type, 4, "latin1");
    return Buffer.concat([head, body]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(timescale, 12);
  mvhd.writeUInt32BE(duration, 16);
  return Buffer.concat([
    box("ftyp", Buffer.from("isom0000", "latin1")),
    box("moov", box("mvhd", mvhd)),
  ]);
}

/* ── tus ── */

describe("starting an upload", () => {
  it("creates the row on the first request, before a byte is sent, and answers for the browser", async () => {
    const client = await createClient();
    const response = await start({ clientId: client.id, length: 11 });

    expect(response.statusCode, response.body).toBe(201);
    const id = idOf(response.headers.location);
    expect(response.headers.location).toBe(`/v1/uploads/tus/${id}`);
    expect(response.headers["access-control-allow-origin"]).toBe(TEST_ORIGIN);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
    expect(String(response.headers["access-control-expose-headers"])).toMatch(/Upload-Offset/i);

    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      clientId: client.id,
      kind: "VOICE_NOTE",
      status: "UPLOADING",
      fileName: "note.webm",
      // The recorder's codec is not part of the type.
      mimeType: "audio/webm",
      bytes: 11n,
      createdById: userId,
    });
  });

  it("never uses the file name as a path or a key", async () => {
    const client = await createClient();
    const response = await start({
      clientId: client.id,
      length: 4,
      fileName: "../../etc/passwd\u0000.webm",
    });
    const id = idOf(response.headers.location);
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row.fileName).toBe("passwd.webm");
    await send(id, 0, Buffer.from("data"));
    const stored = await untilStored(id);
    expect(stored.storageKey).toMatch(
      new RegExp(`^clients/${client.id}/uploads/${id}-[0-9a-f]{32}\\.weba$`),
    );
  });

  it("takes a campaign of the same client and refuses one of another", async () => {
    const client = await createClient();
    const other = await createClient();
    const { campaign } = await seedCampaign({ createdBy: { id: userId }, client });
    const { campaign: foreign } = await seedCampaign({ createdBy: { id: userId }, client: other });

    const ok = await start({ clientId: client.id, length: 4, campaignId: campaign.id });
    expect(ok.statusCode).toBe(201);
    const refused = await start({ clientId: client.id, length: 4, campaignId: foreign.id });
    expect(refused.statusCode).toBe(404);
    expect(refused.body).toContain("Campaign not found");
  });
});

describe("refusals", () => {
  it("refuses a type the kind does not allow, with nothing created", async () => {
    const client = await createClient();
    const wrongForFootage = await start({
      clientId: client.id,
      kind: "FOOTAGE",
      type: "audio/mpeg",
      fileName: "a.mp3",
      length: 10,
    });
    expect(wrongForFootage.statusCode).toBe(415);
    const program = await start({
      clientId: client.id,
      kind: "REFERENCE",
      type: "application/x-msdownload",
      fileName: "a.exe",
      length: 10,
    });
    expect(program.statusCode).toBe(415);
    const svg = await start({
      clientId: client.id,
      kind: "BRAND_FILE",
      type: "image/svg+xml",
      fileName: "logo.svg",
      length: 10,
    });
    expect(svg.statusCode).toBe(415);
    expect(await testDb().upload.count()).toBe(0);
  });

  it("refuses a file over the kind's cap, an empty one, and one with no size", async () => {
    const client = await createClient();
    const big = await start({ clientId: client.id, length: 201 * MB });
    expect(big.statusCode).toBe(413);
    expect(big.body).toContain("at most 200 MB");
    const empty = await start({ clientId: client.id, length: 0 });
    expect(empty.statusCode).toBe(400);

    const noSize = await t.app.inject({
      method: "POST",
      url: "/v1/uploads/tus",
      headers: tusHeaders(cookie, {
        "upload-defer-length": "1",
        "upload-metadata": metadataHeader({
          clientId: client.id,
          kind: "VOICE_NOTE",
          filename: "n.webm",
          filetype: "audio/webm",
        }),
      }),
    });
    expect(noSize.statusCode).toBeGreaterThanOrEqual(400);
    expect(await testDb().upload.count()).toBe(0);
  });

  it("holds the global UPLOAD_MAX_BYTES cap", async () => {
    const small = await buildTestApp({ env: { UPLOAD_MAX_BYTES: "1000" } });
    try {
      const client = await createClient();
      const response = await small.app.inject({
        method: "POST",
        url: "/v1/uploads/tus",
        headers: tusHeaders(cookie, {
          "upload-length": "1001",
          "upload-metadata": metadataHeader({
            clientId: client.id,
            kind: "VOICE_NOTE",
            filename: "n.webm",
            filetype: "audio/webm",
          }),
        }),
      });
      expect(response.statusCode).toBe(413);
    } finally {
      await small.close();
    }
  });

  it("refuses an unknown client, an archived client, and a request that says too little", async () => {
    const archived = await createClient({ archivedAt: new Date() });
    expect((await start({ clientId: "no-such-client", length: 4 })).statusCode).toBe(404);
    expect((await start({ clientId: archived.id, length: 4 })).statusCode).toBe(409);

    const missing = await t.app.inject({
      method: "POST",
      url: "/v1/uploads/tus",
      headers: tusHeaders(cookie, {
        "upload-length": "4",
        "upload-metadata": metadataHeader({ filename: "n.webm" }),
      }),
    });
    expect(missing.statusCode).toBe(400);
  });

  it("needs a session on every tus request", async () => {
    const client = await createClient();
    expect((await start({ clientId: client.id, length: 4, cookie: "" })).statusCode).toBe(401);
    const created = await start({ clientId: client.id, length: 4 });
    const id = idOf(created.headers.location);
    expect((await send(id, 0, Buffer.from("data"), "")).statusCode).toBe(401);
    expect(
      (
        await t.app.inject({
          method: "HEAD",
          url: `/v1/uploads/tus/${id}`,
          headers: tusHeaders(undefined),
        })
      ).statusCode,
    ).toBe(401);
  });

  it("takes chunk bodies only on the tus routes", async () => {
    const response = await t.app.inject({
      method: "PATCH",
      url: "/v1/uploads/anything",
      // The same bytes with the same type, anywhere but the tus routes, stay a 415.
      headers: { ...browserHeaders(cookie), "content-type": "application/offset+octet-stream" },
      payload: Buffer.from("data"),
    });
    expect(response.statusCode).toBe(415);
  });
});

describe("how much one person may have in flight", () => {
  it("allows a number of unfinished uploads, then says so, and frees a place when one is cancelled", async () => {
    const client = await createClient();
    const ids: string[] = [];
    for (let i = 0; i < UPLOAD_MAX_IN_FLIGHT_PER_USER; i++) {
      const created = await start({ clientId: client.id, length: 8 });
      expect(created.statusCode, created.body).toBe(201);
      ids.push(idOf(created.headers.location));
    }
    const refused = await start({ clientId: client.id, length: 8 });
    expect(refused.statusCode).toBe(429);
    expect(refused.body).toMatch(
      new RegExp(`${UPLOAD_MAX_IN_FLIGHT_PER_USER} uploads in progress`),
    );
    expect(await testDb().upload.count()).toBe(UPLOAD_MAX_IN_FLIGHT_PER_USER);

    // Someone else is not held back by it.
    const other = await sessionCookieFor(await createUser({ role: "EDITOR" }));
    expect((await start({ clientId: client.id, length: 8, cookie: other })).statusCode).toBe(201);

    const cancelled = await t.app.inject({
      method: "DELETE",
      url: `/v1/uploads/tus/${ids[0]}`,
      headers: tusHeaders(cookie),
    });
    expect(cancelled.statusCode).toBe(204);
    for (let i = 0; i < 100; i++) {
      const row = await testDb().upload.findUniqueOrThrow({ where: { id: ids[0]! } });
      if (row.status === "FAILED") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect((await start({ clientId: client.id, length: 8 })).statusCode).toBe(201);
  });

  it("holds the cap against starts that arrive together: no more than the allowed number are created", async () => {
    const client = await createClient();
    const together = UPLOAD_MAX_IN_FLIGHT_PER_USER + 10;
    const answers = await Promise.all(
      Array.from({ length: together }, () => start({ clientId: client.id, length: 8 })),
    );
    const codes = answers.map((answer) => answer.statusCode);
    expect(codes.filter((code) => code === 201)).toHaveLength(UPLOAD_MAX_IN_FLIGHT_PER_USER);
    expect(codes.filter((code) => code === 429)).toHaveLength(10);
    expect(await testDb().upload.count({ where: { createdById: userId } })).toBe(
      UPLOAD_MAX_IN_FLIGHT_PER_USER,
    );
  });

  it("holds the declared-bytes cap against starts that arrive together", async () => {
    const client = await createClient();
    // Room for exactly four of the largest files, and six are started at once.
    const length = UPLOAD_MAX_IN_FLIGHT_BYTES_PER_USER / 4;
    const answers = await Promise.all(
      Array.from({ length: 6 }, () =>
        start({
          clientId: client.id,
          kind: "FOOTAGE",
          type: "video/mp4",
          fileName: "big.mp4",
          length,
        }),
      ),
    );
    const codes = answers.map((answer) => answer.statusCode).sort();
    expect(codes).toEqual([201, 201, 201, 201, 429, 429]);
  });

  it("allows a total of declared bytes, counting only uploads still arriving", async () => {
    const client = await createClient();
    const seed = (bytes: number, status: "UPLOADING" | "READY") =>
      testDb().upload.create({
        data: {
          clientId: client.id,
          kind: "FOOTAGE",
          fileName: "raw.mp4",
          mimeType: "video/mp4",
          bytes: BigInt(bytes),
          status,
          createdById: userId,
        },
      });
    // Stored footage doesn't count; the unfinished ones add up to 1 MB under the limit.
    await seed(UPLOAD_MAX_IN_FLIGHT_BYTES_PER_USER, "READY");
    await seed(UPLOAD_MAX_IN_FLIGHT_BYTES_PER_USER - 21 * MB, "UPLOADING");

    const tooMuch = await start({ clientId: client.id, length: 22 * MB });
    expect(tooMuch.statusCode).toBe(429);
    expect(tooMuch.body).toMatch(/GB already/);
    const fits = await start({ clientId: client.id, length: 20 * MB });
    expect(fits.statusCode, fits.body).toBe(201);
    // Now the unfinished ones are 1 MB under the limit again: a 2 MB one doesn't fit.
    expect((await start({ clientId: client.id, length: 2 * MB })).statusCode).toBe(429);
  });

  it("limits how fast uploads can be started, whether or not they could be created", async () => {
    let last = 0;
    let first429 = -1;
    for (let i = 0; i < UPLOAD_CREATE_RATE_LIMIT.max + 1; i++) {
      // An unknown client: refused after the rate limit has counted it, so nothing is created.
      const response = await start({ clientId: "no-such-client", length: 4 });
      last = response.statusCode;
      if (last === 429 && first429 === -1) {
        first429 = i;
        expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
      }
    }
    expect(first429).toBe(UPLOAD_CREATE_RATE_LIMIT.max);
    expect(last).toBe(429);
    expect(await testDb().upload.count()).toBe(0);
  });
});

describe("another user's or client's upload", () => {
  it("is a 404 on every tus verb for anyone but whoever started it", async () => {
    const client = await createClient();
    const created = await start({ clientId: client.id, length: 8 });
    const id = idOf(created.headers.location);
    const stranger = await sessionCookieFor(await createUser({ role: "ADMIN" }));

    expect((await send(id, 0, Buffer.from("12345678"), stranger)).statusCode).toBe(404);
    for (const method of ["HEAD", "DELETE"] as const) {
      const response = await t.app.inject({
        method,
        url: `/v1/uploads/tus/${id}`,
        headers: tusHeaders(stranger),
      });
      expect(response.statusCode, method).toBe(404);
    }
    // Untouched: still waiting for its first byte.
    const head = await t.app.inject({
      method: "HEAD",
      url: `/v1/uploads/tus/${id}`,
      headers: tusHeaders(cookie),
    });
    expect(head.statusCode).toBe(200);
    expect(head.headers["upload-offset"]).toBe("0");
  });

  it("cannot be reached by putting its id in the query string of one's own upload", async () => {
    const client = await createClient();
    const a = await start({ clientId: client.id, length: 8 });
    const aId = idOf(a.headers.location);
    expect((await send(aId, 0, Buffer.from("1234"))).statusCode).toBe(204);

    const bCookie = await sessionCookieFor(await createUser({ role: "EDITOR" }));
    const b = await start({ clientId: client.id, length: 8, cookie: bCookie });
    const bId = idOf(b.headers.location);
    // tus takes the id from the last "/" segment of the URL, query string included.
    const url = `/v1/uploads/tus/${bId}?x=/${aId}`;

    const head = await t.app.inject({ method: "HEAD", url, headers: tusHeaders(bCookie) });
    // B asked about B's own upload, which has no bytes yet (A's has four).
    expect(head.headers["upload-offset"]).toBe("0");

    const patch = await t.app.inject({
      method: "PATCH",
      url,
      headers: tusHeaders(bCookie, {
        "content-type": "application/offset+octet-stream",
        "upload-offset": "4",
      }),
      payload: Buffer.from("ZZZZ"),
    });
    expect(patch.statusCode).toBe(409);

    const cancel = await t.app.inject({ method: "DELETE", url, headers: tusHeaders(bCookie) });
    expect(cancel.statusCode).toBe(204);
    for (let i = 0; i < 100; i++) {
      const row = await testDb().upload.findUniqueOrThrow({ where: { id: bId } });
      if (row.status === "FAILED") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect((await testDb().upload.findUniqueOrThrow({ where: { id: bId } })).status).toBe("FAILED");

    // A's upload is exactly as A left it.
    expect((await testDb().upload.findUniqueOrThrow({ where: { id: aId } })).status).toBe(
      "UPLOADING",
    );
    const aHead = await t.app.inject({
      method: "HEAD",
      url: `/v1/uploads/tus/${aId}`,
      headers: tusHeaders(cookie),
    });
    expect(aHead.headers["upload-offset"]).toBe("4");
    expect((await readFile(path.join(t.storageDir, ".tus-staging", aId))).toString()).toBe("1234");
  });

  it("is a 404 for an id that is not an upload id, and for one that is finished", async () => {
    const client = await createClient();
    for (const bad of ["..%2F..%2Fetc", "x", "a".repeat(80)]) {
      const response = await t.app.inject({
        method: "HEAD",
        url: `/v1/uploads/tus/${bad}`,
        headers: tusHeaders(cookie),
      });
      expect(response.statusCode, bad).toBe(404);
    }
    const id = await uploadAll({ clientId: client.id, length: 4 }, Buffer.from("data"));
    await untilStored(id);
    expect((await send(id, 4, Buffer.from("more"))).statusCode).toBe(404);
  });

  it("is a 404 on the read and write routes when the screen's client is another one", async () => {
    const client = await createClient();
    const other = await createClient();
    const id = await uploadAll({ clientId: client.id, length: 4 }, Buffer.from("data"));
    await untilStored(id);

    expect((await get(`/v1/uploads/${id}?clientId=${client.id}`)).status).toBe(200);
    for (const url of [`/v1/uploads/${id}`, `/v1/uploads/${id}/transcript`]) {
      expect((await get(`${url}?clientId=${other.id}`)).status, url).toBe(404);
    }
    const note = await t.app.inject({
      method: "PATCH",
      url: `/v1/uploads/${id}?clientId=${other.id}`,
      headers: browserHeaders(cookie),
      payload: { note: "not yours" },
    });
    expect(note.statusCode).toBe(404);
    const archive = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${id}/archive?clientId=${other.id}`,
      headers: browserHeaders(cookie),
    });
    expect(archive.statusCode).toBe(404);
    const again = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${id}/transcribe?clientId=${other.id}`,
      headers: browserHeaders(cookie),
      payload: {},
    });
    expect(again.statusCode).toBe(404);
    expect((await testDb().upload.findUniqueOrThrow({ where: { id } })).note).toBe("");
  });
});

describe("an interrupted upload", () => {
  it("resumes from where it stopped, and arrives byte for byte (a chunk bigger than the JSON limit)", async () => {
    const client = await createClient();
    const content = Buffer.alloc(3 * MB + 17);
    for (let i = 0; i < content.length; i += 4099) content[i] = (i / 4099) % 251;
    const created = await start({
      clientId: client.id,
      kind: "FOOTAGE",
      type: "video/mp4",
      fileName: "raw.mp4",
      length: content.length,
    });
    const id = idOf(created.headers.location);

    // 1.5 MB arrive, then the connection drops.
    const first = await send(id, 0, content.subarray(0, 1.5 * MB));
    expect(first.statusCode, first.body).toBe(204);
    expect(first.headers["upload-offset"]).toBe(String(1.5 * MB));

    // Wrong offset: refused, nothing written.
    expect((await send(id, 5, content.subarray(5, 100))).statusCode).toBe(409);

    // The client asks where it got to, and continues from there.
    const head = await t.app.inject({
      method: "HEAD",
      url: `/v1/uploads/tus/${id}`,
      headers: tusHeaders(cookie),
    });
    expect(head.headers["upload-offset"]).toBe(String(1.5 * MB));
    expect(head.headers["upload-length"]).toBe(String(content.length));
    expect((await testDb().upload.findUniqueOrThrow({ where: { id } })).status).toBe("UPLOADING");

    const rest = await send(id, 1.5 * MB, content.subarray(1.5 * MB));
    expect(rest.statusCode, rest.body).toBe(204);

    const row = await untilStored(id);
    expect(row).toMatchObject({
      status: "READY",
      bytes: BigInt(content.length),
      // 128 random bits in the key: what protects the file if the storage has no private space.
      storageKey: expect.stringMatching(
        new RegExp(`^clients/${client.id}/uploads/${id}-[0-9a-f]{32}\\.mp4$`),
      ) as string,
    });
    // Footage is private: kept where /files cannot reach, with no public URL at all.
    expect(row.url).toBeNull();
    await expect(readFile(path.join(t.storageDir, row.storageKey!))).rejects.toThrow(/ENOENT/);
    const stored = await readFile(path.join(t.storageDir, ".private", row.storageKey!));
    expect(createHash("sha256").update(stored).digest("hex")).toBe(
      createHash("sha256").update(content).digest("hex"),
    );
    // Nothing of it is left waiting in staging.
    const waiting = await readdir(path.join(t.storageDir, ".tus-staging"));
    expect(waiting.filter((name) => name.startsWith(id))).toEqual([]);
  });

  it("is given up on after a few days: the row fails and is hidden", async () => {
    const client = await createClient();
    const created = await start({ clientId: client.id, length: 8 });
    const id = idOf(created.headers.location);
    expect(await failAbandonedUploads(t.deps, new Date(Date.now() - 60_000))).toBe(0);

    expect(await failAbandonedUploads(t.deps, new Date(Date.now() + 60_000))).toBe(1);
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "FAILED", error: "The upload was never finished" });
    expect(row.archivedAt).not.toBeNull();
    expect(await failAbandonedUploads(t.deps, new Date(Date.now() + 60_000))).toBe(0);
  });

  it("can be cancelled, and then is a failed, hidden record", async () => {
    const client = await createClient();
    const created = await start({ clientId: client.id, length: 8 });
    const id = idOf(created.headers.location);
    await send(id, 0, Buffer.from("1234"));
    const cancelled = await t.app.inject({
      method: "DELETE",
      url: `/v1/uploads/tus/${id}`,
      headers: tusHeaders(cookie),
    });
    expect(cancelled.statusCode).toBe(204);
    for (let i = 0; i < 100; i++) {
      const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
      if (row.status === "FAILED") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "FAILED", error: "Cancelled before it finished" });
    expect(row.archivedAt).not.toBeNull();
    expect((await get<UploadListResponse>(`/v1/uploads?clientId=${client.id}`)).body.items).toEqual(
      [],
    );
  });
});

/** A Storage that can hold putFile until told, or write the file and then fail, like a dropped connection. */
function slowStorage(inner: LocalStorage, mode: { hold?: boolean; failAfterWrite?: boolean }) {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  let entered!: () => void;
  const inside = new Promise<void>((resolve) => (entered = resolve));
  const keys: string[] = [];
  const storage: Storage = {
    driver: "local",
    put: (key, body, type) => inner.put(key, body, type),
    putFile: async (key, file, type) => {
      keys.push(key);
      entered();
      if (mode.hold) await gate;
      const stored = await inner.putFile(key, file, type);
      if (mode.failAfterWrite) throw new Error("the connection dropped after the last byte");
      return stored;
    },
    get: (key) => inner.get(key),
    publicUrl: (key) => inner.publicUrl(key),
    delete: (key) => inner.delete(key),
    exists: (key) => inner.exists(key),
    hasPrivateSpace: true,
    // Footage goes to the private space: the same gate, and the same dropped connection.
    putPrivateFile: async (key, file, type) => {
      keys.push(key);
      entered();
      if (mode.hold) await gate;
      await inner.putPrivateFile(key, file, type);
      if (mode.failAfterWrite) throw new Error("the connection dropped after the last byte");
    },
    deletePrivate: (key) => inner.deletePrivate(key),
    statObject: (space, key) => inner.statObject(space, key),
    openObject: (space, key, range) => inner.openObject(space, key, range),
  };
  return { storage, open, inside, keys };
}

describe("the stored file of an upload that did not become READY", () => {
  let dir: string;
  let inner: LocalStorage;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "enmo-slow-storage-"));
    inner = new LocalStorage({ dir, publicBaseUrl: "http://x/files" });
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Starts an upload on  and sends all of it; the finish begins moving the file into Storage. */
  async function uploadWhole(app: TestApp["app"]) {
    const client = await createClient();
    const created = await start({ clientId: client.id, length: 4, app });
    const id = idOf(created.headers.location);
    expect((await send(id, 0, Buffer.from("data"), cookie, app)).statusCode).toBe(204);
    return id;
  }

  it("is removed when the upload was cancelled while the file was still moving", async () => {
    const slow = slowStorage(inner, { hold: true });
    const small = await buildTestApp({ storage: slow.storage });
    let id: string;
    try {
      id = await uploadWhole(small.app);
      await slow.inside;
      const cancelled = await small.app.inject({
        method: "DELETE",
        url: `/v1/uploads/tus/${id}`,
        headers: tusHeaders(cookie),
      });
      expect(cancelled.statusCode).toBe(204);
      slow.open();
    } finally {
      // Closing waits for the move to end.
      await small.close();
    }
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "FAILED", storageKey: null, url: null });
    expect(slow.keys).toHaveLength(1);
    expect(await inner.statObject("private", slow.keys[0]!)).toBeNull();
  });

  it("is removed when the upload was swept as abandoned while the file was still moving", async () => {
    const slow = slowStorage(inner, { hold: true });
    const small = await buildTestApp({ storage: slow.storage });
    let id: string;
    try {
      id = await uploadWhole(small.app);
      await slow.inside;
      expect(await failAbandonedUploads(small.deps, new Date(Date.now() + 60_000))).toBe(1);
      slow.open();
    } finally {
      await small.close();
    }
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "FAILED", storageKey: null });
    expect(await inner.statObject("private", slow.keys[0]!)).toBeNull();
  });

  it("is removed when storing fails after the file was written", async () => {
    const slow = slowStorage(inner, { failAfterWrite: true });
    const small = await buildTestApp({ storage: slow.storage });
    let id: string;
    try {
      id = await uploadWhole(small.app);
    } finally {
      await small.close();
    }
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "FAILED", storageKey: null, url: null });
    expect(slow.keys).toHaveLength(1);
    expect(await inner.statObject("private", slow.keys[0]!)).toBeNull();
  });

  it("is removed with the row when a cancelled or abandoned upload still points at one", async () => {
    const client = await createClient();
    const keyOf = (n: number) =>
      `clients/${client.id}/uploads/old${n}-0123456789abcdef0123456789abcdef.mp4`;
    const ids: string[] = [];
    const staged = path.join(t.storageDir, "staged-footage.bin");
    await writeFile(staged, "footage");
    for (const n of [1, 2]) {
      // The first is in the private space; the second is an older one, in the public space.
      if (n === 1) await t.deps.storage.putPrivateFile(keyOf(n), staged, "video/mp4");
      else await t.deps.storage.put(keyOf(n), Buffer.from("footage"), "video/mp4");
      const row = await testDb().upload.create({
        data: {
          clientId: client.id,
          kind: "FOOTAGE",
          fileName: "a.mp4",
          mimeType: "video/mp4",
          storageKey: keyOf(n),
          url: n === 1 ? null : t.deps.storage.publicUrl(keyOf(n)),
          createdById: userId,
        },
      });
      ids.push(row.id);
    }
    expect(await t.deps.storage.statObject("private", keyOf(1))).not.toBeNull();

    await cancelTusUpload(t.deps, ids[0]!);
    expect(await t.deps.storage.statObject("private", keyOf(1))).toBeNull();
    expect(await failAbandonedUploads(t.deps, new Date(Date.now() + 60_000))).toBe(1);
    expect(await t.deps.storage.exists(keyOf(2))).toBe(false);
    for (const id of ids) {
      const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status: "FAILED", storageKey: null, url: null });
    }
  });

  it("stays when the upload became READY", async () => {
    const slow = slowStorage(inner, {});
    const small = await buildTestApp({ storage: slow.storage });
    let id: string;
    try {
      id = await uploadWhole(small.app);
      await untilStored(id);
    } finally {
      await small.close();
    }
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe("READY");
    expect(await inner.statObject("private", row.storageKey!)).not.toBeNull();
    expect(await inner.exists(row.storageKey!)).toBe(false);
  });

  it("is moved once, however many times the last byte is acknowledged", async () => {
    const slow = slowStorage(inner, { hold: true });
    const small = await buildTestApp({ storage: slow.storage });
    let id: string;
    try {
      id = await uploadWhole(small.app);
      await slow.inside;
      // A zero-byte PATCH at the end of the file passes tus's offset check and finishes it again.
      const again = await send(id, 4, Buffer.alloc(0), cookie, small.app);
      expect(again.statusCode, again.body).toBe(204);
      await new Promise((resolve) => setTimeout(resolve, 100));
      slow.open();
    } finally {
      await small.close();
    }
    expect(slow.keys).toHaveLength(1);
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: "READY", storageKey: slow.keys[0], error: null });
    expect(await inner.statObject("private", row.storageKey!)).not.toBeNull();
  });

  it("is not turned into a failed upload when its transcript cannot be queued afterwards", async () => {
    const client = await createClient();
    const queue = vi
      .spyOn(t.deps.queues, "add")
      .mockRejectedValueOnce(new Error("Redis is not reachable"));
    try {
      const id = await uploadAll({ clientId: client.id, length: 4 }, Buffer.from("data"));
      for (let i = 0; i < 200 && queue.mock.calls.length === 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(queue).toHaveBeenCalledTimes(1);
      const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ status: "READY", error: null });
      expect(await t.deps.storage.statObject("private", row.storageKey!)).not.toBeNull();
      // The transcript says so, instead of waiting for ever (which would also refuse "again").
      const transcript = await testDb().transcript.findUniqueOrThrow({ where: { uploadId: id } });
      expect(transcript).toMatchObject({ status: "FAILED" });
      expect(transcript.error).toMatch(/could not be queued/i);
    } finally {
      queue.mockRestore();
    }
  });
});

describe("streaming", () => {
  it("takes a 200 MB file through the API without holding it in memory", async () => {
    v8.setFlagsFromString("--expose-gc");
    const collect = vm.runInNewContext("gc") as () => void;
    const client = await createClient();
    // A GitHub runner streams 200 MB with a collection every 50 ms in well over two minutes; 32 MB
    // with a collection every 200 ms proves the same thing there (held in memory, the peak would be
    // the whole file).
    const ci = Boolean(process.env.CI);
    const total = (ci ? 32 : 200) * MB;
    const chunk = Buffer.alloc(MB, 7);

    await t.app.listen({ port: 0, host: "127.0.0.1" });
    try {
      const { port } = t.app.server.address() as AddressInfo;
      const call = (
        method: string,
        url: string,
        headers: Record<string, string>,
        body?: () => Iterable<Buffer>,
      ) =>
        new Promise<{ status: number; headers: Record<string, string | string[] | undefined> }>(
          (resolve, reject) => {
            const req = httpRequest(
              {
                host: "127.0.0.1",
                port,
                method,
                path: url,
                headers: { origin: TEST_ORIGIN, cookie, "tus-resumable": "1.0.0", ...headers },
              },
              (res) => {
                res.resume();
                res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
              },
            );
            req.on("error", reject);
            if (!body) return void req.end();
            void (async () => {
              for (const part of body()) {
                if (!req.write(part)) await new Promise((r) => req.once("drain", r));
              }
              req.end();
            })();
          },
        );

      const created = await call("POST", "/v1/uploads/tus", {
        "content-length": "0",
        "upload-length": String(total),
        "upload-metadata": metadataHeader({
          clientId: client.id,
          kind: "FOOTAGE",
          filename: "big.mp4",
          filetype: "video/mp4",
        }),
      });
      expect(created.status).toBe(201);
      const id = idOf(created.headers.location as string);

      collect();
      const base = process.memoryUsage().arrayBuffers;
      let peak = 0;
      const timer = setInterval(
        () => {
          collect();
          peak = Math.max(peak, process.memoryUsage().arrayBuffers - base);
        },
        ci ? 200 : 50,
      );
      const sent = await call(
        "PATCH",
        `/v1/uploads/tus/${id}`,
        {
          "content-type": "application/offset+octet-stream",
          "upload-offset": "0",
          "content-length": String(total),
        },
        function* () {
          for (let i = 0; i < total / MB; i++) yield chunk;
        },
      );
      expect(sent.status).toBe(204);
      // The stream is what is measured; finishing (the move into Storage) gets a slow runner's time.
      clearInterval(timer);
      const row = await untilStored(id, ci ? 2400 : 200);

      expect(row.status).toBe("READY");
      expect((await stat(path.join(t.storageDir, ".private", row.storageKey!))).size).toBe(total);
      // Held in memory it would be the whole file; streamed, a few chunks.
      expect(peak).toBeLessThan(Math.min(60 * MB, total / 2));
    } finally {
      await new Promise<void>((resolve) => t.app.server.close(() => resolve()));
    }
  }, 240_000);
});

/* ── the REST routes ── */

describe("finishing an upload", () => {
  it("queues a transcript for a voice note, and the job fills it in (Arabic keeps its timings)", async () => {
    const client = await createClient();
    const id = await uploadAll({ clientId: client.id, length: 11 }, Buffer.from("hello voice"));
    const row = await untilStored(id);
    expect(row.status).toBe("READY");

    expect(await queuedJobs(t.deps, "media")).toEqual([
      { id: `transcribe-${id}`, name: "upload.transcribe", data: { uploadId: id } },
    ]);
    const waiting = await get<TranscriptDto>(`/v1/uploads/${id}/transcript`);
    expect(waiting.body).toMatchObject({
      status: "QUEUED",
      text: "",
      segments: [],
      provider: "mock",
    });

    // The team said it's Arabic before the job ran (ask again, which also sets the language).
    await testDb().transcript.update({ where: { uploadId: id }, data: { language: "ar" } });
    await uploadTranscribeProcessor(job(id), t.deps);

    const done = await get<TranscriptDto>(`/v1/uploads/${id}/transcript?clientId=${client.id}`);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: "READY", language: "ar", error: null });
    expect(done.body.text).toMatch(/[؀-ۿ]/);
    expect(done.body.segments.length).toBeGreaterThan(2);
    expect(done.body.segments[0]!.words.length).toBeGreaterThan(2);

    const listed = await get<UploadListResponse>(`/v1/uploads?clientId=${client.id}`);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0]).toMatchObject({
      id,
      status: "READY",
      transcript: {
        status: "READY",
        language: "ar",
        snippet: expect.stringContaining("") as string,
        // The list says who wrote it, so the shelf can call the mock's text a sample.
        provider: "mock",
      },
    });
    // The mock never opens the file, so it can't say how long the recording runs (and "hello
    // voice" is no container a length could be read from): no length rather than an invented one.
    expect((await testDb().upload.findUniqueOrThrow({ where: { id } })).durationSec).toBeNull();
  });

  it("transcribes footage too, and leaves brand files alone", async () => {
    const client = await createClient();
    const footage = await uploadAll(
      { clientId: client.id, kind: "FOOTAGE", type: "video/mp4", fileName: "a.mp4", length: 5 },
      Buffer.from("video"),
    );
    const logo = await uploadAll(
      {
        clientId: client.id,
        kind: "BRAND_FILE",
        type: "image/png",
        fileName: "logo.png",
        length: 3,
      },
      Buffer.from("png"),
    );
    await untilStored(footage);
    await untilStored(logo);

    expect((await queuedJobs(t.deps, "media")).map((queued) => queued.data)).toEqual([
      { uploadId: footage },
    ]);
    expect((await get(`/v1/uploads/${logo}/transcript`)).status).toBe(404);
    const again = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${logo}/transcribe`,
      headers: browserHeaders(cookie),
      payload: {},
    });
    expect(again.statusCode).toBe(422);
  });

  it("takes the recording's length from the file, and corrects one an earlier run guessed", async () => {
    const client = await createClient();
    // 27.6 s, a clip the live shelf showed as 0:21: the mock transcript's own length was stored.
    const content = mp4Lasting(27_600, 1000);
    const id = await uploadAll(
      {
        clientId: client.id,
        kind: "FOOTAGE",
        type: "video/mp4",
        fileName: "shop.mp4",
        length: content.length,
      },
      content,
    );
    await untilStored(id);

    await uploadTranscribeProcessor(job(id), t.deps);
    const listed = await get<UploadListResponse>(`/v1/uploads?clientId=${client.id}`);
    expect(listed.body.items[0]).toMatchObject({
      id,
      durationSec: 27.6,
      transcript: { status: "READY", provider: "mock" },
    });

    // What an earlier version left behind; transcribing again puts the file's length back.
    await testDb().upload.update({ where: { id }, data: { durationSec: 21.6 } });
    await uploadTranscribeProcessor(job(id), t.deps);
    expect((await testDb().upload.findUniqueOrThrow({ where: { id } })).durationSec).toBe(27.6);
  });

  it("keeps the file's length when the transcript fails", async () => {
    const client = await createClient();
    const content = mp4Lasting(31_300, 1000);
    const id = await uploadAll(
      {
        clientId: client.id,
        kind: "FOOTAGE",
        type: "video/mp4",
        fileName: "b.mp4",
        length: content.length,
      },
      content,
    );
    await untilStored(id);
    const failing: TranscriptionProvider = {
      name: "openai",
      transcribe: () =>
        Promise.reject(
          new TranscriptionError("Transcribing video needs ffmpeg to take out its sound", {
            retryable: false,
          }),
        ),
    };
    await expect(
      uploadTranscribeProcessor(job(id), { ...t.deps, transcription: failing }),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect((await testDb().upload.findUniqueOrThrow({ where: { id } })).durationSec).toBe(31.3);
  });

  it("drops a length the mock made up when the file can't say, and takes a service's instead", async () => {
    const client = await createClient();
    const id = await uploadAll({ clientId: client.id, length: 11 }, Buffer.from("hello voice"));
    await untilStored(id);
    // What an earlier version left: the mock's transcript, and its sample sentences' length.
    await uploadTranscribeProcessor(job(id), t.deps);
    await testDb().upload.update({ where: { id }, data: { durationSec: 21.6 } });
    const lengthOf = async () =>
      (await testDb().upload.findUniqueOrThrow({ where: { id } })).durationSec;

    await uploadTranscribeProcessor(job(id), t.deps);
    expect(await lengthOf()).toBeNull();

    const service = (durationSec: number | null): TranscriptionProvider => ({
      name: "openai",
      transcribe: () => Promise.resolve({ language: "ar", text: "", segments: [], durationSec }),
    });
    await uploadTranscribeProcessor(job(id), { ...t.deps, transcription: service(12.4) });
    expect(await lengthOf()).toBe(12.4);
    // A service's length stays when a later run's says nothing.
    await uploadTranscribeProcessor(job(id), { ...t.deps, transcription: service(null) });
    expect(await lengthOf()).toBe(12.4);
  });

  it("keeps a service's length when the mock transcribes the recording again", async () => {
    const client = await createClient();
    const id = await uploadAll({ clientId: client.id, length: 11 }, Buffer.from("hello voice"));
    await untilStored(id);
    const service: TranscriptionProvider = {
      name: "openai",
      transcribe: () =>
        Promise.resolve({ language: "ar", text: "", segments: [], durationSec: 12.4 }),
    };
    await uploadTranscribeProcessor(job(id), { ...t.deps, transcription: service });
    await obliterateQueues(t.deps);

    // The deployment fell back to the mock, and someone pressed "Transcribe again".
    const again = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${id}/transcribe`,
      headers: browserHeaders(cookie),
      payload: {},
    });
    expect(again.statusCode, again.body).toBe(202);
    await uploadTranscribeProcessor(job(id), t.deps);
    expect((await testDb().upload.findUniqueOrThrow({ where: { id } })).durationSec).toBe(12.4);
  });
});

describe("the REST routes", () => {
  it("lists newest first by client and kind, and hides archived uploads unless asked", async () => {
    const client = await createClient();
    const other = await createClient();
    const first = await uploadAll({ clientId: client.id, length: 4 }, Buffer.from("aaaa"));
    const second = await uploadAll(
      { clientId: client.id, kind: "FOOTAGE", type: "video/mp4", fileName: "b.mp4", length: 4 },
      Buffer.from("bbbb"),
    );
    await uploadAll({ clientId: other.id, length: 4 }, Buffer.from("cccc"));
    await untilStored(first);
    await untilStored(second);

    const all = await get<UploadListResponse>(`/v1/uploads?clientId=${client.id}`);
    expect(all.body.items.map((item) => item.id)).toEqual([second, first]);
    const notes = await get<UploadListResponse>(
      `/v1/uploads?clientId=${client.id}&kind=VOICE_NOTE`,
    );
    expect(notes.body.items.map((item) => item.id)).toEqual([first]);
    expect(notes.body.items[0]).toMatchObject({ createdBy: { id: userId }, bytes: 4 });

    const archived = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${first}/archive?clientId=${client.id}`,
      headers: browserHeaders(cookie),
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json<UploadDto>().archivedAt).not.toBeNull();
    expect(
      (await get<UploadListResponse>(`/v1/uploads?clientId=${client.id}`)).body.items.map(
        (item) => item.id,
      ),
    ).toEqual([second]);
    expect(
      (await get<UploadListResponse>(`/v1/uploads?clientId=${client.id}&includeArchived=true`)).body
        .items,
    ).toHaveLength(2);
  });

  it("treats an archived client's uploads as gone: not listed, not read, not changed, not transcribed", async () => {
    const gone = await createClient();
    const kept = await createClient();
    const footage = await uploadAll(
      { clientId: gone.id, kind: "FOOTAGE", type: "video/mp4", fileName: "a.mp4", length: 4 },
      Buffer.from("aaaa"),
    );
    const note = await uploadAll({ clientId: kept.id, length: 4 }, Buffer.from("cccc"));
    await untilStored(footage);
    await untilStored(note);
    await uploadTranscribeProcessor(job(footage), t.deps);
    await obliterateQueues(t.deps);
    await testDb().client.update({ where: { id: gone.id }, data: { archivedAt: new Date() } });

    // The list leaves it out, and a list of the archived client itself is a 404 (as in brainstorm).
    const listed = await get<UploadListResponse>("/v1/uploads");
    const listedIds = listed.body.items.map((item) => item.id);
    expect(listedIds).toContain(note);
    expect(listedIds).not.toContain(footage);
    expect((await get(`/v1/uploads?clientId=${gone.id}`)).status).toBe(404);

    // Reading it is a 404, with or without the client named.
    for (const url of [`/v1/uploads/${footage}`, `/v1/uploads/${footage}/transcript`]) {
      expect((await get(url)).status, url).toBe(404);
      expect((await get(`${url}?clientId=${gone.id}`)).status, url).toBe(404);
    }

    // So is every change, and nothing is queued or touched.
    const act = (method: "PATCH" | "POST", url: string, payload: object = {}) =>
      t.app.inject({ method, url, headers: browserHeaders(cookie), payload });
    expect((await act("PATCH", `/v1/uploads/${footage}`, { note: "x" })).statusCode).toBe(404);
    expect((await act("POST", `/v1/uploads/${footage}/archive`)).statusCode).toBe(404);
    expect((await act("POST", `/v1/uploads/${footage}/transcribe`)).statusCode).toBe(404);
    expect(await queuedJobs(t.deps)).toEqual([]);
    expect(await testDb().upload.findUniqueOrThrow({ where: { id: footage } })).toMatchObject({
      archivedAt: null,
      note: "",
    });

    // Another client's upload is untouched by any of this.
    expect((await get(`/v1/uploads/${note}`)).status).toBe(200);
  });

  it("keeps the uploader's note", async () => {
    const client = await createClient();
    const id = await uploadAll({ clientId: client.id, length: 4 }, Buffer.from("aaaa"));
    const response = await t.app.inject({
      method: "PATCH",
      url: `/v1/uploads/${id}`,
      headers: browserHeaders(cookie),
      payload: { note: "  the second part is the one  " },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<UploadDto>().note).toBe("the second part is the one");
  });

  it("asks again in a given language, once, and not while it is already queued", async () => {
    const client = await createClient();
    const id = await uploadAll({ clientId: client.id, length: 4 }, Buffer.from("aaaa"));
    await untilStored(id);
    await uploadTranscribeProcessor(job(id), t.deps);
    await obliterateQueues(t.deps);

    const again = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${id}/transcribe`,
      headers: browserHeaders(cookie),
      payload: { language: "ar" },
    });
    expect(again.statusCode, again.body).toBe(202);
    expect(again.json<UploadDto>().transcript).toMatchObject({ status: "QUEUED", language: "ar" });
    expect(await queuedJobs(t.deps, "media")).toHaveLength(1);

    const twice = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${id}/transcribe`,
      headers: browserHeaders(cookie),
      payload: { language: "en" },
    });
    expect(twice.statusCode).toBe(409);
    const bad = await t.app.inject({
      method: "POST",
      url: `/v1/uploads/${id}/transcribe`,
      headers: browserHeaders(cookie),
      payload: { language: "Arabic" },
    });
    expect(bad.statusCode).toBe(400);
  });
});

/* ── the job ── */

describe("upload.transcribe", () => {
  async function storedVoiceNote() {
    const client = await createClient();
    const id = await uploadAll({ clientId: client.id, length: 4 }, Buffer.from("aaaa"));
    await untilStored(id);
    return id;
  }

  function withProvider(provider: TranscriptionProvider) {
    return { ...t.deps, transcription: provider };
  }

  it("skips an upload that is not stored or not spoken", async () => {
    const client = await createClient();
    const created = await start({ clientId: client.id, length: 4 });
    const id = idOf(created.headers.location);
    expect(await uploadTranscribeProcessor(job(id), t.deps)).toEqual({ skipped: "not stored yet" });
    expect(await uploadTranscribeProcessor(job("no-such-upload"), t.deps)).toEqual({
      skipped: "not stored yet",
    });
  });

  it("reads the recording from the private space, in place on local disk", async () => {
    const id = await storedVoiceNote();
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    const seen: { filePath: string; content: string }[] = [];
    const reading: TranscriptionProvider = {
      name: "mock",
      transcribe: async (request) => {
        seen.push({
          filePath: request.filePath,
          content: (await readFile(request.filePath)).toString(),
        });
        return new MockTranscription().transcribe(request);
      },
    };
    await uploadTranscribeProcessor(job(id), withProvider(reading));
    expect(seen).toEqual([
      { filePath: path.join(t.storageDir, ".private", row.storageKey!), content: "aaaa" },
    ]);
  });

  it("reads it through Storage into scratch when the storage is not on this disk, and never by URL", async () => {
    const id = await storedVoiceNote();
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    const local = t.deps.storage as LocalStorage;
    const opened: string[] = [];
    // R2 as the job sees it: no local path, no public URL to build, reads only by key.
    const remote: Storage = {
      driver: "r2",
      hasPrivateSpace: true,
      put: local.put.bind(local),
      putFile: local.putFile.bind(local),
      get: local.get.bind(local),
      publicUrl: () => {
        throw new Error("a URL must never be built to read footage");
      },
      delete: local.delete.bind(local),
      exists: local.exists.bind(local),
      putPrivateFile: local.putPrivateFile.bind(local),
      deletePrivate: local.deletePrivate.bind(local),
      statObject: local.statObject.bind(local),
      openObject: (space, key, range) => {
        opened.push(`${space} ${key}`);
        return local.openObject(space, key, range);
      },
    };
    const fetched = vi.fn(() => Promise.reject(new Error("nothing is fetched by URL")));
    const seen: { filePath: string; content: string }[] = [];
    const reading: TranscriptionProvider = {
      name: "mock",
      transcribe: async (request) => {
        seen.push({
          filePath: request.filePath,
          content: (await readFile(request.filePath)).toString(),
        });
        return new MockTranscription().transcribe(request);
      },
    };
    await uploadTranscribeProcessor(job(id), {
      ...t.deps,
      storage: remote,
      fetch: fetched,
      transcription: reading,
    });
    expect(opened).toEqual([`private ${row.storageKey}`]);
    expect(fetched).not.toHaveBeenCalled();
    expect(seen).toHaveLength(1);
    expect(seen[0]!.content).toBe("aaaa");
    expect(seen[0]!.filePath).not.toContain(".private");
    // The scratch copy is gone once the job is done.
    await expect(stat(seen[0]!.filePath)).rejects.toThrow(/ENOENT/);
    expect(await testDb().transcript.findUniqueOrThrow({ where: { uploadId: id } })).toMatchObject({
      status: "READY",
    });
  });

  it("fails with a readable reason when the recording is no longer in storage", async () => {
    const id = await storedVoiceNote();
    const row = await testDb().upload.findUniqueOrThrow({ where: { id } });
    await t.deps.storage.deletePrivate(row.storageKey!);
    await expect(uploadTranscribeProcessor(job(id), t.deps)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    const failed = await testDb().transcript.findUniqueOrThrow({ where: { uploadId: id } });
    expect(failed).toMatchObject({ status: "FAILED" });
    expect(failed.error).toMatch(/could not be found/);
  });

  it("shows a failure the team can read, and does not retry one that cannot work", async () => {
    const id = await storedVoiceNote();
    const refusing: TranscriptionProvider = {
      name: "openai",
      transcribe: () =>
        Promise.reject(
          new TranscriptionError("The transcription service answered 401", { retryable: false }),
        ),
    };
    await expect(uploadTranscribeProcessor(job(id), withProvider(refusing))).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    const failed = await testDb().transcript.findUniqueOrThrow({ where: { uploadId: id } });
    expect(failed).toMatchObject({
      status: "FAILED",
      error: "The transcription service answered 401",
      provider: "openai",
    });
  });

  it("goes back to waiting while BullMQ retries, and fails for good on the last attempt", async () => {
    const id = await storedVoiceNote();
    const busy: TranscriptionProvider = {
      name: "openai",
      transcribe: () =>
        Promise.reject(
          new TranscriptionError("The transcription service answered 503", { retryable: true }),
        ),
    };
    await expect(uploadTranscribeProcessor(job(id, 0), withProvider(busy))).rejects.toBeInstanceOf(
      TranscriptionError,
    );
    expect((await testDb().transcript.findUniqueOrThrow({ where: { uploadId: id } })).status).toBe(
      "QUEUED",
    );
    await expect(uploadTranscribeProcessor(job(id, 2), withProvider(busy))).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    expect((await testDb().transcript.findUniqueOrThrow({ where: { uploadId: id } })).status).toBe(
      "FAILED",
    );
  });

  it("passes the asked-for language through and keeps what the provider returns", async () => {
    const id = await storedVoiceNote();
    await testDb().transcript.update({ where: { uploadId: id }, data: { language: "ar" } });
    const seen: (string | null)[] = [];
    const spy: TranscriptionProvider = {
      name: "mock",
      transcribe: (request) => {
        seen.push(request.language);
        return new MockTranscription().transcribe(request);
      },
    };
    await uploadTranscribeProcessor(job(id), withProvider(spy));
    expect(seen).toEqual(["ar"]);
  });
});
