import type { BrandFont } from "@enmo/shared";

/*
 * The brand fonts in a reel. Rendering, the composition loads the committed TTFs
 * (packages/providers/fonts, the Remotion bundle's public directory: see scripts/build.ts) under
 * the `family` names below, from the bundle itself, so nothing is fetched from the network. In the
 * web app's Player those families don't exist, so the stack falls through to the app's own
 * self-hosted variable fonts (next/font's --font-* variables; the var() fallback keeps the
 * declaration valid where they are unset).
 */

export interface BrandFontFace {
  /** The family the Remotion bundle registers the TTF under. */
  family: string;
  /** The file in packages/providers/fonts. */
  file: string;
  /** The TTF's weight; text in this font is set at it. */
  weight: number;
  /** What follows the family in the CSS stack. */
  fallback: string;
}

export const BRAND_FONT_FACES: Readonly<Record<BrandFont, BrandFontFace>> = {
  SPACE_GROTESK: {
    family: "ENMO Space Grotesk",
    file: "SpaceGrotesk-Bold.ttf",
    weight: 700,
    fallback: 'var(--font-space-grotesk, "Space Grotesk"), ui-sans-serif, system-ui, sans-serif',
  },
  INTER: {
    family: "ENMO Inter",
    file: "Inter-SemiBold.ttf",
    weight: 600,
    fallback: "var(--font-inter, Inter), ui-sans-serif, system-ui, sans-serif",
  },
  JETBRAINS_MONO: {
    family: "ENMO JetBrains Mono",
    file: "JetBrainsMono-Regular.ttf",
    weight: 400,
    fallback: 'var(--font-jetbrains-mono, "JetBrains Mono"), ui-monospace, monospace',
  },
};

/** The CSS font-family for a brand font. */
export function brandFontStack(font: BrandFont): string {
  const face = BRAND_FONT_FACES[font];
  return `"${face.family}", ${face.fallback}`;
}
