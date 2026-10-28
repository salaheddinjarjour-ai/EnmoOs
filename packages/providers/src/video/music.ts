import { readFile } from "node:fs/promises";
import path from "node:path";
import { musicDir as motionMusicDir } from "@enmo/motion/music";
import { MUSIC_BEDS, type MusicBedId } from "@enmo/shared";
import { assertStorageKey } from "../storage/keys";
import type { Storage } from "../storage/types";

/*
 * The music beds (ADR-0005) as files: ENMO's own, written by packages/motion/scripts/make-music.ts
 * into packages/motion/music, one per MUSIC_BEDS entry (`@enmo/motion/music` says where that is,
 * from TypeScript source and from the API's tsup bundle alike). The Remotion engine copies the bed
 * a design names into its scratch directory and serves it to the browser like a clip; the API
 * copies it into Storage once (ensureMusicBedStored) so the web Player can play the same bed over
 * its live preview. Tests point both at a directory of their own through `musicDir`.
 */

/** Where a bed's copy lives in Storage: motion/music/<id>.m4a (one object per bed, immutable). */
export const MUSIC_STORAGE_PREFIX = "motion/music";
export const MUSIC_CONTENT_TYPE = "audio/mp4";

/** Where the beds are: `musicDir` when given, else packages/motion/music. */
export function musicDir(override?: string | null): string {
  return override ?? motionMusicDir();
}

/** The absolute path of a bed's file (which may not exist on a machine without the beds). */
export function musicBedFile(bed: MusicBedId, dir?: string | null): string {
  return path.join(musicDir(dir), MUSIC_BEDS[bed].file);
}

/** The Storage key of a bed's copy. */
export function musicBedKey(bed: MusicBedId): string {
  return assertStorageKey(`${MUSIC_STORAGE_PREFIX}/${MUSIC_BEDS[bed].file}`);
}

/**
 * Puts the bed in Storage unless it is there already, and returns where it is. Throws when the
 * bed's file is missing or Storage refuses; callers that only lose the web preview's sound on a
 * failure catch and log.
 */
export async function ensureMusicBedStored(
  storage: Storage,
  bed: MusicBedId,
  options: { musicDir?: string | null } = {},
): Promise<{ key: string; url: string }> {
  const key = musicBedKey(bed);
  if (await storage.exists(key)) return { key, url: storage.publicUrl(key) };
  const bytes = await readFile(musicBedFile(bed, options.musicDir));
  const { url } = await storage.put(key, bytes, MUSIC_CONTENT_TYPE);
  return { key, url };
}
