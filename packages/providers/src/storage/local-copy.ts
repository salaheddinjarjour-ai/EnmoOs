import { randomUUID } from "node:crypto";
import { mkdir, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { UPLOAD_DEFAULT_MAX_BYTES } from "@enmo/shared";
import { openFootage } from "./footage";
import { assertStorageKey } from "./keys";
import { LocalStorage } from "./local";
import type { Storage } from "./types";

/** The stored object could not be fetched to a local file; `status` is what the storage answered. */
export class StorageCopyError extends Error {
  override readonly name = "StorageCopyError";

  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }

  /** A busy or failing storage may answer next time; a missing object will not. */
  get retryable(): boolean {
    return this.status >= 500;
  }
}

/** How long one download may take: a 5 GB recording at a slow 5 MB/s still fits. */
export const LOCAL_COPY_TIMEOUT_MS = 30 * 60 * 1000;

export interface LocalCopyOptions {
  /** Where a downloaded copy goes (created if missing); the OS temp directory by default. */
  dir?: string;
  /** The largest object that is copied: the upload size cap by default (UPLOAD_MAX_BYTES). */
  maxBytes?: number;
  /** How long the download may take before it is given up: LOCAL_COPY_TIMEOUT_MS by default. */
  timeoutMs?: number;
}

class CopyTooLarge extends Error {}

function describeBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${bytes} bytes`;
}

function describeDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${Math.round(ms / 1000)} seconds`;
  return `${Math.round(ms / 60_000)} minutes`;
}

/** The status an S3-style client attached to a failure (404, 503, ...), if it did. */
function statusOf(error: unknown): number | null {
  const status = (error as { $metadata?: { httpStatusCode?: unknown } } | null)?.$metadata
    ?.httpStatusCode;
  return typeof status === "number" ? status : null;
}

/**
 * Settles with `promise`, or rejects as soon as `signal` aborts. A stream that arrives after the
 * abort is destroyed, so a late answer leaves nothing open.
 */
function untilAborted<T extends { body: Readable } | null>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Error("aborted"));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        if (signal.aborted) value?.body.destroy();
        else resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * Runs `use` with a footage object (a recording) on local disk: in place for the local driver,
 * else read through Storage (the private space, or the public one for older uploads) into a
 * temporary file, streamed and never held in memory, that is removed afterwards. Tools that parse
 * uploaded media (ffmpeg) are only ever given a local path, never a URL, so they cannot be made to
 * fetch anything themselves, and nothing here fetches the app's own files over HTTP.
 *
 * A copy has a deadline (`timeoutMs`) and a size cap (`maxBytes`), so a stalled or oversized
 * object cannot hang a job or fill the scratch disk: it is a StorageCopyError (413 when too large,
 * never worth a retry; 504 when too slow) and the partial file is removed.
 */
export async function withLocalCopy<T>(
  storage: Storage,
  key: string,
  use: (filePath: string) => Promise<T>,
  options: LocalCopyOptions = {},
): Promise<T> {
  assertStorageKey(key);
  if (storage instanceof LocalStorage) {
    const file = await storage.localFootagePath(key);
    if (file === null) throw new StorageCopyError("The stored file could not be found", 404);
    return use(file);
  }

  const maxBytes = options.maxBytes ?? UPLOAD_DEFAULT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? LOCAL_COPY_TIMEOUT_MS;
  const tooLarge = () =>
    new StorageCopyError(
      `The stored file is larger than the ${describeBytes(maxBytes)} limit`,
      413,
    );
  const tooSlow = () =>
    new StorageCopyError(
      `Fetching the stored file took longer than ${describeDuration(timeoutMs)}`,
      504,
    );

  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeoutMs);
  const dir = options.dir ?? path.join(tmpdir(), "enmo-local-copy");
  const filePath = path.join(dir, `${randomUUID()}-${path.basename(key)}`);
  try {
    let object;
    try {
      object = await untilAborted(openFootage(storage, key), deadline.signal);
    } catch (error) {
      if (deadline.signal.aborted) throw tooSlow();
      const status = statusOf(error);
      if (status === null) throw error;
      throw new StorageCopyError(`The stored file could not be fetched (${status})`, status);
    }
    if (object === null) {
      throw new StorageCopyError("The stored file could not be fetched (404)", 404);
    }
    if (object.size > maxBytes) {
      object.body.destroy();
      throw tooLarge();
    }
    await mkdir(dir, { recursive: true });
    // The file is opened before anything is piped into it. A write stream opens its file in the
    // background, so one destroyed early (a copy refused mid-stream) could still create the file
    // after the clean-up below had looked for it, and leave it behind.
    const handle = await open(filePath, "w");
    try {
      await pipeline(
        object.body,
        async function* (chunks: AsyncIterable<Buffer>) {
          let seen = 0;
          for await (const chunk of chunks) {
            seen += chunk.length;
            if (seen > maxBytes) throw new CopyTooLarge();
            yield chunk;
          }
        },
        handle.createWriteStream(),
        { signal: deadline.signal },
      );
    } catch (error) {
      // The stream closes the handle itself; closing again only matters if it never got that far.
      await handle.close().catch(() => undefined);
      if (error instanceof CopyTooLarge) throw tooLarge();
      throw deadline.signal.aborted ? tooSlow() : error;
    }
    // The deadline is for the copy; what `use` does (ffmpeg) has its own.
    clearTimeout(timer);
    return await use(filePath);
  } finally {
    clearTimeout(timer);
    await rm(filePath, { force: true });
  }
}
