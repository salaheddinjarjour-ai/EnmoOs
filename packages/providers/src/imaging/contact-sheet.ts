import sharp, { type OverlayOptions } from "sharp";
import {
  brandFontForText,
  DESIGN_LIMITS,
  type BrandFont,
  type CaptionCard,
  type CompositionSpec,
  type VisualStyleTokens,
} from "@enmo/shared";
import type { DesignedSheetFrame } from "@enmo/motion/props";
import { brandFontDescription, brandFontFile } from "./fonts";

/*
 * The design review's contact sheet (ADR-0005): the frames of a designed reel where each caption
 * card has landed, and the end card, tiled with a label under each, so the Visual Director judges
 * the composition from one image the way it judges a take. composeContactSheet tiles frames the
 * engine rendered; renderDesignSheetPlaceholder draws the tiles from the spec itself when no
 * engine can render on this server (the words of each card on the palette at its time), the way
 * MockProvider draws placeholder takes, so the loop still runs and the review knows it is looking
 * at a stand-in (DesignSheet.placeholder).
 */

/** Each tile: a 9:16 frame at a third of the reel's size. */
export const SHEET_TILE_WIDTH = 360;
export const SHEET_TILE_HEIGHT = 640;
const LABEL_HEIGHT = 64;
const GAP = 24;
const PADDING = 24;
const GROUND = "#0B0B0D";
const LABEL_MAX_CHARS = 90;
const ALERT = "#FF5A6E";

export interface SheetTile {
  /** PNG or JPEG bytes of one frame; scaled to cover the tile. */
  image: Uint8Array;
  label: string;
}

export interface ContactSheet {
  png: Buffer;
  width: number;
  height: number;
  columns: number;
  rows: number;
}

export interface ContactSheetOptions {
  /** Default DESIGN_LIMITS.sheetColumns (3). */
  columns?: number;
}

function sheetGeometry(count: number, columns: number) {
  const rows = Math.max(1, Math.ceil(count / columns));
  const cell = SHEET_TILE_HEIGHT + LABEL_HEIGHT;
  return {
    rows,
    width: PADDING * 2 + columns * SHEET_TILE_WIDTH + (columns - 1) * GAP,
    height: PADDING * 2 + rows * cell + (rows - 1) * GAP,
    cell,
  };
}

function tileOrigin(index: number, columns: number, cell: number): { left: number; top: number } {
  const column = index % columns;
  const row = Math.floor(index / columns);
  return {
    left: PADDING + column * (SHEET_TILE_WIDTH + GAP),
    top: PADDING + row * (cell + GAP),
  };
}

/** Tiles the frames the engine rendered, a label under each, on a dark ground. */
export async function composeContactSheet(
  tiles: readonly SheetTile[],
  options: ContactSheetOptions = {},
): Promise<ContactSheet> {
  if (tiles.length === 0) throw new RangeError("A contact sheet needs at least one tile");
  const columns = Math.max(
    1,
    Math.min(options.columns ?? DESIGN_LIMITS.sheetColumns, tiles.length),
  );
  const { rows, width, height, cell } = sheetGeometry(tiles.length, columns);
  const overlays: OverlayOptions[] = [];
  for (const [index, tile] of tiles.entries()) {
    const { left, top } = tileOrigin(index, columns, cell);
    const image = await sharp(Buffer.from(tile.image), { failOn: "error" })
      .resize({ width: SHEET_TILE_WIDTH, height: SHEET_TILE_HEIGHT, fit: "cover" })
      .png()
      .toBuffer();
    overlays.push({ input: image, left, top });
    overlays.push(await labelLayer(tile.label, left, top + SHEET_TILE_HEIGHT));
  }
  const png = await sharp({
    create: { width, height, channels: 3, background: GROUND },
  })
    .composite(overlays)
    .png()
    .toBuffer();
  return { png, width, height, columns, rows };
}

/* ─── The placeholder sheet ────────────────────────────────────────────────────────────────── */

export interface PlaceholderSheetInput {
  spec: CompositionSpec;
  /** The frames the review would look at (designedSheetFrames), in sheet order. */
  frames: readonly DesignedSheetFrame[];
  palette: VisualStyleTokens["palette"];
  fonts: VisualStyleTokens["typography"];
  brandName: string;
  columns?: number;
}

/** Caption sizes on the 1080-wide reel, scaled to the tile (a third). */
const LINE_SIZE_PX: Readonly<Record<CaptionCard["lines"][number]["size"], number>> = {
  small: 19,
  medium: 25,
  large: 33,
};
/** DESIGNED_CARD_BOTTOM at a third, in pixels from the tile's bottom. */
const CARD_BOTTOM_PX: Readonly<Record<CaptionCard["placement"], number>> = {
  upper: 453,
  middle: 280,
  lower: 173,
};

