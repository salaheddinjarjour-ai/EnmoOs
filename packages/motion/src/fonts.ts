import type { BrandFont } from "@enmo/shared";

/*
 * The brand fonts in a reel. Rendering, the composition loads the committed TTFs
 * (packages/providers/fonts, the Remotion bundle's public directory: see scripts/build.ts) under
 * the `family` names below, from the bundle itself, so nothing is fetched from the network. In the
 * web app's Player those families don't exist, so the stack falls through to the app's own
 * self-hosted fonts (next/font's --font-* variables; the var() fallback keeps the declaration
 * valid where they are unset). Tajawal comes after the brand's own face in every stack: it is the
 * only one with Arabic letters, so Arabic words take it rather than a system font or empty boxes.
 */

export interface BrandFontFace {
  /** The family the Remotion bundle registers the TTF under. */
  family: string;
  /** The file in packages/providers/fonts. */
  file: string;
  /** The TTF's weight; text in this font is set at it. */
  weight: number;
  /** The same face in the web app (its next/font variable), for the Player. */
  web: string;
  /** The generic families last in the stack. */
  generic: string;
}

const SANS = "ui-sans-serif, system-ui, sans-serif";

export const BRAND_FONT_FACES: Readonly<Record<BrandFont, BrandFontFace>> = {
  SPACE_GROTESK: {
    family: "ENMO Space Grotesk",
    file: "SpaceGrotesk-Bold.ttf",
    weight: 700,
    web: 'var(--font-space-grotesk, "Space Grotesk")',
    generic: SANS,
  },
  INTER: {
    family: "ENMO Inter",
    file: "Inter-SemiBold.ttf",
    weight: 600,
    web: "var(--font-inter, Inter)",
    generic: SANS,
  },
  JETBRAINS_MONO: {
    family: "ENMO JetBrains Mono",
    file: "JetBrainsMono-Regular.ttf",
    weight: 400,
    web: 'var(--font-jetbrains-mono, "JetBrains Mono")',
    generic: "ui-monospace, monospace",
  },
  POPPINS: {
    family: "ENMO Poppins",
    file: "Poppins-SemiBold.ttf",
    weight: 600,
    web: "var(--font-poppins-file, Poppins)",
    generic: SANS,
  },
  TAJAWAL: {
    family: "ENMO Tajawal",
    file: "Tajawal-Bold.ttf",
    weight: 700,
    web: "var(--font-tajawal-file, Tajawal)",
    generic: SANS,
  },
};

/** The CSS font-family for a brand font: its face, then Tajawal for Arabic, then the generics. */
export function brandFontStack(font: BrandFont): string {
  const face = BRAND_FONT_FACES[font];
  const own = `"${face.family}", ${face.web}`;
  if (font === "TAJAWAL") return `${own}, ${face.generic}`;
  const arabic = BRAND_FONT_FACES.TAJAWAL;
  return `${own}, "${arabic.family}", ${arabic.web}, ${face.generic}`;
}
