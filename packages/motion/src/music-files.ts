import { createRequire } from "node:module";
import path from "node:path";
import { MUSIC_BEDS, type MusicBedId } from "@enmo/shared";

/*
 * Where the music beds are on disk (`@enmo/motion/music`, Node only): packages/motion/music holds
 * the files scripts/make-music.ts wrote, one per entry of MUSIC_BEDS. The API's RemotionAssembler
 * copies the bed a design names into its scratch directory and serves it to the browser beside the
 * clips; the bundle (bundle.ts) copies the whole directory into its public directory, so the Studio
 * and a render script reach them as staticFile("music/<file>"). The directory is resolved through
 * the package's own name, as @enmo/providers resolves the bundle: in apps/api's tsup bundle
 * import.meta.url is dist/*.js, and @enmo/motion still resolves.
 */

let resolvedMusicDir: string | undefined;

/** packages/motion/music, wherever the package is installed. */
export function musicDir(): string {
  resolvedMusicDir ??= path.join(
    path.dirname(createRequire(import.meta.url).resolve("@enmo/motion/package.json")),
    "music",
  );
  return resolvedMusicDir;
}

/** The bed's file on disk. */
export function musicBedPath(id: MusicBedId): string {
  return path.join(musicDir(), MUSIC_BEDS[id].file);
}

/** The directory's name under the package (and under the bundle's public directory). */
export const MUSIC_DIR_NAME = "music";
