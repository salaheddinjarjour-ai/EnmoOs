import { randomBytes } from "node:crypto";
import { type PutObjectCommand } from "@aws-sdk/client-s3";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  InvalidStorageKeyError,
  PRIVATE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  R2_CACHE_CONTROL,
  R2Storage,
  assetStorageKey,
  cacheControlForKey,
  isUploadKey,
  uploadStorageKey,
} from "../src";

/*
 * Uploads are a client's raw footage, voice notes and brand files, kept in the private space and
 * read through the API. Where a storage has no private space (R2 without R2_PRIVATE_BUCKET) the key
 * is the only thing that keeps them private, so it has to be unguessable (128 random bits) and no
 * cache may keep a copy.
 */

describe("uploadStorageKey", () => {
  it("carries 128 random bits, new for every key, besides the ids", () => {
    const input = { clientId: "c1", uploadId: "u1", mimeType: "video/mp4" };
    const first = uploadStorageKey(input);
    expect(first).toMatch(/^clients\/c1\/uploads\/u1-[0-9a-f]{32}\.mp4$/);
    const second = uploadStorageKey(input);
    expect(second).not.toBe(first);
    const randoms = new Set(
      Array.from({ length: 200 }, () => /-([0-9a-f]{32})\./.exec(uploadStorageKey(input))![1]),
    );
    expect(randoms.size).toBe(200);
  });

  it("takes the random part from the caller when told to, and refuses one that is not 128 bits of hex", () => {
    const random = randomBytes(16).toString("hex");
    expect(
      uploadStorageKey({ clientId: "c1", uploadId: "u1", mimeType: "audio/webm", random }),
    ).toBe(`clients/c1/uploads/u1-${random}.weba`);
    for (const bad of ["", "abc", "../".repeat(11), "g".repeat(32), "a".repeat(31)]) {
      expect(() =>
        uploadStorageKey({ clientId: "c1", uploadId: "u1", mimeType: "audio/webm", random: bad }),
      ).toThrow(InvalidStorageKeyError);
    }
  });
});

describe("what is private", () => {
  it("tells an upload's key from an asset's", () => {
    expect(isUploadKey("clients/c1/uploads/u1-abc.mp4")).toBe(true);
    expect(isUploadKey("clients/c1/uploads/u1.mp4")).toBe(true);
    expect(isUploadKey("clients/c1/assets/a1.png")).toBe(false);
    expect(isUploadKey("clients/c1/clips/k1-1.mp4")).toBe(false);
    expect(isUploadKey("clients/uploads/x.mp4")).toBe(false);
    expect(isUploadKey("clients/c1/assets/uploads/x.png")).toBe(false);
  });

  it("serves uploads private and uncached, and everything else as before", () => {
    expect(PRIVATE_CACHE_CONTROL).toBe("private, no-store");
    expect(cacheControlForKey("clients/c1/uploads/u1-abc.mp4")).toBe("private, no-store");
    expect(cacheControlForKey("clients/c1/assets/a1.png")).toBe(PUBLIC_CACHE_CONTROL);
    expect(PUBLIC_CACHE_CONTROL).toBe("public, max-age=31536000, immutable");
    expect(R2_CACHE_CONTROL).toBe(PUBLIC_CACHE_CONTROL);
    const asset = assetStorageKey({ clientId: "c1", assetId: "a1", mimeType: "image/png" });
    expect(cacheControlForKey(asset)).toBe(PUBLIC_CACHE_CONTROL);
  });
});

describe("R2Storage and the cache header of an upload", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "enmo-upload-keys-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("stores an upload private and no-store, put and putFile alike, and an asset public and immutable", async () => {
    const puts: Record<string, string | undefined> = {};
    const client = {
      send: (command: PutObjectCommand) => {
        puts[command.input.Key!] = command.input.CacheControl;
        return Promise.resolve({ $metadata: {} });
      },
    };
    const storage = new R2Storage({
      accountId: "a",
      accessKeyId: "k",
      secretAccessKey: "s",
      bucket: "b",
      endpoint: null,
      publicBaseUrl: "https://assets.example",
      client,
    });
    const file = path.join(dir, "f.bin");
    await writeFile(file, "bytes");

    const upload = "clients/c1/uploads/u1-0123456789abcdef0123456789abcdef.mp4";
    await storage.put(upload.replace(".mp4", "-a.mp4"), new Uint8Array([1]), "video/mp4");
    await storage.putFile(upload, file, "video/mp4");
    await storage.put("clients/c1/assets/a1.png", new Uint8Array([1]), "image/png");
    await storage.putFile("clients/c1/assets/a2.png", file, "image/png");

    expect(puts).toEqual({
      [upload.replace(".mp4", "-a.mp4")]: "private, no-store",
      [upload]: "private, no-store",
      "clients/c1/assets/a1.png": "public, max-age=31536000, immutable",
      "clients/c1/assets/a2.png": "public, max-age=31536000, immutable",
    });
  });
});
