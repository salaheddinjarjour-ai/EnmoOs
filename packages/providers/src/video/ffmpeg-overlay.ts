import sharp from "sharp";
import {
  brandFontForText,
  FORMAT_PIXELS,
  keepNumbersTogether,
  type BrandFont,
  type FrameOverlay,
  type FrameOverlayAlign,
  type FrameOverlayScrim,
  type FrameOverlayStyle,
  type PixelSize,
  type VisualStyleTokens,
} from "@enmo/shared";
import { brandFontDescription, brandFontFile } from "../imaging/fonts";

/*
 * Where a scene's overlay goes in an assembled 9:16 video (DESIGN §F "Adapter formats"), and the
 * image that carries it. The words are broken into lines here, sized to the largest step of their
 * style that fits the safe zone, and set by sharp (Pango) as the Adapter's frames are. ffmpeg only
 * lays the finished image over the video: its drawtext left holes in Arabic even on a build with
 * text shaping, and whether a build has shaping at all differs from one binary to the next.
 */

/** Every assembled video is the 9:16 master size. */
export const VIDEO_SIZE: Readonly<PixelSize> = FORMAT_PIXELS.VERTICAL_9_16;
export const VIDEO_FPS = 30;

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Margins kept free of text on a full-screen 9:16 video, as fractions of its width (left, right)
 * or height: Reels, Stories and TikTok draw their header over the top, the caption and buttons
 * over the bottom and the action rail down the right edge.
 */
export const VIDEO_SAFE_ZONE = { top: 0.12, right: 0.12, bottom: 0.2, left: 0.06 } as const;

/** The part of the video overlay text may cover, in whole pixels. */
export function videoSafeArea(size: PixelSize = VIDEO_SIZE): Rect {
  const left = Math.round(size.width * VIDEO_SAFE_ZONE.left);
  const right = Math.round(size.width * VIDEO_SAFE_ZONE.right);
  const top = Math.round(size.height * VIDEO_SAFE_ZONE.top);
  const bottom = Math.round(size.height * VIDEO_SAFE_ZONE.bottom);
  return { left, top, width: size.width - left - right, height: size.height - top - bottom };
}

interface TextStyle {
  /** Which of the brand's typography tokens sets it. */
  font: keyof VisualStyleTokens["typography"];
  /** Pixel sizes on the 1080-wide video, largest first: the largest that fits is used. */
  sizes: readonly number[];
  /** Line pitch as a multiple of the size. */
  lineHeight: number;
}

/** The same steps the Adapter's still frames use, so a reel reads like its cover. */
export const VIDEO_TEXT_STYLES: Readonly<Record<FrameOverlayStyle, TextStyle>> = {
  headline: { font: "display", sizes: [104, 92, 80, 70, 60, 52, 44], lineHeight: 1.1 },
  body: { font: "body", sizes: [64, 56, 50, 44, 40, 36], lineHeight: 1.3 },
  caption: { font: "body", sizes: [40, 36, 32, 28, 26], lineHeight: 1.3 },
};

/** How much of the safe area's height a block may take: a caption on the scene, not a poster. */
const BLOCK_MAX_HEIGHT: Readonly<Record<FrameOverlay["position"], number>> = {
  top: 0.45,
  center: 0.6,
  bottom: 0.45,
};

/** The band laid under the text so it reads on any footage (the frames' scrim strengths). */
export const VIDEO_SCRIM_OPACITY: Readonly<Record<FrameOverlayScrim, number>> = {
  none: 0,
  soft: 0.55,
  strong: 0.82,
};

/**
 * Lines may run this close to the safe width: Pango (which measures) and FreeType (which draws)
 * can differ by a few pixels on a long line.
 */
const WIDTH_SLACK = 0.96;

/** Words are measured once at this size; widths scale linearly with the size. */
const MEASURE_SIZE = 100;

/** The advance width, in pixels, of `text` set in `font` at `size` pixels. */
export type TextMeasure = (text: string, font: BrandFont, size: number) => Promise<number>;

