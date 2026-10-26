import { assertStorageKey } from "./keys";
import type { ByteRange, ObjectInfo, ObjectStream, Storage, StorageSpace } from "./types";

/*
 * Footage: a client's recordings (uploads) and the clips cut from them. These are private files:
 * written to the private space when the storage has one, read only through Storage (the API serves
 * them to signed-in people; the transcription job and the clip cutter copy them to scratch).
 *
 * Two cases read from the public space instead, and both are named here so nothing else needs to
 * know about them:
 * - an R2 storage with no R2_PRIVATE_BUCKET still writes footage to the public bucket (under its
 *   128-bit random key, "private, no-store"), and GET /v1/capabilities says footage is not private;
 * - an upload or clip made before the private space existed lives in the public space.
 */

/** Where new footage went: its space, and its public URL when that was the public one. */
export interface FootageWrite {
  space: StorageSpace;
  url: string | null;
}

/** Streams a file into the private space; the public one only when there is no private space. */
export async function putFootageFile(
  storage: Storage,
  key: string,
  filePath: string,
  contentType: string,
): Promise<FootageWrite> {
  assertStorageKey(key);
  if (storage.hasPrivateSpace) {
    await storage.putPrivateFile(key, filePath, contentType);
    return { space: "private", url: null };
  }
  const { url } = await storage.putFile(key, filePath, contentType);
  return { space: "public", url };
}

const SPACES = ["private", "public"] as const;

/** The footage object's size and type, from the private space or else the public one. */
export async function statFootage(
  storage: Storage,
  key: string,
): Promise<(ObjectInfo & { space: StorageSpace }) | null> {
  assertStorageKey(key);
  for (const space of SPACES) {
    const info = await storage.statObject(space, key);
    if (info) return { ...info, space };
  }
  return null;
}

/** The footage object as a stream (optionally a byte range), private space first. */
export async function openFootage(
  storage: Storage,
  key: string,
  range?: ByteRange,
): Promise<(ObjectStream & { space: StorageSpace }) | null> {
  assertStorageKey(key);
  for (const space of SPACES) {
    const object = await storage.openObject(space, key, range);
    if (object) return { ...object, space };
  }
  return null;
}

/** Removes the footage object from both spaces (the row does not remember which it was in). */
export async function deleteFootage(storage: Storage, key: string): Promise<void> {
  assertStorageKey(key);
  await storage.deletePrivate(key);
  await storage.delete(key);
}
