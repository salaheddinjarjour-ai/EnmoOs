import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrandFont } from "@enmo/shared";

/*
 * The committed brand fonts (fonts/README.md has their provenance and licences). sharp draws text
 * through Pango, which only loads a real TTF/OTF: pass `fontfile: brandFontFile(font)` together with
 * `font: brandFontDescription(font, size)` on every sharp text input, after brandFontForText
 * (@enmo/shared) has picked Tajawal for text with Arabic in it.
 */

export const BRAND_FONT_FILES: Readonly<Record<BrandFont, string>> = {
  SPACE_GROTESK: "SpaceGrotesk-Bold.ttf",
  INTER: "Inter-SemiBold.ttf",
  JETBRAINS_MONO: "JetBrainsMono-Regular.ttf",
  POPPINS: "Poppins-SemiBold.ttf",
  TAJAWAL: "Tajawal-Bold.ttf",
};

/** Pango family and style of each file, as sharp's `font` option names it (size appended). */
export const BRAND_FONT_FAMILIES: Readonly<Record<BrandFont, string>> = {
  SPACE_GROTESK: "Space Grotesk Bold",
  INTER: "Inter SemiBold",
  JETBRAINS_MONO: "JetBrains Mono",
  POPPINS: "Poppins SemiBold",
  TAJAWAL: "Tajawal Bold",
};

let resolvedFontsDir: string | undefined;

/**
 * Where the brand fonts are, first match wins: ENMO_FONTS_DIR; packages/providers/fonts, found
 * through the package's own name rather than relative to this file (in apps/api's tsup bundle
 * import.meta.url is dist/server.js, and the name still resolves there through apps/api's
 * dependency on @enmo/providers); else a `fonts` directory beside the bundle's `dist`, for an
 * upload that ships the bundle without the workspace packages (scripts/hostinger-package.mjs).
 */
export function locateFontsDir(options: {
  env: string | undefined;
  moduleUrl: string;
  resolvePackageJson: () => string;
}): string {
  const fromEnv = options.env?.trim();
  if (fromEnv) return fromEnv;
  try {
    return path.join(path.dirname(options.resolvePackageJson()), "fonts");
  } catch {
    return path.join(path.dirname(fileURLToPath(options.moduleUrl)), "..", "fonts");
  }
}

/** Absolute path of the brand fonts directory (see locateFontsDir). */
export function fontsDir(): string {
  resolvedFontsDir ??= locateFontsDir({
    env: process.env.ENMO_FONTS_DIR,
    moduleUrl: import.meta.url,
    resolvePackageJson: () =>
      createRequire(import.meta.url).resolve("@enmo/providers/package.json"),
  });
  return resolvedFontsDir;
}

export function brandFontFile(font: BrandFont): string {
  return path.join(fontsDir(), BRAND_FONT_FILES[font]);
}

/** sharp's `font` value for a brand font at `size` points (at dpi 72, points are pixels). */
export function brandFontDescription(font: BrandFont, size: number): string {
  return `${BRAND_FONT_FAMILIES[font]} ${size}`;
}
