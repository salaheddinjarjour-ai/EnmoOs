import { writeFile } from "node:fs/promises";
import path from "node:path";
import { R2Storage } from "@enmo/providers";
import type { CapabilitiesResponse, UploadDto } from "@enmo/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { uploadTranscribeProcessor } from "../../src/jobs/processors/upload-transcribe";
import type { QueuedJob } from "../../src/jobs/types";
import { finalizeTusUpload } from "../../src/services/uploads";
import { fakeR2 } from "../fakes/r2";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { createTeam, sender, type Team } from "../helpers/route-fixtures";

/*
 * Footage on R2 (STORAGE_DRIVER=r2): with R2_PRIVATE_BUCKET it goes to a second bucket with no
 * public domain and no URL is kept; without it, uploads keep working exactly as before (the public
 * bucket, under a 128-bit random key, "private, no-store") and the system says plainly that
 * footage is not private.
 */

const PUBLIC_BASE = "https://assets.enmo.marketing";
const CONTENT = Buffer.from("0123456789".repeat(100)); // 1000 bytes

let app: TestApp | undefined;
let team: Team;

beforeEach(async () => {
  team = await createTeam();
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** An app on R2 with an in-memory bucket (and a private one when `privateBucket` is given). */
async function r2App(privateBucket: string | null) {
  const s3 = fakeR2();
  const storage = new R2Storage({
    accountId: "account",
    accessKeyId: "access",
    secretAccessKey: "secret",
    bucket: "enmo-assets",
    privateBucket,
    endpoint: null,
    publicBaseUrl: PUBLIC_BASE,
    client: s3.client,
  });
  app = await buildTestApp({
    storage,
    env: {
      STORAGE_DRIVER: "r2",
      R2_ACCOUNT_ID: "account",
      R2_ACCESS_KEY_ID: "access",
      R2_SECRET_ACCESS_KEY: "secret",
      R2_BUCKET: "enmo-assets",
      ...(privateBucket ? { R2_PRIVATE_BUCKET: privateBucket } : {}),
    },
  });
  return { t: app, s3 };
}

/** What the tus endpoint does when the last byte lands: a row that was UPLOADING, then finalised. */
async function finishUpload(t: TestApp) {
  const client = await createClient();
  const row = await testDb().upload.create({
    data: {
      clientId: client.id,
      kind: "VOICE_NOTE",
      status: "UPLOADING",
      fileName: "note.m4a",
      mimeType: "audio/mp4",
      bytes: CONTENT.length,
    },
  });
  const staged = path.join(t.storageDir, `staged-${row.id}`);
  await writeFile(staged, CONTENT);
  await finalizeTusUpload(t.deps, row.id, CONTENT.length, staged, () => Promise.resolve());
  return testDb().upload.findUniqueOrThrow({ where: { id: row.id } });
}

const job = (uploadId: string): QueuedJob => ({
  name: "upload.transcribe",
  data: { uploadId },
  attemptsMade: 0,
  opts: { attempts: 3 },
});

describe("R2 without R2_PRIVATE_BUCKET", () => {
  it("says footage is not private", async () => {
    const { t } = await r2App(null);
    const response = await sender(() => t.app)("GET", "/v1/capabilities", team.cookies.editor);
    expect(response.statusCode).toBe(200);
    expect(response.json<CapabilitiesResponse>().storage).toEqual({
      driver: "r2",
      footagePrivate: false,
    });
  });

  it("still takes uploads: the public bucket, a random key, never cached, and served through the API", async () => {
    const { t, s3 } = await r2App(null);
    const send = sender(() => t.app);
    const row = await finishUpload(t);

    expect(row).toMatchObject({ status: "READY", error: null });
    expect(row.storageKey).toMatch(
      new RegExp(`^clients/${row.clientId}/uploads/${row.id}-[0-9a-f]{32}\\.m4a$`),
    );
    // As before this change: the public bucket, its URL on the row, "private, no-store".
    expect(row.url).toBe(`${PUBLIC_BASE}/${row.storageKey}`);
    expect([...s3.objects.keys()]).toEqual([`enmo-assets/${row.storageKey}`]);
    expect(s3.objects.get(`enmo-assets/${row.storageKey}`)).toMatchObject({
      cacheControl: "private, no-store",
      contentType: "audio/mp4",
    });

    // The API reads it all the same, and the browser is never given the bucket's link.
    const whole = await send("GET", `/v1/uploads/${row.id}/file`, team.cookies.editor);
    expect(whole.statusCode).toBe(200);
    expect(whole.rawPayload.equals(CONTENT)).toBe(true);
    const ranged = await t.app.inject({
      method: "GET",
      url: `/v1/uploads/${row.id}/file`,
      headers: { cookie: team.cookies.editor, range: "bytes=990-" },
    });
    expect(ranged.statusCode).toBe(206);
    expect(ranged.headers["content-range"]).toBe("bytes 990-999/1000");
    const detail = await send("GET", `/v1/uploads/${row.id}`, team.cookies.editor);
    expect(detail.json<UploadDto>().url).toBe(`/v1/uploads/${row.id}/file`);
    expect(detail.body).not.toContain(PUBLIC_BASE);
    expect(detail.body).not.toContain(row.storageKey!);
  });

  it("transcribes it, reading the public bucket through Storage", async () => {
    const { t, s3 } = await r2App(null);
    const row = await finishUpload(t);
    s3.commands.length = 0;
    await uploadTranscribeProcessor(job(row.id), t.deps);
    expect(
      await testDb().transcript.findUniqueOrThrow({ where: { uploadId: row.id } }),
    ).toMatchObject({ status: "READY" });
    // Asked of the private space (none: no call), then read from the public bucket.
    expect(s3.commands.map((command) => command.input.Bucket)).toEqual(["enmo-assets"]);
  });
});

describe("R2 with R2_PRIVATE_BUCKET", () => {
  it("says footage is private", async () => {
    const { t } = await r2App("enmo-private");
    const response = await sender(() => t.app)("GET", "/v1/capabilities", team.cookies.editor);
    expect(response.json<CapabilitiesResponse>().storage).toEqual({
      driver: "r2",
      footagePrivate: true,
    });
  });

  it("keeps the upload in the private bucket only, with no URL, and serves it through the API", async () => {
    const { t, s3 } = await r2App("enmo-private");
    const send = sender(() => t.app);
    const row = await finishUpload(t);

    expect(row).toMatchObject({ status: "READY", url: null });
    expect([...s3.objects.keys()]).toEqual([`enmo-private/${row.storageKey}`]);
    expect(s3.objects.get(`enmo-private/${row.storageKey}`)?.cacheControl).toBe(
      "private, no-store",
    );

    const whole = await send("GET", `/v1/uploads/${row.id}/file`, team.cookies.editor);
    expect(whole.statusCode).toBe(200);
    expect(whole.rawPayload.equals(CONTENT)).toBe(true);
    const ranged = await t.app.inject({
      method: "GET",
      url: `/v1/uploads/${row.id}/file`,
      headers: { cookie: team.cookies.editor, range: "bytes=-10" },
    });
    expect(ranged.statusCode).toBe(206);
    expect(ranged.headers["content-range"]).toBe("bytes 990-999/1000");
    expect(ranged.rawPayload.equals(CONTENT.subarray(990))).toBe(true);
  });

  it("transcribes it, reading the private bucket and never the public one", async () => {
    const { t, s3 } = await r2App("enmo-private");
    const row = await finishUpload(t);
    s3.commands.length = 0;
    await uploadTranscribeProcessor(job(row.id), t.deps);
    expect(
      await testDb().transcript.findUniqueOrThrow({ where: { uploadId: row.id } }),
    ).toMatchObject({ status: "READY" });
    expect(new Set(s3.commands.map((command) => command.input.Bucket))).toEqual(
      new Set(["enmo-private"]),
    );
  });
});