/** The card a sheet frame shows: the one whose lines read as the label's text. */
function cardOf(spec: CompositionSpec, frame: DesignedSheetFrame): CaptionCard | null {
  const scene = spec.scenes.find((candidate) => candidate.sceneIndex === frame.sceneIndex);
  if (!scene) return null;
  const colon = frame.label.indexOf(": ");
  const text = colon === -1 ? frame.label : frame.label.slice(colon + 2);
  return (
    scene.cards.find((card) => card.lines.map((line) => line.text).join(" / ") === text) ??
    scene.cards[0] ??
    null
  );
}

/**
 * One tile drawn from the spec: the palette's ground, the card's lines at its placement in the
 * brand's display face with the emphasis words in the accent (or the alert red), and a mono footer
 * naming the scene and the time. The end card tile carries the brand's name and the headline.
 */
async function placeholderTile(input: PlaceholderSheetInput, frame: DesignedSheetFrame) {
  const { palette, fonts, spec } = input;
  const layers: OverlayOptions[] = [];
  const isEnd = frame.sceneIndex < 0;
  const light = isEnd && spec.endCard.theme === "light";
  const ground = light ? "#FFFFFF" : palette.background;
  const text = light ? "#111111" : palette.text;
  const base = sharp(Buffer.from(groundSvg(ground, light ? palette.primary : palette.accent)));

  if (isEnd) {
    const name = await textLayer(input.brandName.toUpperCase(), {
      font: fonts.display,
      size: 34,
      color: text,
      width: SHEET_TILE_WIDTH - 40,
      align: "centre",
    });
    const headline = await textLayer(spec.endCard.headline, {
      font: fonts.display,
      size: 22,
      color: light ? palette.primary : palette.accent,
      width: SHEET_TILE_WIDTH - 40,
      align: "centre",
    });
    const top = Math.round((SHEET_TILE_HEIGHT - name.height - headline.height - 18) / 2);
    layers.push({ input: name.data, left: Math.round((SHEET_TILE_WIDTH - name.width) / 2), top });
    layers.push({
      input: headline.data,
      left: Math.round((SHEET_TILE_WIDTH - headline.width) / 2),
      top: top + name.height + 18,
    });
  } else {
    const card = cardOf(spec, frame);
    if (card) {
      const lines = [];
      for (const line of card.lines) {
        lines.push(
          await textLayer(line.text, {
            font: fonts.display,
            size: LINE_SIZE_PX[line.size],
            color: text,
            width: SHEET_TILE_WIDTH - 36,
            align: "centre",
            emphasis: line.emphasis.map((mark) => ({
              wordIndex: mark.wordIndex,
              color: mark.tone === "alert" ? ALERT : palette.accent,
            })),
          }),
        );
      }
      const total = lines.reduce((sum, layer) => sum + layer.height, 0) + (lines.length - 1) * 6;
      let y = SHEET_TILE_HEIGHT - CARD_BOTTOM_PX[card.placement] - total;
      for (const layer of lines) {
        layers.push({
          input: layer.data,
          left: Math.round((SHEET_TILE_WIDTH - layer.width) / 2),
          top: Math.max(0, Math.round(y)),
        });
        y += layer.height + 6;
      }
    }
  }
  const footer = await textLayer(
    isEnd
      ? `PLACEHOLDER · end card · ${frame.sec}s`
      : `PLACEHOLDER · scene ${frame.sceneIndex + 1} · ${frame.sec}s`,
    { font: "JETBRAINS_MONO", size: 14, color: text, alpha: 60, width: SHEET_TILE_WIDTH - 24 },
  );
  layers.push({ input: footer.data, left: 12, top: SHEET_TILE_HEIGHT - 12 - footer.height });
  return base
    .composite(await inside(layers))
    .removeAlpha()
    .png()
    .toBuffer();
}

/**
 * The sheet drawn from the spec (no engine on this server): one tile per frame, labelled like the
 * rendered sheet, so the review knows what it should be seeing.
 */
export async function renderDesignSheetPlaceholder(
  input: PlaceholderSheetInput,
): Promise<ContactSheet> {
  const tiles: SheetTile[] = [];
  for (const frame of input.frames) {
    tiles.push({ image: await placeholderTile(input, frame), label: frame.label });
  }
  return composeContactSheet(tiles, { columns: input.columns });
}

/* ─── Drawing ──────────────────────────────────────────────────────────────────────────────── */

interface TextLayer {
  data: Buffer;
  width: number;
  height: number;
}

