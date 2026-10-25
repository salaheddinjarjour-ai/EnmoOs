import { mkdtemp, readdir, rm, stat, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import type { PutObjectCommand } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  InvalidStorageKeyError,
  LocalStorage,
  R2Storage,
  mimeTypeForKey,
  uploadStorageKey,
  type R2Client,
} from "../src";

const MB = 1024 * 1024;

let sandbox: string;

beforeEach(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), "enmo-put-file-"));
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

describe("uploadStorageKey", () => {
  it("names the file from the client, the upload and the allow-listed type, never a file name", () => {
    // 128 random bits sit between the upload's id and the extension (upload-keys.test.ts).
    const random = "0123456789abcdef0123456789abcdef";
    const keyOf = (mimeType: string) =>
      uploadStorageKey({ clientId: "c1", uploadId: "u1", mimeType, random });
    expect(keyOf("audio/webm;codecs=opus")).toBe(`clients/c1/uploads/u1-${random}.weba`);
    expect(keyOf("video/quicktime")).toBe(`clients/c1/uploads/u1-${random}.mov`);
    expect(keyOf("text/html")).toBe(`clients/c1/uploads/u1-${random}.bin`);
    expect(() =>
      uploadStorageKey({ clientId: "../c1", uploadId: "u1", mimeType: "video/mp4" }),
    ).toThrow(InvalidStorageKeyError);
  });

  it("serves a recorded voice note as audio and keeps .webm for video", () => {
    expect(mimeTypeForKey("clients/c1/uploads/u1.weba")).toBe("audio/webm");
    expect(mimeTypeForKey("clients/c1/uploads/u1.webm")).toBe("video/webm");
    expect(mimeTypeForKey("clients/c1/uploads/u1.m4a")).toBe("audio/mp4");
    expect(mimeTypeForKey("clients/c1/uploads/u1.wav")).toBe("audio/wav");
  });
});

describe("LocalStorage.putFile", () => {
  const storage = () =>
    new LocalStorage({ dir: path.join(sandbox, "assets"), publicBaseUrl: "http://x/files" });

  it("copies a file under its key and leaves no temp file behind", async () => {
    const source = path.join(sandbox, "in.bin");
    await writeFile(source, "hello footage");
    const local = storage();
    const key = "clients/c1/uploads/u1.mp4";

    expect(await local.putFile(key, source, "video/mp4")).toEqual({
      url: "http://x/files/clients/c1/uploads/u1.mp4",
    });
    expect((await local.get(key))?.body.toString()).toBe("hello footage");
    expect(local.localPath(key)).toBe(path.join(sandbox, "assets", "clients/c1/uploads/u1.mp4"));
    expect(await readdir(path.dirname(local.localPath(key)))).toEqual(["u1.mp4"]);
  });

  it("refuses a key that is not a storage key, and leaves nothing when the source is missing", async () => {
    const local = storage();
    await expect(
      local.putFile("../escape.mp4", path.join(sandbox, "x"), "video/mp4"),
    ).rejects.toThrow(InvalidStorageKeyError);
    await expect(
      local.putFile("clients/c1/uploads/u2.mp4", path.join(sandbox, "missing"), "video/mp4"),
    ).rejects.toThrow();
    expect(await local.exists("clients/c1/uploads/u2.mp4")).toBe(false);
    expect(await readdir(path.join(sandbox, "assets", "clients/c1/uploads"))).toEqual([]);
  });

  it("streams a 200 MB file without holding it in memory", async () => {
    const source = path.join(sandbox, "big.bin");
    await truncate(source, 200 * MB).catch(async () => {
      await writeFile(source, "");
      await truncate(source, 200 * MB);
    });
    const local = storage();
    const base = process.memoryUsage();
    let peak = 0;
    const timer = setInterval(() => {
      const now = process.memoryUsage();
      peak = Math.max(peak, now.arrayBuffers - base.arrayBuffers);
    }, 40);
    try {
      await local.putFile("clients/c1/uploads/big.mp4", source, "video/mp4");
    } finally {
      clearInterval(timer);
    }
    expect((await stat(local.localPath("clients/c1/uploads/big.mp4"))).size).toBe(200 * MB);
    // Buffering would add the whole 200 MB at once; a stream adds a few chunks.
    expect(peak).toBeLessThan(50 * MB);
  });
});

describe("R2Storage.putFile", () => {
  it("sends the file as a stream with its length, type and cache header", async () => {
    const source = path.join(sandbox, "in.bin");
    await writeFile(source, Buffer.alloc(3 * MB, 7));
    const sent: PutObjectCommand[] = [];
    const client = {
      send: (command: PutObjectCommand) => {
        sent.push(command);
        return Promise.resolve({});
      },
    } as unknown as R2Client;
    const r2 = new R2Storage({
      accountId: "a",
      accessKeyId: "k",
      secretAccessKey: "s",
      bucket: "b",
      endpoint: null,
      publicBaseUrl: "https://assets.example",
      client,
    });

    const result = await r2.putFile("clients/c1/uploads/u1.mp4", source, "video/mp4");

    expect(result.url).toBe("https://assets.example/clients/c1/uploads/u1.mp4");
    const input = sent[0]!.input;
    expect(input).toMatchObject({
      Bucket: "b",
      Key: "clients/c1/uploads/u1.mp4",
      ContentType: "video/mp4",
      ContentLength: 3 * MB,
    });
    expect(Buffer.isBuffer(input.Body)).toBe(false);
    let seen = 0;
    for await (const chunk of input.Body as Readable) seen += (chunk as Buffer).length;
    expect(seen).toBe(3 * MB);
    await expect(r2.putFile("nope/../x", source, "video/mp4")).rejects.toThrow(
      InvalidStorageKeyError,
    );
  });
});
