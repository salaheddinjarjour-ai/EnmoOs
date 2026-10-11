import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { UPLOAD_DEFAULT_MAX_BYTES } from "@enmo/shared";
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

/**
 * Runs `use` with the stored object on local disk: in place for the local driver, else downloaded
 * from its public URL into a temporary file (streamed, never held in memory) that is removed
 * afterwards. Tools that parse uploaded media (ffmpeg) are only ever given a local path, never a
 * URL, so they cannot be made to fetch anything themselves.
 *
 * A download has a deadline (`timeoutMs`) and a size cap (`maxBytes`), so a stalled or oversized
 * response cannot hang a job or fill the scratch disk: it is a StorageCopyError (413 when too
 * large, never worth a retry; 504 when too slow) and the partial file is removed.
 */
export async function withLocalCopy<T>(
  storage: Storage,
  fetchImpl: typeof globalThis.fetch,
  key: string,
  use: (filePath: string) => Promise<T>,
  options: LocalCopyOptions = {},
): Promise<T> {
  assertStorageKey(key);
  if (storage instanceof LocalStorage) return use(storage.localPath(key));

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
    let response: Response;
    try {
      response = await fetchImpl(storage.publicUrl(key), { signal: deadline.signal });
    } catch (error) {
      throw deadline.signal.aborted ? tooSlow() : error;
    }
    if (!response.ok || !response.body) {
      throw new StorageCopyError(
        `The stored file could not be fetched (${response.status})`,
        response.status,
      );
    }
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body.cancel().catch(() => undefined);
      throw tooLarge();
    }
    await mkdir(dir, { recursive: true });
    try {
      await pipeline(
        Readable.fromWeb(response.body),
        async function* (chunks: AsyncIterable<Buffer>) {
          let seen = 0;
          for await (const chunk of chunks) {
            seen += chunk.length;
            if (seen > maxBytes) throw new CopyTooLarge();
            yield chunk;
          }
        },
        createWriteStream(filePath),
        { signal: deadline.signal },
      );
    } catch (error) {
      if (error instanceof CopyTooLarge) throw tooLarge();
      throw deadline.signal.aborted ? tooSlow() : error;
    }
    // The deadline is for the download; what `use` does (ffmpeg) has its own.
    clearTimeout(timer);
    return await use(filePath);
  } finally {
    clearTimeout(timer);
    await rm(filePath, { force: true });
  }
}