function escapeMarkup(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** TextMeasure with the committed brand TTFs, as sharp renders them. */
export const measureWithSharp: TextMeasure = async (text, font, size) => {
  const { info } = await sharp({
    text: {
      text: escapeMarkup(text),
      font: brandFontDescription(font, size),
      fontfile: brandFontFile(font),
      dpi: 72,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return info.width;
};

export interface OverlayLine {
  text: string;
  /** Top of the line's text box. */
  y: number;
}

export interface OverlayLayout {
  font: BrandFont;
  fontSize: number;
  lines: readonly OverlayLine[];
  /** The safe area the lines are aligned in. */
  safe: Rect;
  /** The band under the text, full width; null when the overlay has no scrim. */
  scrim: { top: number; height: number; opacity: number } | null;
  /** The full-width strip of the video the overlay's image covers. */
  band: { top: number; height: number };
}

/** Collapses whitespace; "" when nothing is left. */
function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Words' widths at MEASURE_SIZE, and a space's. */
interface WordWidths {
  widths: Map<string, number>;
  space: number;
}

async function measureWords(
  words: readonly string[],
  font: BrandFont,
  measure: TextMeasure,
): Promise<WordWidths> {
  const widths = new Map<string, number>();
  for (const word of new Set([...words, "…"])) {
    widths.set(word, await measure(word, font, MEASURE_SIZE));
  }
  // A space's advance: what a space adds between two glyphs.
  const pair = await measure("n n", font, MEASURE_SIZE);
  const joined = await measure("nn", font, MEASURE_SIZE);
  return { widths, space: Math.max(pair - joined, MEASURE_SIZE * 0.2) };
}

/** Width of a line of `words` at `size`. */
function lineWidth(words: readonly string[], measured: WordWidths, size: number): number {
  const ink = words.reduce(
    (sum, word) => sum + (measured.widths.get(word) ?? MEASURE_SIZE * 0.6 * [...word].length),
    0,
  );
  return ((ink + measured.space * Math.max(0, words.length - 1)) * size) / MEASURE_SIZE;
}

/**
 * A word too wide for any line, cut into pieces that each fit, by its average glyph width (the
 * pieces' widths are recorded in proportion).
 */
function splitWord(word: string, measured: WordWidths, size: number, maxWidth: number): string[] {
  const width = lineWidth([word], measured, size);
  if (width <= maxWidth) return [word];
  const chars = [...word];
  const perPiece = Math.max(1, Math.floor((chars.length * maxWidth) / width));
  const perChar = (measured.widths.get(word) ?? MEASURE_SIZE * 0.6 * chars.length) / chars.length;
  const pieces: string[] = [];
  for (let i = 0; i < chars.length; i += perPiece) {
    const piece = chars.slice(i, i + perPiece);
    const text = piece.join("");
    if (!measured.widths.has(text)) measured.widths.set(text, perChar * piece.length);
    pieces.push(text);
  }
  return pieces;
}

/** Greedy word wrap at `size`; each line is a list of words. */
function wrap(words: readonly string[], measured: WordWidths, size: number, maxWidth: number) {
  const lines: string[][] = [];
  let line: string[] = [];
  for (const word of words.flatMap((w) => splitWord(w, measured, size, maxWidth))) {
    const candidate = [...line, word];
    if (line.length > 0 && lineWidth(candidate, measured, size) > maxWidth) {
      lines.push(line);
      line = [word];
    } else {
      line = candidate;
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

/** The first `maxLines` lines, the last one ending in an ellipsis that fits. */
function truncate(
  lines: readonly string[][],
  maxLines: number,
  measured: WordWidths,
  size: number,
  maxWidth: number,
): string[][] {
  if (lines.length <= maxLines) return [...lines];
  const kept = lines.slice(0, maxLines).map((line) => [...line]);
  const last = kept[kept.length - 1]!;
  while (last.length > 1 && lineWidth([...last, "…"], measured, size) > maxWidth) last.pop();
  last[last.length - 1] = `${last[last.length - 1]!.replace(/[\s,;:.–—-]+$/u, "")}…`;
  return kept;
}

/**
 * Lays one overlay out on the 9:16 video: its words wrapped at the largest size of its style whose
 * block fits the safe area (the smallest size, truncated with an ellipsis, when none does), placed
 * by its position, with the scrim band behind it. Null for an overlay without words.
 */
export async function layoutVideoOverlay(
  overlay: Pick<FrameOverlay, "text" | "position" | "style" | "scrim">,
  fonts: VisualStyleTokens["typography"],
  measure: TextMeasure,
  size: PixelSize = VIDEO_SIZE,
): Promise<OverlayLayout | null> {
  // After flatten: its \s would turn the no-break spaces inside a number back into breaks.
  const text = keepNumbersTogether(flatten(overlay.text));
  if (!text) return null;
  const style = VIDEO_TEXT_STYLES[overlay.style];
  const font = brandFontForText(fonts[style.font], text);
  const safe = videoSafeArea(size);
  const scale = size.width / VIDEO_SIZE.width;
  const maxWidth = safe.width * WIDTH_SLACK;
  const maxHeight = safe.height * BLOCK_MAX_HEIGHT[overlay.position];
  const words = text.split(" ");
  const measured = await measureWords(words, font, measure);

  let fontSize = Math.round(style.sizes[style.sizes.length - 1]! * scale);
  let lines: string[][] = [];
  for (const step of style.sizes) {
    const candidate = Math.round(step * scale);
    const wrapped = wrap(words, measured, candidate, maxWidth);
    fontSize = candidate;
    lines = wrapped;
    if (wrapped.length * Math.round(candidate * style.lineHeight) <= maxHeight) break;
  }
  const pitch = Math.round(fontSize * style.lineHeight);
  const maxLines = Math.max(1, Math.floor(maxHeight / pitch));
  lines = truncate(lines, maxLines, measured, fontSize, maxWidth);

  const blockHeight = lines.length * pitch;
  const spare = safe.height - blockHeight;
  const blockTop =
    safe.top +
    (overlay.position === "top"
      ? 0
      : overlay.position === "bottom"
        ? spare
        : Math.round(spare / 2));
  const inset = Math.round((pitch - fontSize) / 2);
  const opacity = VIDEO_SCRIM_OPACITY[overlay.scrim];
  const padding = Math.round(fontSize * 0.6);
  const scrimTop = Math.max(0, blockTop - padding);
  const scrimHeight = Math.min(size.height, blockTop + blockHeight + padding) - scrimTop;
  return {
    font,
    fontSize,
    lines: lines.map((line, i) => ({ text: line.join(" "), y: blockTop + i * pitch + inset })),
    safe,
    scrim:
      opacity > 0
        ? {
            top: scrimTop,
            height: scrimHeight,
            opacity,
          }
        : null,
    band: { top: scrimTop, height: scrimHeight },
  };
}

/** A line set in `colour`, as a transparent PNG as wide as its words. */
async function lineImage(text: string, font: BrandFont, size: number, colour: string) {
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${colour}">${escapeMarkup(text)}</span>`,
      font: brandFontDescription(font, size),
      fontfile: brandFontFile(font),
      rgba: true,
      dpi: 72,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** A #RRGGBB colour as sharp reads it. */
function rgb(hex: string): { r: number; g: number; b: number } {
  const value = Number.parseInt(hex.slice(1), 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

/** How far from the left of the video a line starts: aligned in the safe area by its own width. */
function lineLeft(safe: Rect, width: number, align: FrameOverlayAlign): number {
  switch (align) {
    case "left":
      return safe.left;
    case "right":
      return safe.left + safe.width - width;
    case "center":
      return safe.left + Math.round((safe.width - width) / 2);
  }
}

/**
 * The overlay as a transparent PNG of its band: the scrim, or without one a hard shadow that keeps
 * the words off the footage, and each line set by Pango, which shapes and orders Arabic.
 */
export async function renderOverlayImage(
  layout: OverlayLayout,
  align: FrameOverlayAlign,
  colours: { text: string; scrim: string },
  size: PixelSize = VIDEO_SIZE,
): Promise<Buffer> {
  const { band } = layout;
  const layers: { input: Buffer; left: number; top: number }[] = [];
  for (const line of layout.lines) {
    const words = await lineImage(line.text, layout.font, layout.fontSize, colours.text);
    const left = Math.max(0, lineLeft(layout.safe, words.width, align));
    // Pango's line box is taller than the size, and taller still for Arabic: centred on the line.
    const top = Math.max(0, line.y - band.top + Math.round((layout.fontSize - words.height) / 2));
    if (!layout.scrim) {
      const shadow = await lineImage(line.text, layout.font, layout.fontSize, "#00000099");
      layers.push({ input: shadow.data, left: left + 2, top: top + 2 });
    }
    layers.push({ input: words.data, left, top });
  }
  return sharp({
    create: {
      width: size.width,
      height: band.height,
      channels: 4,
      background: layout.scrim
        ? { ...rgb(colours.scrim), alpha: layout.scrim.opacity }
        : { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(layers)
    .png()
    .toBuffer();
}
