import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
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

export interface LocalCopyOptions {
  /** Where a downloaded copy goes (created if missing); the OS temp directory by default. */
  dir?: string;
}

/**
 * Runs `use` with the stored object on local disk: in place for the local driver, else downloaded
 * from its public URL into a temporary file (streamed, never held in memory) that is removed
 * afterwards. Tools that parse uploaded media (ffmpeg) are only ever given a local path, never a
 * URL, so they cannot be made to fetch anything themselves.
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

  const response = await fetchImpl(storage.publicUrl(key));
  if (!response.ok || !response.body) {
    throw new StorageCopyError(
      `The stored file could not be fetched (${response.status})`,
      response.status,
    );
  }
  const dir = options.dir ?? path.join(tmpdir(), "enmo-local-copy");
  await mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${randomUUID()}-${path.basename(key)}`);
  try {
    await pipeline(Readable.fromWeb(response.body), createWriteStream(filePath));
    return await use(filePath);
  } finally {
    await rm(filePath, { force: true });
  }
}