interface TextLayerOptions {
  font: BrandFont;
  size: number;
  color: string;
  /** Opacity of the glyphs, in percent. */
  alpha?: number;
  width?: number;
  align?: "left" | "centre" | "right";
  /** Words (by index in the text) set in another colour. */
  emphasis?: readonly { wordIndex: number; color: string }[];
}

function escapeMarkup(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Pango markup for `text`, the emphasised words in their colour, everything else in `color`. */
function markup(text: string, options: TextLayerOptions): string {
  const attributes = [`foreground="${options.color}"`];
  if (options.alpha !== undefined) attributes.push(`fgalpha="${options.alpha}%"`);
  const words = text.split(/\s+/).filter(Boolean);
  const emphasised = new Map((options.emphasis ?? []).map((mark) => [mark.wordIndex, mark.color]));
  const body = words
    .map((word, index) => {
      const colour = emphasised.get(index);
      const escaped = escapeMarkup(word);
      return colour ? `<span foreground="${colour}">${escaped}</span>` : escaped;
    })
    .join(" ");
  return `<span ${attributes.join(" ")}>${body}</span>`;
}

async function textLayer(text: string, options: TextLayerOptions): Promise<TextLayer> {
  const font = brandFontForText(options.font, text);
  const { data, info } = await sharp({
    text: {
      text: markup(text, options),
      font: brandFontDescription(font, options.size),
      fontfile: brandFontFile(font),
      rgba: true,
      dpi: 72,
      wrap: "word-char",
      ...(options.width === undefined ? {} : { width: options.width }),
      ...(options.align === undefined ? {} : { align: options.align }),
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** The label under a tile: the frame's description in mono, clipped to the tile's width. */
async function labelLayer(label: string, left: number, top: number): Promise<OverlayOptions> {
  const flat = label.replace(/\s+/g, " ").trim();
  const clipped = flat.length > LABEL_MAX_CHARS ? `${flat.slice(0, LABEL_MAX_CHARS - 1)}…` : flat;
  const layer = await textLayer(clipped || "frame", {
    font: "JETBRAINS_MONO",
    size: 16,
    color: "#F5F5F4",
    alpha: 78,
    width: SHEET_TILE_WIDTH,
  });
  const visible =
    layer.height > LABEL_HEIGHT - 12
      ? await sharp(layer.data)
          .extract({ left: 0, top: 0, width: layer.width, height: LABEL_HEIGHT - 12 })
          .png()
          .toBuffer()
      : layer.data;
  return { input: visible, left, top: top + 10 };
}

/** The layers cropped to the tile (sharp refuses an overlay that reaches past its base). */
async function inside(layers: OverlayOptions[]): Promise<OverlayOptions[]> {
  const kept: OverlayOptions[] = [];
  for (const layer of layers) {
    const left = Number(layer.left ?? 0);
    const top = Number(layer.top ?? 0);
    const meta = await sharp(layer.input as Buffer).metadata();
    const width = Math.min(meta.width - Math.max(0, -left), SHEET_TILE_WIDTH - Math.max(0, left));
    const height = Math.min(meta.height - Math.max(0, -top), SHEET_TILE_HEIGHT - Math.max(0, top));
    if (width <= 0 || height <= 0) continue;
    const whole = width === meta.width && height === meta.height && left >= 0 && top >= 0;
    kept.push({
      input: whole
        ? layer.input
        : await sharp(layer.input as Buffer)
            .extract({ left: Math.max(0, -left), top: Math.max(0, -top), width, height })
            .png()
            .toBuffer(),
      left: Math.max(0, left),
      top: Math.max(0, top),
    });
  }
  return kept;
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** The tile's ground: the colour with a soft glow of the accent, as the reel's ground reads. */
function groundSvg(ground: string, accent: string): string {
  const safeGround = HEX.test(ground) ? ground : "#060606";
  const safeAccent = HEX.test(accent) ? accent : "#A8A29E";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SHEET_TILE_WIDTH}" height="${SHEET_TILE_HEIGHT}" viewBox="0 0 ${SHEET_TILE_WIDTH} ${SHEET_TILE_HEIGHT}">
  <defs>
    <radialGradient id="glow" cx="0.5" cy="0.3" r="0.7">
      <stop offset="0" stop-color="${safeAccent}" stop-opacity="0.18"/>
      <stop offset="1" stop-color="${safeAccent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${SHEET_TILE_WIDTH}" height="${SHEET_TILE_HEIGHT}" fill="${safeGround}"/>
  <rect width="${SHEET_TILE_WIDTH}" height="${SHEET_TILE_HEIGHT}" fill="url(#glow)"/>
  <rect x="10" y="10" width="${SHEET_TILE_WIDTH - 20}" height="${SHEET_TILE_HEIGHT - 20}" rx="12" fill="none" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="2"/>
</svg>`;
}
