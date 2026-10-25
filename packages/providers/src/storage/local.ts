import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, open, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { assertStorageKey, mimeTypeForKey } from "./keys";
import {
  ObjectRangeError,
  type ByteRange,
  type ObjectInfo,
  type ObjectStream,
  type Storage,
  type StorageSpace,
  type StoredObject,
} from "./types";

/*
 * Local disk storage: files under `dir`, served by the API at /files/* (STORAGE_DRIVER=local, dev
 * and tests). Keys are validated before they touch the filesystem, so none can leave `dir`. Writes
 * go to a temporary file beside the target and are renamed into place, so a reader (or a crash)
 * never sees half a file. The disk keeps no content type: it follows from the key's extension,
 * which assetStorageKey derives from the type the file was stored with.
 *
 * The private space is a dot-directory inside `dir` (`.private` unless `privateDir` says
 * otherwise). A storage key's segments start with a letter or a digit, so no /files URL can name
 * anything inside it, and it travels with the disk (a durable STORAGE_LOCAL_DIR keeps it too).
 */

export interface LocalStorageOptions {
  /** STORAGE_LOCAL_DIR, resolved against the process's working directory. */
  dir: string;
  /** `${API_PUBLIC_URL}/files` unless PUBLIC_ASSET_BASE_URL overrides it. */
  publicBaseUrl: string;
  /** Where private objects go; `<dir>/.private` by default. Never served by /files. */
  privateDir?: string;
}

/** Filesystem errors that mean "there is no object under this key". */
const MISSING = new Set(["ENOENT", "ENOTDIR", "EISDIR"]);

/** The private space's directory inside STORAGE_LOCAL_DIR. */
export const LOCAL_PRIVATE_DIRNAME = ".private";

export class LocalStorage implements Storage {
  readonly driver = "local" as const;
  readonly hasPrivateSpace = true;
  readonly options: LocalStorageOptions;
  /** Absolute root; resolving is string work only, so construction still does no I/O. */
  readonly root: string;
  /** Absolute root of the private space. */
  readonly privateRoot: string;

  constructor(options: LocalStorageOptions) {
    this.options = options;
    this.root = path.resolve(options.dir);
    this.privateRoot = options.privateDir
      ? path.resolve(options.privateDir)
      : path.join(this.root, LOCAL_PRIVATE_DIRNAME);
  }

  async put(key: string, body: Uint8Array, _contentType: string): Promise<{ url: string }> {
    const file = this.#pathFor(key);
    await mkdir(path.dirname(file), { recursive: true });
    // Dot-prefixed, so a temp file can never be a valid key (and never be served).
    const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, body);
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
    return { url: this.publicUrl(key) };
  }

  async putFile(key: string, filePath: string, _contentType: string): Promise<{ url: string }> {
    await this.#copyInto(this.#pathFor(key), filePath);
    return { url: this.publicUrl(key) };
  }

  async putPrivateFile(key: string, filePath: string, _contentType: string): Promise<void> {
    await this.#copyInto(this.#pathFor(key, "private"), filePath);
  }

  /** Where the public object is on disk. */
  localPath(key: string): string {
    return this.#pathFor(key);
  }

  /** Where the private object is on disk (the transcription job and the clip cutter read here). */
  localPrivatePath(key: string): string {
    return this.#pathFor(key, "private");
  }

  /**
   * Where a footage object is on disk: its private file, else (an older upload, made before the
   * private space) its public one; null when it is in neither.
   */
  async localFootagePath(key: string): Promise<string | null> {
    for (const space of ["private", "public"] as const) {
      if (await this.#isFile(this.#pathFor(key, space))) return this.#pathFor(key, space);
    }
    return null;
  }

  async get(key: string): Promise<StoredObject | null> {
    const file = this.#pathFor(key);
    try {
      return { body: await readFile(file), contentType: mimeTypeForKey(key) };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  publicUrl(key: string): string {
    return `${this.options.publicBaseUrl.replace(/\/+$/, "")}/${assertStorageKey(key)}`;
  }

  async delete(key: string): Promise<void> {
    await unlinkIfThere(this.#pathFor(key));
  }

  async deletePrivate(key: string): Promise<void> {
    await unlinkIfThere(this.#pathFor(key, "private"));
  }

  async exists(key: string): Promise<boolean> {
    return this.#isFile(this.#pathFor(key));
  }

  async statObject(space: StorageSpace, key: string): Promise<ObjectInfo | null> {
    try {
      const info = await stat(this.#pathFor(key, space));
      return info.isFile() ? { size: info.size, contentType: mimeTypeForKey(key) } : null;
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async openObject(
    space: StorageSpace,
    key: string,
    range?: ByteRange,
  ): Promise<ObjectStream | null> {
    const file = this.#pathFor(key, space);
    let handle;
    try {
      handle = await open(file, "r");
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    try {
      // The size is read from the open file, so it is the one the stream below is cut from.
      const info = await handle.stat();
      if (!info.isFile()) {
        await handle.close();
        return null;
      }
      const contentType = mimeTypeForKey(key);
      const start = range?.start ?? 0;
      if (range && (range.start >= info.size || range.end < range.start)) {
        throw new ObjectRangeError(info.size, range);
      }
      const end = Math.min(range?.end ?? info.size - 1, info.size - 1);
      if (info.size === 0) {
        await handle.close();
        return { body: Readable.from([]), size: 0, contentType, start: 0, end: -1 };
      }
      return {
        body: handle.createReadStream({ start, end }),
        size: info.size,
        contentType,
        start,
        end,
      };
    } catch (error) {
      await handle.close().catch(() => undefined);
      throw error;
    }
  }

  async #copyInto(file: string, filePath: string): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
    try {
      await pipeline(createReadStream(filePath), createWriteStream(temp));
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  async #isFile(file: string): Promise<boolean> {
    try {
      return (await stat(file)).isFile();
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  }

  #pathFor(key: string, space: StorageSpace = "public"): string {
    const root = space === "private" ? this.privateRoot : this.root;
    const file = path.join(root, ...assertStorageKey(key).split("/"));
    // assertStorageKey already rules out traversal; this keeps the guarantee local to the join.
    const relative = path.relative(root, file);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`Storage key escapes the storage root: ${key}`);
    }
    return file;
  }
}

async function unlinkIfThere(file: string): Promise<void> {
  try {
    await unlink(file);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && MISSING.has(String(error.code));
}
