import type { Readable } from "node:stream";
import type { StorageDriver } from "@enmo/shared";

/*
 * Where rendered files live (DESIGN §F): local disk served by the API at /files/* in dev and
 * tests, Cloudflare R2 behind https://assets.enmo.marketing in production (Render's disk is
 * ephemeral, and Meta and TikTok pull media from public URLs). Keys are relative slash-separated
 * paths checked by isValidStorageKey (./keys.ts); every method rejects any other key.
 *
 * Two spaces share the key format. The public space holds what Meta and TikTok must be able to
 * fetch and has a public URL for every object. The private space holds a client's recordings and
 * the clips cut from them: no URL at all, so the only way to read an object is through Storage
 * (and, for people, through the API behind a session). It is a directory the /files route cannot
 * reach (local) or a second bucket with no public domain (R2_PRIVATE_BUCKET).
 */

export type StorageSpace = "public" | "private";

/** An inclusive range of bytes, as in an HTTP `bytes=start-end`. */
export interface ByteRange {
  start: number;
  end: number;
}

export interface ObjectInfo {
  /** The whole object's size in bytes. */
  size: number;
  contentType: string;
}

export interface ObjectStream extends ObjectInfo {
  /** The bytes of `start` to `end`; the caller must consume or destroy it. */
  body: Readable;
  /** Which bytes `body` carries: the whole object (0 to size - 1) unless a range was asked for. */
  start: number;
  end: number;
}

/** A requested range lies beyond the object's end. */
export class ObjectRangeError extends Error {
  override readonly name = "ObjectRangeError";

  constructor(
    /** The object's size, when the storage said (R2's InvalidRange does not). */
    readonly size: number | null,
    range: ByteRange,
  ) {
    super(
      size === null
        ? `Bytes ${range.start}-${range.end} are outside the object`
        : `Bytes ${range.start}-${range.end} are outside an object of ${size} bytes`,
    );
  }
}

export interface StoredObject {
  body: Buffer;
  contentType: string;
}

export interface Storage {
  readonly driver: StorageDriver;
  /** Writes (or overwrites) the object and returns its public URL. */
  put(key: string, body: Uint8Array, contentType: string): Promise<{ url: string }>;
  /**
   * Streams the file at  into the object without reading it into memory, and returns its
   * public URL. For uploads, which can be gigabytes.
   */
  putFile(key: string, filePath: string, contentType: string): Promise<{ url: string }>;
  /** The object, or null when there is none under `key`. */
  get(key: string): Promise<StoredObject | null>;
  /** The URL the object is (or will be) served at; pure string work, no I/O. */
  publicUrl(key: string): string;
  /** Removes the object; removing a missing one is not an error. */
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;

  /**
   * Whether this storage has a private space. The local driver always does; R2 only with
   * R2_PRIVATE_BUCKET. Without one, footage falls back to the public space (see putFootageFile).
   */
  readonly hasPrivateSpace: boolean;
  /**
   * Streams the file at `filePath` into the private space, like putFile but with no public URL.
   * Throws when there is no private space.
   */
  putPrivateFile(key: string, filePath: string, contentType: string): Promise<void>;
  /** Removes the private object; removing a missing one (or having no private space) is fine. */
  deletePrivate(key: string): Promise<void>;
  /** The size and type of the object in `space`, or null when it isn't there. */
  statObject(space: StorageSpace, key: string): Promise<ObjectInfo | null>;
  /**
   * The object in `space` as a stream, optionally only the bytes of `range` (an end past the
   * object's is cut to it; a start past it throws ObjectRangeError). Null when it isn't there.
   * Never read into memory whole.
   */
  openObject(space: StorageSpace, key: string, range?: ByteRange): Promise<ObjectStream | null>;
}
