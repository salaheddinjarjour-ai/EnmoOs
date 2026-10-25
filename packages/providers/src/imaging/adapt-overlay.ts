import sharp, { type OverlayOptions } from "sharp";
import {
  ARABIC_BRAND_FONT,
  ARABIC_MIN_LINE_HEIGHT,
  brandFontForText,
  startsRightToLeft,
  type BrandFont,
  type FrameOverlay,
  type FrameOverlayScrim,
  type FrameOverlayStyle,
  type PixelSize,
  type VisualStyleTokens,
} from "@enmo/shared";
import { brandFontDescription, brandFontFile } from "./fonts";

/*
 * The words the Adapter sets on a frame (DESIGN §F "Adapter formats"): wrapped inside the frame's
 * safe area, in the brand's display font (headline) or body font (body, caption), over an SVG
 * gradient scrim in the brand's ground colour, in the palette colour that reads best against what
 * ends up behind them. As in the placeholder renderer, the text is a Pango layer drawn from the
 * committed TTFs, never SVG <text> (which would resolve fonts through fontconfig and silently fall
 * back). Identical inputs give identical composites.
 */

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Palette = VisualStyleTokens["palette"];
type Fonts = VisualStyleTokens["typography"];

/** Margins kept free of text, as fractions of the frame's width (left, right) or height. */
export interface SafeZone {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const OVERLAY_SAFE_ZONES = {
  /** Feed frames (4:5, 1:1): a 6% margin all round. */
  feed: { top: 0.06, right: 0.06, bottom: 0.06, left: 0.06 },
  /**
   * Full-screen 9:16 frames (Reels, Stories, TikTok): the apps draw their own header over the top,
   * the caption and buttons over the bottom and the action rail down the right edge.
   */
  fullScreen: { top: 0.12, right: 0.12, bottom: 0.2, left: 0.06 },
} as const satisfies Record<string, SafeZone>;

/** Frames at least this much taller than wide are shown full screen (9:16), not in a feed. */
const FULL_SCREEN_MIN_RATIO = 1.5;

export function isFullScreen(size: PixelSize): boolean {
  return size.height >= size.width * FULL_SCREEN_MIN_RATIO;
}

/** The part of a `size` frame overlay text may cover, in whole pixels. */
export function overlaySafeArea(size: PixelSize): Rect {
  const zone = isFullScreen(size) ? OVERLAY_SAFE_ZONES.fullScreen : OVERLAY_SAFE_ZONES.feed;
  const left = Math.round(size.width * zone.left);
  const right = Math.round(size.width * zone.right);
  const top = Math.round(size.height * zone.top);
  const bottom = Math.round(size.height * zone.bottom);
  return { left, top, width: size.width - left - right, height: size.height - top - bottom };
}

/** Where a text block of `block` size sits inside `safe` for the overlay's position and align. */
export function placeOverlay(
  safe: Rect,
  block: Pick<Rect, "width" | "height">,
  overlay: Pick<FrameOverlay, "position" | "align">,
): Rect {
  const width = Math.min(block.width, safe.width);
  const height = Math.min(block.height, safe.height);
  const spareX = safe.width - width;
  const spareY = safe.height - height;
  const left =
    safe.left +
    (overlay.align === "left" ? 0 : overlay.align === "right" ? spareX : Math.round(spareX / 2));
  const top =
    safe.top +
    (overlay.position === "top"
      ? 0
      : overlay.position === "bottom"
        ? spareY
        : Math.round(spareY / 2));
  return { left, top, width, height };
}

/* ─── type ─────────────────────────────────────────────────────────────────────────────────────── */

interface TextStyle {
  /** Which of the brand's typography tokens sets it. */
  font: keyof Fonts;
  /** Point sizes on a 1080-wide frame, largest first: the largest that fits is used. */
  sizes: readonly number[];
  /** Extra space between lines at `size` (negative tightens a large headline). */
  lineSpacing(size: number): number;
}

export const OVERLAY_TEXT_STYLES: Readonly<Record<FrameOverlayStyle, TextStyle>> = {
  headline: {
    font: "display",
    sizes: [104, 92, 80, 70, 60, 52, 44],
    lineSpacing: (size) => -Math.round(size / 12),
  },
  body: {
    font: "body",
    sizes: [64, 56, 50, 44, 40, 36],
    lineSpacing: (size) => Math.round(size / 8),
  },
  caption: {
    font: "body",
    sizes: [40, 36, 32, 28, 26],
    lineSpacing: (size) => Math.round(size / 8),
  },
};

/**
 * Extra space between lines: the style's, or for Arabic (Tajawal) enough for its marks. Pango's own
 * line pitch is about 1.2 em, so the rest of ARABIC_MIN_LINE_HEIGHT is added.
 */
function lineSpacing(style: TextStyle, font: BrandFont, size: number): number {
  if (font !== ARABIC_BRAND_FONT) return style.lineSpacing(size);
  return Math.max(style.lineSpacing(size), Math.round(size * (ARABIC_MIN_LINE_HEIGHT - 1.2)));
}

/** Sizes are designed on a 1080-wide frame and scaled to others. */
const DESIGN_WIDTH = 1080;

/** How much of the safe area's height a block may take: a caption on the image, not a poster. */
const BLOCK_MAX_HEIGHT: Readonly<Record<FrameOverlay["position"], number>> = {
  top: 0.45,
  center: 0.6,
  bottom: 0.45,
};

/* ─── colour ───────────────────────────────────────────────────────────────────────────────────── */

export type Rgb = readonly [number, number, number];

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** "#1A2B3C" → [26, 43, 60]. Palette values reach Pango markup and SVG, so nothing else passes. */
export function hexToRgb(hex: string): Rgb {
  if (!HEX.test(hex)) throw new TypeError(`Not a #RRGGBB colour: ${hex}`);
  return [0, 1, 2].map((i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) as unknown as Rgb;
}

function linear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(rgb: Rgb): number {
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

/** WCAG 2 contrast ratio, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (light + 0.05) / (dark + 0.05);
}

/** WCAG AA for text; overlay text is large, but it also sits on a photo. */
export const MIN_TEXT_CONTRAST = 4.5;

/** `over` laid on `under` at `opacity` (0–1), per sRGB channel as the compositor does. */
export function blendRgb(under: Rgb, over: Rgb, opacity: number): Rgb {
  return under.map((channel, i) => channel + (over[i]! - channel) * opacity) as unknown as Rgb;
}

/**
 * The colour to set text in over `behind`: the brand's text colour when it reads (MIN_TEXT_CONTRAST),
 * else the palette colour that contrasts most, else black or white, whichever reads better.
 */
export function readableTextColour(behind: Rgb, palette: Palette): string {
  const candidates = [
    palette.text,
    palette.primary,
    palette.background,
    palette.secondary,
    palette.accent,
  ];
  const ratio = (hex: string) => contrastRatio(hexToRgb(hex), behind);
  if (ratio(palette.text) >= MIN_TEXT_CONTRAST) return palette.text.toUpperCase();
  const best = candidates.reduce((a, b) => (ratio(b) > ratio(a) ? b : a));
  if (ratio(best) >= MIN_TEXT_CONTRAST) return best.toUpperCase();
  return ratio("#FFFFFF") >= ratio("#000000") ? "#FFFFFF" : "#000000";
}

/**
 * The scrim's colour: the brand's ground, which its text colour is designed to read on; when the
 * palette doesn't pair them (too little contrast), black under light text or white under dark.
 */
export function scrimColour(palette: Palette): string {
  const text = hexToRgb(palette.text);
  if (contrastRatio(text, hexToRgb(palette.background)) >= MIN_TEXT_CONTRAST) {
    return palette.background.toUpperCase();
  }
  return relativeLuminance(text) > 0.5 ? "#000000" : "#FFFFFF";
}

/** The scrim's opacity where it sits under the text (it fades out away from the text). */
export const SCRIM_OPACITY: Readonly<Record<FrameOverlayScrim, number>> = {
  none: 0,
  soft: 0.55,
  strong: 0.82,
};

/* ─── scrim ────────────────────────────────────────────────────────────────────────────────────── */

function fixed(value: number): string {
  return value.toFixed(4);
}

/**
 * A full-frame SVG: a vertical gradient in `colour` at `opacity` over the text block (`under`,
 * already padded), fading to nothing over `fade` pixels towards the frame's middle. A top or bottom
 * block's scrim runs to that edge of the frame; a centred one is a band.
 */
export function scrimSvg(
  size: PixelSize,
  under: Rect,
  position: FrameOverlay["position"],
  colour: string,
  opacity: number,
  fade: number,
): string {
  hexToRgb(colour);
  const blockTop = Math.max(0, under.top);
  const blockBottom = Math.min(size.height, under.top + under.height);
  const from = position === "top" ? 0 : Math.max(0, blockTop - fade);
  const to = position === "bottom" ? size.height : Math.min(size.height, blockBottom + fade);
  const span = Math.max(1, to - from);
  const at = (y: number) => fixed(Math.min(1, Math.max(0, (y - from) / span)));
  const stop = (offset: string, alpha: number) =>
    `<stop offset="${offset}" stop-color="${colour}" stop-opacity="${fixed(alpha)}"/>`;
  // A fade eased in two steps, so the scrim's edge doesn't read as a band.
  const fadeIn = (start: number, end: number) => [
    stop(at(start), 0),
    stop(at(start + (end - start) * 0.55), opacity * 0.6),
    stop(at(end), opacity),
  ];
  const fadeOut = (start: number, end: number) => [
    stop(at(start), opacity),
    stop(at(start + (end - start) * 0.45), opacity * 0.6),
    stop(at(end), 0),
  ];
  const stops =
    position === "bottom"
      ? [...fadeIn(from, blockTop), stop("1", opacity)]
      : position === "top"
        ? [stop("0", opacity), ...fadeOut(blockBottom, to)]
        : [...fadeIn(from, blockTop), ...fadeOut(blockBottom, to)];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${size.width} ${size.height}">
  <defs>
    <linearGradient id="scrim" gradientUnits="userSpaceOnUse" x1="0" y1="${from}" x2="0" y2="${to}">
      ${stops.join("\n      ")}
    </linearGradient>
  </defs>
  <rect x="0" y="${from}" width="${size.width}" height="${span}" fill="url(#scrim)"/>
</svg>`;
}

/* ─── the overlay ──────────────────────────────────────────────────────────────────────────────── */

interface TextLayer {
  data: Buffer;
  width: number;
  height: number;
}

function escapeMarkup(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Runs of spaces collapse; a line break the Adapter chose stays one. */
function normalizeText(text: string): string {
  return text
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

async function textLayer(
  text: string,
  options: {
    font: BrandFont;
    size: number;
    colour: string;
    width: number;
    align: FrameOverlay["align"];
    spacing: number;
  },
): Promise<TextLayer> {
  const { data, info } = await sharp({
    text: {
      text: `<span foreground="${options.colour}">${escapeMarkup(text)}</span>`,
      font: brandFontDescription(options.font, options.size),
      // Without fontfile Pango silently substitutes an installed font for an unknown family.
      fontfile: brandFontFile(options.font),
      rgba: true,
      dpi: 72,
      width: options.width,
      align: pangoAlign(options.align, text),
      spacing: options.spacing,
      // word-char: a word longer than the line still breaks instead of running off the frame.
      wrap: "word-char",
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/**
 * sharp's `align` for the overlay's. Pango swaps left and right for a paragraph that starts right
 * to left (Arabic), so they are swapped back: right-aligned Arabic stays on the right.
 */
function pangoAlign(align: FrameOverlay["align"], text: string): "left" | "centre" | "right" {
  if (align === "center") return "centre";
  if (!startsRightToLeft(text)) return align;
  return align === "left" ? "right" : "left";
}

/** The frame the overlay goes on: raw sRGB pixels, as renderVariantFrame holds them. */
export interface RawFrame {
  data: Buffer;
  info: { width: number; height: number; channels: 1 | 2 | 3 | 4 };
}

function clampRect(rect: Rect, size: PixelSize): Rect {
  const left = Math.max(0, Math.min(size.width - 1, rect.left));
  const top = Math.max(0, Math.min(size.height - 1, rect.top));
  return {
    left,
    top,
    width: Math.max(1, Math.min(size.width - left, rect.left + rect.width - left)),
    height: Math.max(1, Math.min(size.height - top, rect.top + rect.height - top)),
  };
}

/** The mean colour of `rect` of the frame. */
async function meanColour(frame: RawFrame, rect: Rect): Promise<Rgb> {
  const { channels } = await sharp(frame.data, { raw: frame.info })
    .extract(clampRect(rect, frame.info))
    .stats();
  const mean = (i: number) => channels[Math.min(i, channels.length - 1)]!.mean;
  return frame.info.channels < 3 ? [mean(0), mean(0), mean(0)] : [mean(0), mean(1), mean(2)];
}

export interface OverlayStyle {
  fonts: Fonts;
  palette: Palette;
}

/** Where an overlay ended up on its frame and how it was set, for tests and callers that log it. */
export interface PlacedOverlay {
  /** The text block (the text layer's own extent) in frame pixels. */
  block: Rect;
  /** The point size used, after scaling to the frame. */
  size: number;
  /** The font the words were set in (Tajawal when they have Arabic in them). */
  font: BrandFont;
  colour: string;
  /** null when the overlay has no scrim. */
  scrim: { colour: string; opacity: number } | null;
  composites: OverlayOptions[];
}

/**
 * Lays `overlay` out on `frame`: the largest size of its style whose block fits the safe area, the
 * block placed by position and align, the scrim under it and the text colour chosen against what
 * the text will sit on (the pixels there, veiled by the scrim). Returns sharp composites to lay over
 * the frame in order.
 */
export async function layoutOverlay(
  frame: RawFrame,
  overlay: FrameOverlay,
  style: OverlayStyle,
): Promise<PlacedOverlay | null> {
  const text = normalizeText(overlay.text);
  if (!text) return null;
  const size = { width: frame.info.width, height: frame.info.height };
  const px = (value: number) => Math.max(1, Math.round((value * size.width) / DESIGN_WIDTH));
  const safe = overlaySafeArea(size);
  const textStyle = OVERLAY_TEXT_STYLES[overlay.style];
  const font = brandFontForText(style.fonts[textStyle.font], text);
  const maxHeight = Math.round(safe.height * BLOCK_MAX_HEIGHT[overlay.position]);

  const render = (points: number, colour: string) =>
    textLayer(text, {
      font,
      size: points,
      colour,
      width: safe.width,
      align: overlay.align,
      spacing: px(lineSpacing(textStyle, font, points)),
    });

  // Measured in the brand's text colour; set again below if another colour reads better.
  let points = px(textStyle.sizes[0]!);
  let layer = await render(points, style.palette.text);
  for (const designSize of textStyle.sizes.slice(1)) {
    if (layer.height <= maxHeight && layer.width <= safe.width) break;
    points = px(designSize);
    layer = await render(points, style.palette.text);
  }

  const block = placeOverlay(safe, layer, overlay);
  const pad = px(28);
  const under: Rect = {
    left: block.left - pad,
    top: block.top - pad,
    width: block.width + 2 * pad,
    height: block.height + 2 * pad,
  };
  const opacity = SCRIM_OPACITY[overlay.scrim];
  const scrim = opacity > 0 ? { colour: scrimColour(style.palette), opacity } : null;
  const pixels = await meanColour(frame, under);
  const behind = scrim ? blendRgb(pixels, hexToRgb(scrim.colour), scrim.opacity) : pixels;
  const colour = readableTextColour(behind, style.palette);
  if (colour !== style.palette.text.toUpperCase()) layer = await render(points, colour);

  const composites: OverlayOptions[] = [];
  if (scrim) {
    const fade = Math.max(px(180), Math.round(block.height * 0.8));
    composites.push({
      input: Buffer.from(
        scrimSvg(size, under, overlay.position, scrim.colour, scrim.opacity, fade),
      ),
      left: 0,
      top: 0,
    });
  }
  composites.push(await layerComposite(layer, block, size));
  return { block, size: points, font, colour, scrim, composites };
}

/**
 * The text layer at `block`'s corner, cut to the block (and so to the frame): sharp refuses an
 * overlay that reaches past its base, and an overlong block should lose its tail, not the frame.
 */
async function layerComposite(
  layer: TextLayer,
  block: Rect,
  size: PixelSize,
): Promise<OverlayOptions> {
  const width = Math.min(layer.width, block.width, size.width - block.left);
  const height = Math.min(layer.height, block.height, size.height - block.top);
  const input =
    width === layer.width && height === layer.height
      ? layer.data
      : await sharp(layer.data).extract({ left: 0, top: 0, width, height }).png().toBuffer();
  return { input, left: block.left, top: block.top };
}
