import {
  ARABIC_BRAND_FONT,
  ARABIC_MIN_LINE_HEIGHT,
  brandFontForText,
  type BrandFont,
  type FrameOverlay,
} from "@enmo/shared";
import { REEL_BLOCK_MAX_HEIGHT, REEL_TEXT_STYLES, reelSafeArea } from "./constants";
import type { ReelFonts } from "./props";

/*
 * How large a scene's words are set: the largest step of their style (REEL_TEXT_STYLES, the steps
 * the Adapter and FfmpegAssembler use) whose lines fit the safe area's width and their block's
 * share of its height. The browser wraps the words itself; this only picks the size, from widths
 * estimated per character (a little wider than the brand TTFs set them; a test in
 * @enmo/providers checks the estimate against sharp's measurements), so the render and the web
 * Player choose the same size before any font has loaded.
 */

/** Advance widths in em, per character class, rounded up from the brand TTFs. */
function charEm(char: string, mono: boolean): number {
  if (mono) return 0.62;
  if (char === " ") return 0.28;
  if (/[mwMW@%]/.test(char)) return 0.92;
  if (/[A-Z&#]/.test(char)) return 0.76;
  if (/[iljtfrI.,:;'!|()[\]"’‘“”-]/.test(char)) return 0.36;
  if (/[a-z0-9$?]/.test(char)) return 0.62;
  // Anything else (accents aside) may come from a fallback font: allow for a wide glyph.
  return 0.72;
}

/** The estimated width of `text` in `font` at `size` pixels. */
export function estimateTextWidth(text: string, font: BrandFont, size: number): number {
  const mono = font === "JETBRAINS_MONO";
  let em = 0;
  for (const char of text) em += charEm(char, mono);
  return em * size;
}

/** Lines of the whole words that fit in `width` at `size`, greedily filled. */
export function wrapWords(text: string, font: BrandFont, size: number, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && estimateTextWidth(candidate, font, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Lines may run this close to the safe width (the estimate is not the renderer's measure). */
const WIDTH_SLACK = 0.94;

export interface OverlayType {
  font: BrandFont;
  fontSize: number;
  lineHeight: number;
}

/** The font, size and line pitch a scene overlay is set in. */
export function overlayType(
  overlay: Pick<FrameOverlay, "text" | "style" | "position">,
  fonts: ReelFonts,
): OverlayType {
  const style = REEL_TEXT_STYLES[overlay.style];
  const font = brandFontForText(
    style.font === "display" ? fonts.display : fonts.body,
    overlay.text,
  );
  const safe = reelSafeArea();
  const width = safe.width * WIDTH_SLACK;
  const maxHeight = safe.height * REEL_BLOCK_MAX_HEIGHT[overlay.position];
  const longest = overlay.text.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), "");
  const smallest = style.sizes[style.sizes.length - 1]!;
  // Arabic needs room between lines for its marks (see ARABIC_MIN_LINE_HEIGHT).
  const lineHeight =
    font === ARABIC_BRAND_FONT
      ? Math.max(style.lineHeight, ARABIC_MIN_LINE_HEIGHT)
      : style.lineHeight;
  const fontSize =
    style.sizes.find((size) => {
      if (estimateTextWidth(longest, font, size) > width) return false;
      const lines = wrapWords(overlay.text, font, size, width).length;
      return lines * size * lineHeight <= maxHeight;
    }) ?? smallest;
  return { font, fontSize, lineHeight };
}
