import { cp, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { REEL_BUNDLE_DIR } from "./constants";
import { MUSIC_DIR_NAME, musicDir } from "./music-files";

/*
 * Builds the Remotion bundle once, at build time (`pnpm --filter @enmo/motion build`, part of
 * `turbo build` and so of Render's `build --filter=@enmo/api...`): webpack packs src/remotion.ts
 * into packages/motion/build with the brand fonts and the music beds as its public directory. The
 * API's RemotionAssembler renders from that directory as a static serve URL, so no webpack runs on
 * the request path. Node only.
 */

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The committed brand TTFs (with their OFL licences), served to the composition as staticFile(). */
export const BRAND_FONTS_DIR = path.resolve(PACKAGE_DIR, "../providers/fonts");

export const DEFAULT_BUNDLE_DIR = path.join(PACKAGE_DIR, REEL_BUNDLE_DIR);

export interface BundleReelOptions {
  /** Where the bundle goes; packages/motion/build by default. Replaced whole. */
  outDir?: string;
  onProgress?: (percent: number) => void;
}

/**
 * The bundle's public directory, assembled in a temporary directory: the brand fonts at its root
 * (staticFile("Tajawal-Black.ttf")) and the music beds under music/ (staticFile("music/pulse.m4a")).
 * The caller removes it once the bundle is written.
 */
export async function assemblePublicDir(): Promise<string> {
  const fonts = await stat(BRAND_FONTS_DIR).catch(() => null);
  if (!fonts?.isDirectory()) throw new Error(`The brand fonts are missing: ${BRAND_FONTS_DIR}`);
  const dir = await mkdtemp(path.join(tmpdir(), "enmo-motion-public-"));
  await cp(BRAND_FONTS_DIR, dir, { recursive: true });
  const music = await stat(musicDir()).catch(() => null);
  if (music?.isDirectory()) {
    await cp(musicDir(), path.join(dir, MUSIC_DIR_NAME), { recursive: true });
  }
  return dir;
}

/** Bundles the Remotion project into `outDir` and returns it (its index.html is the serve URL). */
export async function bundleReel(options: BundleReelOptions = {}): Promise<string> {
  const outDir = options.outDir ?? DEFAULT_BUNDLE_DIR;
  const publicDir = await assemblePublicDir();
  try {
    await rm(outDir, { recursive: true, force: true });
    return await bundle({
      entryPoint: path.join(PACKAGE_DIR, "src/remotion.ts"),
      outDir,
      publicDir,
      rootDir: PACKAGE_DIR,
      // Builds are one-off (turbo caches the output): no webpack cache left in node_modules.
      enableCaching: false,
      onProgress: options.onProgress ?? (() => undefined),
    });
  } finally {
    await rm(publicDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
