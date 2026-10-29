import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { assetStorageKey } from "@enmo/providers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../helpers/app";

/*
 * GET /files/* after a move to R2 (SERVE_LOCAL_FILES, docs/RENDER_WORKER.md): the files stored on
 * this disk before the move stay at the URLs their rows carry, while new files go to the bucket.
 * Without the flag an R2 API serves nothing from its disk, as before.
 */

const R2 = {
  STORAGE_DRIVER: "r2",
  R2_ACCOUNT_ID: "account",
  R2_ACCESS_KEY_ID: "access",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_BUCKET: "enmo-assets",
} as const;

const KEY = assetStorageKey({
  clientId: "cmclient0000000000000000a",
  assetId: "cmasset00000000000000000a",
  mimeType: "image/png",
});
const BYTES = "png bytes written before the move to R2";

/** A file at `key` in the app's STORAGE_LOCAL_DIR, as the local driver left it. */
async function leaveOnDisk(t: TestApp, key: string): Promise<void> {
  const file = path.join(t.storageDir, key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, BYTES);
}

describe("GET /files/* with STORAGE_DRIVER=r2 and SERVE_LOCAL_FILES", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await buildTestApp({ env: { ...R2, SERVE_LOCAL_FILES: "true" } });
    await leaveOnDisk(t, KEY);
  });

  afterAll(() => t.close());

  it("still serves a file stored on the disk before the move", async () => {
    const response = await t.app.inject({ method: "GET", url: `/files/${KEY}` });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("image/png");
    expect(response.body).toBe(BYTES);
  });

  it("stores new files in R2, not on the disk", () => {
    expect(t.deps.storage.driver).toBe("r2");
  });
});

describe("GET /files/* with STORAGE_DRIVER=r2 alone", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await buildTestApp({ env: { ...R2 } });
    await leaveOnDisk(t, KEY);
  });

  afterAll(() => t.close());

  it("serves nothing from the disk: the bucket's domain serves every key", async () => {
    const response = await t.app.inject({ method: "GET", url: `/files/${KEY}` });
    expect(response.statusCode).toBe(404);
  });
});
