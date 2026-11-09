import { randomBytes } from "node:crypto";

/*
 * Storage keys: relative, slash-separated paths whose segments start with a letter or digit. That
 * rules out absolute paths, empty segments and "." / ".." (so a key can never leave the local
 * storage root, even when it arrives in a /files/* URL) and keeps every key a plain S3 key.
 */

export const STORAGE_KEY_MAX_LENGTH = 512;

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export class InvalidStorageKeyError extends Error {
  override readonly name = "InvalidStorageKeyError";

  constructor(readonly key: string) {
    super(`Invalid storage key: ${JSON.stringify(key.slice(0, 80))}`);
  }
}

export function isValidStorageKey(key: string): boolean {
  if (key.length === 0 || key.length > STORAGE_KEY_MAX_LENGTH) return false;
  return key.split("/").every((segment) => SEGMENT.test(segment));
}

/** Returns the key, or throws InvalidStorageKeyError. */
export function assertStorageKey(key: string): string {
  if (!isValidStorageKey(key)) throw new InvalidStorageKeyError(key);
  return key;
}

const EXTENSION_BY_MIME_TYPE: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-matroska": "mkv",
  // Uploads (unit B). Where two types share an extension the later one is what a key reads back as.
  "audio/x-m4a": "m4a",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/x-wav": "wav",
  "audio/wav": "wav",
  // .webm stays video/webm, so a recorded voice note gets its own extension.
  "audio/webm": "weba",
  "audio/flac": "flac",
  "application/pdf": "pdf",
  // Documents the onboarding readers understand (roadmap item 2).
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "text/csv": "csv",
  "text/plain": "txt",
  "text/markdown": "md",
};

const MIME_TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(EXTENSION_BY_MIME_TYPE).map(([mime, ext]) => [ext, mime])),
  jpeg: "image/jpeg",
};

/** "image/png; charset=binary" → "png"; unknown types → "bin". */
export function extensionForMimeType(mimeType: string): string {
  const essence = mimeType.split(";")[0]!.trim().toLowerCase();
  return EXTENSION_BY_MIME_TYPE[essence] ?? "bin";
}

/** The content type a key's extension implies; application/octet-stream when unknown. */
export function mimeTypeForKey(key: string): string {
  const dot = key.lastIndexOf(".");
  const extension = dot === -1 ? "" : key.slice(dot + 1).toLowerCase();
  return MIME_TYPE_BY_EXTENSION[extension] ?? "application/octet-stream";
}

/**
 * Where an asset's file lives: `clients/<clientId>/assets/<assetId>.<ext>`, or
 * `…/<assetId>-poster.<ext>` for a video's poster frame. One key per Asset row: a regenerate is a
 * new row, so a URL never changes content under a cache.
 */
export function assetStorageKey(input: {
  clientId: string;
  assetId: string;
  mimeType: string;
  poster?: boolean;
}): string {
  const name = input.poster ? `${input.assetId}-poster` : input.assetId;
  return assertStorageKey(
    `clients/${input.clientId}/assets/${name}.${extensionForMimeType(input.mimeType)}`,
  );
}

/**
 * Where an upload's file lives: `clients/<clientId>/uploads/<uploadId>-<128 random bits as hex>.<ext>`.
 * The extension comes from the allow-listed type, never from the file name the uploader sent.
 *
 * Uploads are a client's raw footage and voice notes, so they are written to the private space
 * (putFootageFile) and read only through Storage and the API (GET /v1/uploads/:id/file): they have
 * no public URL at all. The random segment still matters in one case: an R2 storage with no
 * R2_PRIVATE_BUCKET keeps them in the public bucket, where this unguessable key (a cuid is not 128
 * random bits) is the only credential, and they are stored "private, no-store" (cacheControlForKey).
 * GET /v1/capabilities says so (storage.footagePrivate), and so does the Footage shelf.
 */
export function uploadStorageKey(input: {
  clientId: string;
  uploadId: string;
  mimeType: string;
  /** 32 lowercase hex characters; made from randomBytes(16) unless a test pins it. */
  random?: string;
}): string {
  const random = input.random ?? randomBytes(16).toString("hex");
  if (!/^[0-9a-f]{32}$/.test(random)) throw new InvalidStorageKeyError(random);
  return assertStorageKey(
    `clients/${input.clientId}/uploads/${input.uploadId}-${random}.${extensionForMimeType(input.mimeType)}`,
  );
}

/**
 * Where a draft brought in from the Design workspace lives until it is used or discarded:
 * `clients/<clientId>/design/<artifactId>-<128 random bits as hex>.<ext>`. Private like footage
 * (written with putFootageFile, read through the API only), and for the same reason it carries
 * random bits: on an R2 storage with no private bucket the key is the only credential.
 */
export function designDraftStorageKey(input: {
  clientId: string;
  artifactId: string;
  mimeType: string;
  /** 32 lowercase hex characters; made from randomBytes(16) unless a test pins it. */
  random?: string;
}): string {
  const random = input.random ?? randomBytes(16).toString("hex");
  if (!/^[0-9a-f]{32}$/.test(random)) throw new InvalidStorageKeyError(random);
  return assertStorageKey(
    `clients/${input.clientId}/design/${input.artifactId}-${random}.${extensionForMimeType(input.mimeType)}`,
  );
}

/** `clients/<clientId>/uploads/…`: a client's own uploads, as opposed to assets made for publishing. */
export function isUploadKey(key: string): boolean {
  const segments = key.split("/");
  return segments.length >= 4 && segments[0] === "clients" && segments[2] === "uploads";
}

/**
 * `clients/<clientId>/uploads/…`, `…/clips/…` or `…/design/…`: a client's footage (recordings,
 * and the clips cut from them) or a draft brought in from Design, all private, as opposed to
 * assets made for publishing.
 */
export function isFootageKey(key: string): boolean {
  const segments = key.split("/");
  return (
    segments.length >= 4 &&
    segments[0] === "clients" &&
    (segments[2] === "uploads" || segments[2] === "clips" || segments[2] === "design")
  );
}

/** Publishable assets: immutable per key, so the CDN and browsers may keep them for good. */
export const PUBLIC_CACHE_CONTROL = "public, max-age=31536000, immutable";
/** Footage: private files must not be kept by any shared cache or left on a disk. */
export const PRIVATE_CACHE_CONTROL = "private, no-store";

/** The Cache-Control a stored object is served with: private and uncached for footage. */
export function cacheControlForKey(key: string): string {
  return isFootageKey(key) ? PRIVATE_CACHE_CONTROL : PUBLIC_CACHE_CONTROL;
}
