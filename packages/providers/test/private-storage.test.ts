import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import {
  type DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3ServiceException,
  type GetObjectCommandOutput,
} from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  LocalStorage,
  ObjectRangeError,
  R2Storage,
  deleteFootage,
  openFootage,
  putFootageFile,
  statFootage,
  uploadStorageKey,
  type R2Client,
  type Storage,
} from "../src";

/*
 * The private space (footage): a client's recordings and the clips cut from them. No public URL,
 * read only through Storage, with byte ranges; the local driver keeps it where /files cannot reach,
 * R2 keeps it in a second bucket.
 */

const KEY = uploadStorageKey({
  clientId: "c1",
  uploadId: "u1",
  mimeType: "video/mp4",
  random: "0123456789abcdef0123456789abcdef",
});
const DIGITS = Buffer.from("0123456789".repeat(30)); // 300 bytes

async function read(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

let sandbox: string;
let source: string;

beforeEach(async () => {
  sandbox = await mkdtemp(path.join(tmpdir(), "enmo-private-storage-"));
  source = path.join(sandbox, "in.bin");
  await writeFile(source, DIGITS);
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

describe("LocalStorage, private space", () => {
  const make = () =>
    new LocalStorage({ dir: path.join(sandbox, "assets"), publicBaseUrl: "http://x/files" });

  it("writes a private object where the public space cannot see it, and leaves no temp file", async () => {
    const storage = make();
    expect(storage.hasPrivateSpace).toBe(true);
    await storage.putPrivateFile(KEY, source, "video/mp4");

    expect(await storage.statObject("private", KEY)).toEqual({
      size: DIGITS.length,
      contentType: "video/mp4",
    });
    // The public space has nothing under that key: not by exists/get/stat/open, not on disk.
    expect(await storage.exists(KEY)).toBe(false);
    expect(await storage.get(KEY)).toBeNull();
    expect(await storage.statObject("public", KEY)).toBeNull();
    expect(await storage.openObject("public", KEY)).toBeNull();
    expect(storage.localPrivatePath(KEY).startsWith(path.join(storage.root, ".private"))).toBe(
      true,
    );
    expect(await readFile(storage.localPrivatePath(KEY))).toEqual(DIGITS);
    expect(await readdir(path.dirname(storage.localPrivatePath(KEY)))).toEqual([
      path.basename(KEY),
    ]);
    expect(await readdir(path.join(storage.root, "clients")).catch(() => [])).toEqual([]);
  });

  it("opens the whole object, or a range of it, as a stream", async () => {
    const storage = make();
    await storage.putPrivateFile(KEY, source, "video/mp4");

    const whole = await storage.openObject("private", KEY);
    expect(whole).toMatchObject({ size: 300, start: 0, end: 299, contentType: "video/mp4" });
    expect(await read(whole!.body)).toEqual(DIGITS);

    const head = await storage.openObject("private", KEY, { start: 0, end: 99 });
    expect(head).toMatchObject({ size: 300, start: 0, end: 99 });
    expect(await read(head!.body)).toEqual(DIGITS.subarray(0, 100));

    const middle = await storage.openObject("private", KEY, { start: 5, end: 7 });
    expect((await read(middle!.body)).toString()).toBe("567");

    // An end past the object's is cut to it.
    const tail = await storage.openObject("private", KEY, { start: 250, end: 10_000 });
    expect(tail).toMatchObject({ start: 250, end: 299 });
    expect(await read(tail!.body)).toEqual(DIGITS.subarray(250));
  });

  it("refuses a range that starts past the end, and answers null for a missing object", async () => {
    const storage = make();
    await storage.putPrivateFile(KEY, source, "video/mp4");
    await expect(storage.openObject("private", KEY, { start: 300, end: 400 })).rejects.toThrow(
      ObjectRangeError,
    );
    await expect(storage.openObject("private", KEY, { start: 9, end: 3 })).rejects.toThrow(
      ObjectRangeError,
    );
    expect(await storage.openObject("private", "clients/c1/uploads/nope.mp4")).toBeNull();
    expect(await storage.statObject("private", "clients/c1/uploads/nope.mp4")).toBeNull();
    // A directory is no object.
    expect(await storage.statObject("private", "clients/c1")).toBeNull();
  });

  it("opens an empty object as an empty stream", async () => {
    const storage = make();
    const empty = path.join(sandbox, "empty.bin");
    await writeFile(empty, "");
    await storage.putPrivateFile(KEY, empty, "video/mp4");
    const opened = await storage.openObject("private", KEY);
    expect(opened).toMatchObject({ size: 0 });
    expect((await read(opened!.body)).length).toBe(0);
  });

  it("deletes a private object, and deleting a missing one is fine", async () => {
    const storage = make();
    await storage.putPrivateFile(KEY, source, "video/mp4");
    await storage.deletePrivate(KEY);
    expect(await storage.statObject("private", KEY)).toBeNull();
    await expect(storage.deletePrivate(KEY)).resolves.toBeUndefined();
  });

  it("refuses a key that is not a storage key, and leaves nothing when the source is missing", async () => {
    const storage = make();
    await expect(storage.putPrivateFile("../escape.mp4", source, "video/mp4")).rejects.toThrow(
      /Invalid storage key/,
    );
    await expect(
      storage.putPrivateFile(KEY, path.join(sandbox, "missing"), "video/mp4"),
    ).rejects.toThrow();
    expect(await storage.statObject("private", KEY)).toBeNull();
    expect(await readdir(path.dirname(storage.localPrivatePath(KEY)))).toEqual([]);
    await expect(storage.openObject("private", "../x.mp4")).rejects.toThrow(/Invalid storage key/);
  });

  it("streams a larger object in pieces, not as one buffer", async () => {
    const storage = make();
    const big = path.join(sandbox, "big.bin");
    await writeFile(big, Buffer.alloc(1024 * 1024, 7));
    await storage.putPrivateFile(KEY, big, "video/mp4");
    const opened = await storage.openObject("private", KEY);
    let chunks = 0;
    let largest = 0;
    for await (const chunk of opened!.body) {
      chunks += 1;
      largest = Math.max(largest, (chunk as Buffer).length);
    }
    expect(chunks).toBeGreaterThan(1);
    expect(largest).toBeLessThanOrEqual(64 * 1024);
  });
});

/* ── R2: a second bucket ── */

const CREDENTIALS = {
  accountId: "acct123",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "not-a-real-secret",
  bucket: "enmo-assets",
  endpoint: null,
};

type Command = PutObjectCommand | GetObjectCommand | HeadObjectCommand | DeleteObjectCommand;

/** In-memory buckets behind the R2Client interface, with byte ranges like S3's. */
function fakeS3() {
  const objects = new Map<string, { body: Buffer; contentType: string | undefined }>();
  const commands: Command[] = [];
  const missing = (Error: typeof NoSuchKey | typeof NotFound) =>
    new Error({ message: "missing", $metadata: { httpStatusCode: 404 } });

  const send = async (command: Command): Promise<unknown> => {
    commands.push(command);
    const id = `${command.input.Bucket}/${command.input.Key}`;
    if (command instanceof PutObjectCommand) {
      const body = command.input.Body as Readable | Uint8Array;
      objects.set(id, {
        body: body instanceof Readable ? await read(body) : Buffer.from(body),
        contentType: command.input.ContentType,
      });
      return { $metadata: {} };
    }
    const object = objects.get(id);
    if (command instanceof HeadObjectCommand) {
      if (!object) throw missing(NotFound);
      return { $metadata: {}, ContentLength: object.body.length, ContentType: object.contentType };
    }
    if (command instanceof GetObjectCommand) {
      if (!object) throw missing(NoSuchKey);
      const total = object.body.length;
      const asked = /^bytes=(\d+)-(\d+)$/.exec(command.input.Range ?? "");
      if (asked && Number(asked[1]) >= total) {
        throw new S3ServiceException({
          name: "InvalidRange",
          $fault: "client",
          $metadata: { httpStatusCode: 416 },
          message: "The requested range is not satisfiable",
        });
      }
      const start = asked ? Number(asked[1]) : 0;
      const end = asked ? Math.min(Number(asked[2]), total - 1) : total - 1;
      const slice = object.body.subarray(start, end + 1);
      return {
        $metadata: {},
        ContentType: object.contentType,
        ContentLength: slice.length,
        ...(asked ? { ContentRange: `bytes ${start}-${end}/${total}` } : {}),
        Body: Readable.from([slice]) as unknown as GetObjectCommandOutput["Body"],
      };
    }
    objects.delete(id);
    return { $metadata: {} };
  };
  return { client: { send } as unknown as R2Client, objects, commands };
}

const r2 = (client: R2Client, privateBucket: string | null = "enmo-private") =>
  new R2Storage({
    ...CREDENTIALS,
    privateBucket,
    publicBaseUrl: "https://assets.enmo.marketing",
    client,
  });

describe("R2Storage, private bucket", () => {
  it("writes to the private bucket as a stream, 'private, no-store', with no public URL", async () => {
    const s3 = fakeS3();
    const storage = r2(s3.client);
    expect(storage.hasPrivateSpace).toBe(true);
    await expect(storage.putPrivateFile(KEY, source, "video/mp4")).resolves.toBeUndefined();

    const [put] = s3.commands;
    expect(put).toBeInstanceOf(PutObjectCommand);
    expect(put!.input).toMatchObject({
      Bucket: "enmo-private",
      Key: KEY,
      ContentType: "video/mp4",
      ContentLength: DIGITS.length,
      CacheControl: "private, no-store",
    });
    expect((put!.input as { Body: unknown }).Body).toBeInstanceOf(Readable);
    // Nothing went to the public bucket.
    expect([...s3.objects.keys()]).toEqual([`enmo-private/${KEY}`]);
    expect(await storage.statObject("public", KEY)).toBeNull();
  });

  it("stats, opens (whole or ranged) and deletes from the private bucket", async () => {
    const s3 = fakeS3();
    const storage = r2(s3.client);
    await storage.putPrivateFile(KEY, source, "video/mp4");

    expect(await storage.statObject("private", KEY)).toEqual({
      size: 300,
      contentType: "video/mp4",
    });

    const whole = await storage.openObject("private", KEY);
    expect(whole).toMatchObject({ size: 300, start: 0, end: 299, contentType: "video/mp4" });
    expect(await read(whole!.body)).toEqual(DIGITS);

    const part = await storage.openObject("private", KEY, { start: 100, end: 199 });
    expect(part).toMatchObject({ size: 300, start: 100, end: 199 });
    expect(await read(part!.body)).toEqual(DIGITS.subarray(100, 200));
    const get = s3.commands.filter((c) => c instanceof GetObjectCommand).at(-1)!;
    expect(get.input).toMatchObject({ Bucket: "enmo-private", Key: KEY, Range: "bytes=100-199" });

    // An end past the object's is cut by the bucket, and the answer says what was served.
    const tail = await storage.openObject("private", KEY, { start: 290, end: 5000 });
    expect(tail).toMatchObject({ size: 300, start: 290, end: 299 });

    await expect(storage.openObject("private", KEY, { start: 400, end: 500 })).rejects.toThrow(
      ObjectRangeError,
    );
    expect(await storage.openObject("private", "clients/c1/uploads/nope.mp4")).toBeNull();

    await storage.deletePrivate(KEY);
    expect(await storage.statObject("private", KEY)).toBeNull();
    await expect(storage.deletePrivate(KEY)).resolves.toBeUndefined();
  });

  it("reads the public bucket for the public space (older uploads)", async () => {
    const s3 = fakeS3();
    const storage = r2(s3.client);
    await storage.putFile(KEY, source, "video/mp4");
    expect([...s3.objects.keys()]).toEqual([`enmo-assets/${KEY}`]);
    expect(await storage.statObject("private", KEY)).toBeNull();
    const old = await storage.openObject("public", KEY, { start: 0, end: 9 });
    expect((await read(old!.body)).toString()).toBe("0123456789");
  });

  it("without R2_PRIVATE_BUCKET there is no private space: reads find nothing, writes say why", async () => {
    const s3 = fakeS3();
    const storage = r2(s3.client, null);
    expect(storage.hasPrivateSpace).toBe(false);
    expect(await storage.statObject("private", KEY)).toBeNull();
    expect(await storage.openObject("private", KEY)).toBeNull();
    await expect(storage.deletePrivate(KEY)).resolves.toBeUndefined();
    await expect(storage.putPrivateFile(KEY, source, "video/mp4")).rejects.toThrow(
      /R2_PRIVATE_BUCKET/,
    );
    expect(s3.commands).toEqual([]);
  });
});

/* ── where footage goes, and is found ── */

describe("footage helpers", () => {
  it("write to the private space when there is one", async () => {
    const s3 = fakeS3();
    const storage = r2(s3.client);
    expect(await putFootageFile(storage, KEY, source, "video/mp4")).toEqual({
      space: "private",
      url: null,
    });
    expect([...s3.objects.keys()]).toEqual([`enmo-private/${KEY}`]);
    expect(await statFootage(storage, KEY)).toEqual({
      space: "private",
      size: 300,
      contentType: "video/mp4",
    });
  });

  it("fall back to the public bucket when R2 has no private one, and still find it", async () => {
    const s3 = fakeS3();
    const storage = r2(s3.client, null);
    expect(await putFootageFile(storage, KEY, source, "video/mp4")).toEqual({
      space: "public",
      url: `https://assets.enmo.marketing/${KEY}`,
    });
    // "private, no-store": the upload key is footage even in the public bucket.
    const [put] = s3.commands;
    expect(put!.input).toMatchObject({ Bucket: "enmo-assets", CacheControl: "private, no-store" });
    const opened = await openFootage(storage, KEY, { start: 0, end: 4 });
    expect(opened).toMatchObject({ space: "public", size: 300 });
    expect((await read(opened!.body)).toString()).toBe("01234");
  });

  it("prefer the private copy, find an older public one, and remove from both", async () => {
    const dir = path.join(sandbox, "assets");
    const storage: Storage = new LocalStorage({ dir, publicBaseUrl: "http://x/files" });
    await storage.put(KEY, Buffer.from("old public bytes"), "video/mp4");
    expect(await statFootage(storage, KEY)).toMatchObject({ space: "public", size: 16 });

    await putFootageFile(storage, KEY, source, "video/mp4");
    expect(await statFootage(storage, KEY)).toMatchObject({ space: "private", size: 300 });
    expect((await openFootage(storage, KEY))?.space).toBe("private");

    await deleteFootage(storage, KEY);
    expect(await statFootage(storage, KEY)).toBeNull();
    expect(await openFootage(storage, KEY)).toBeNull();
    expect((await stat(dir)).isDirectory()).toBe(true);
  });
});
