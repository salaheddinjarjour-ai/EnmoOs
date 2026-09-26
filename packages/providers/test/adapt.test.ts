import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISUAL_STYLE,
  FORMAT_PIXELS,
  VariantFormat,
  type FrameCrop,
  type FrameOverlay,
  type PixelSize,
  type VisualStyleTokens,
} from "@enmo/shared";
import {
  contrastRatio,
  cropRect,
  hexToRgb,
  layoutOverlay,
  MIN_TEXT_CONTRAST,
  overlaySafeArea,
  placeOverlay,
  readableTextColour,
  renderVariantFrame,
  scrimColour,
  scrimSvg,
  VariantFrameSourceError,
  type Rect,
} from "../src";

const MASTER: PixelSize = { width: 1080, height: 1920 };
const centre: FrameCrop = { focusX: 0.5, focusY: 0.5, zoom: 1 };
const palette = DEFAULT_VISUAL_STYLE.palette;
const fonts = DEFAULT_VISUAL_STYLE.typography;

const OVERLAY: FrameOverlay = {
  text: "Iced, after iftar. The first sip of the new line",
  position: "bottom",
  align: "center",
  style: "headline",
  scrim: "none",
};

function solid(size: PixelSize, background: string, channels: 3 | 4 = 3): Promise<Buffer> {
  return sharp({ create: { ...size, channels, background } })
    .png()
    .toBuffer();
}

/** A master whose top half is red and bottom half blue, to see which part a crop kept. */
async function splitMaster(): Promise<Buffer> {
  const half = { width: 1080, height: 960 };
  return sharp({ create: { ...MASTER, channels: 3, background: "#FF0000" } })
    .composite([{ input: await solid(half, "#0000FF"), left: 0, top: 960 }])
    .png()
    .toBuffer();
}

async function rawOf(jpeg: Buffer) {
  return sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
}

/** The bounding box of the pixels that differ (by more than JPEG noise) between two renders. */
async function changedBox(a: Buffer, b: Buffer): Promise<Rect | null> {
  const [left, right] = await Promise.all([rawOf(a), rawOf(b)]);
  const { width, height, channels } = left.info;
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      let changed = false;
      for (let c = 0; c < channels; c++) {
        if (Math.abs(left.data[i + c]! - right.data[i + c]!) > 24) changed = true;
      }
      if (!changed) continue;
      box = box
        ? {
            x0: Math.min(box.x0, x),
            y0: Math.min(box.y0, y),
            x1: Math.max(box.x1, x),
            y1: Math.max(box.y1, y),
          }
        : { x0: x, y0: y, x1: x, y1: y };
    }
  }
  return (
    box && { left: box.x0, top: box.y0, width: box.x1 - box.x0 + 1, height: box.y1 - box.y0 + 1 }
  );
}

async function pixel(jpeg: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await rawOf(jpeg);
  const i = (y * info.width + x) * info.channels;
  return [data[i]!, data[i + 1]!, data[i + 2]!];
}

function inside(inner: Rect, outer: Rect): boolean {
  return (
    inner.left >= outer.left &&
    inner.top >= outer.top &&
    inner.left + inner.width <= outer.left + outer.width &&
    inner.top + inner.height <= outer.top + outer.height
  );
}

describe("cropRect", () => {
  it("cuts each native format from the 9:16 master at full resolution", () => {
    expect(cropRect(MASTER, centre, FORMAT_PIXELS.VERTICAL_9_16)).toEqual({
      left: 0,
      top: 0,
      width: 1080,
      height: 1920,
    });
    expect(cropRect(MASTER, centre, FORMAT_PIXELS.PORTRAIT_4_5)).toEqual({
      left: 0,
      top: 285,
      width: 1080,
      height: 1350,
    });
    expect(cropRect(MASTER, { ...centre, focusY: 0.42 }, FORMAT_PIXELS.SQUARE_1_1)).toEqual({
      left: 0,
      top: 266,
      width: 1080,
      height: 1080,
    });
  });

  it("never enlarges: zoom only tightens while the master has pixels to spare", () => {
    // A 1080-wide master has none for a 1080-wide frame, so zoom stays at 1.
    expect(cropRect(MASTER, { ...centre, zoom: 1.5 }, FORMAT_PIXELS.SQUARE_1_1)).toMatchObject({
      width: 1080,
      height: 1080,
    });
    // A 2160×3840 master allows zoom 2 for a 1080×1920 frame, but no further.
    const big = { width: 2160, height: 3840 };
    expect(cropRect(big, { ...centre, zoom: 1.5 }, FORMAT_PIXELS.VERTICAL_9_16)).toEqual({
      left: 360,
      top: 640,
      width: 1440,
      height: 2560,
    });
    expect(cropRect(big, { ...centre, zoom: 5 }, FORMAT_PIXELS.VERTICAL_9_16)).toMatchObject({
      width: 1080,
      height: 1920,
    });
    // A 1620-wide master has 1.5× to spare for a 4:5 frame: zoom 2 is held there.
    expect(
      cropRect({ width: 1620, height: 2880 }, { ...centre, zoom: 2 }, FORMAT_PIXELS.PORTRAIT_4_5),
    ).toMatchObject({ width: 1080, height: 1350 });
  });

  it("centres on the focus point and stays inside the master", () => {
    for (const format of VariantFormat.options) {
      for (const [focusX, focusY] of [
        [0, 0],
        [1, 1],
        [0.2, 0.9],
        [Number.NaN, 2],
      ] as const) {
        const rect = cropRect(MASTER, { focusX, focusY, zoom: 1 }, FORMAT_PIXELS[format]);
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.top).toBeGreaterThanOrEqual(0);
        expect(rect.left + rect.width).toBeLessThanOrEqual(MASTER.width);
        expect(rect.top + rect.height).toBeLessThanOrEqual(MASTER.height);
        expect(rect.width / rect.height).toBeCloseTo(
          FORMAT_PIXELS[format].width / FORMAT_PIXELS[format].height,
          2,
        );
      }
    }
    expect(
      cropRect(MASTER, { focusX: 0.5, focusY: 1, zoom: 1 }, FORMAT_PIXELS.SQUARE_1_1).top,
    ).toBe(840);
    expect(() => cropRect({ width: 0, height: 10 }, centre, FORMAT_PIXELS.SQUARE_1_1)).toThrow(
      RangeError,
    );
  });
});

describe("overlay layout", () => {
  it("keeps 6% margins on feed frames and the apps' UI zones clear on 9:16", () => {
    expect(overlaySafeArea(FORMAT_PIXELS.PORTRAIT_4_5)).toEqual({
      left: 65,
      top: 81,
      width: 950,
      height: 1188,
    });
    expect(overlaySafeArea(FORMAT_PIXELS.SQUARE_1_1)).toEqual({
      left: 65,
      top: 65,
      width: 950,
      height: 950,
    });
    // Top 12%, bottom 20%, right 12% (TikTok and Reels chrome), left 6%.
    expect(overlaySafeArea(FORMAT_PIXELS.VERTICAL_9_16)).toEqual({
      left: 65,
      top: 230,
      width: 885,
      height: 1306,
    });
  });

  it("places a block by position and align inside the safe area", () => {
    const safe: Rect = { left: 65, top: 230, width: 885, height: 1306 };
    const block = { width: 485, height: 206 };
    expect(placeOverlay(safe, block, { position: "top", align: "left" })).toEqual({
      left: 65,
      top: 230,
      ...block,
    });
    expect(placeOverlay(safe, block, { position: "center", align: "center" })).toEqual({
      left: 265,
      top: 780,
      ...block,
    });
    expect(placeOverlay(safe, block, { position: "bottom", align: "right" })).toEqual({
      left: 465,
      top: 1330,
      ...block,
    });
    // Never larger than the safe area.
    expect(
      placeOverlay(safe, { width: 2000, height: 2000 }, { position: "bottom", align: "right" }),
    ).toEqual(safe);
  });

  it("wraps the words inside the safe area, at the largest size that fits", async () => {
    for (const format of VariantFormat.options) {
      const size = FORMAT_PIXELS[format];
      const { data, info } = await sharp({
        create: { ...size, channels: 3, background: "#777777" },
      })
        .raw()
        .toBuffer({ resolveWithObject: true });
      const frame = {
        data,
        info: { width: info.width, height: info.height, channels: 3 as const },
      };
      const safe = overlaySafeArea(size);
      for (const position of ["top", "center", "bottom"] as const) {
        for (const style of ["headline", "body", "caption"] as const) {
          const placed = await layoutOverlay(
            frame,
            { ...OVERLAY, position, style },
            { fonts, palette },
          );
          expect(inside(placed!.block, safe), `${format} ${position} ${style}`).toBe(true);
        }
      }
      const headline = await layoutOverlay(frame, OVERLAY, { fonts, palette });
      const caption = await layoutOverlay(
        frame,
        { ...OVERLAY, style: "caption" },
        { fonts, palette },
      );
      expect(headline!.size).toBeGreaterThan(caption!.size);
    }
  });
});

describe("overlay colour", () => {
  it("sets the brand's text colour when it reads, another palette colour or black/white when not", () => {
    const dark = hexToRgb("#101010");
    const light = hexToRgb("#F0F0F0");
    expect(readableTextColour(dark, palette)).toBe(palette.text);
    // The default palette's text is near-white: on a light image its near-black ground reads.
    expect(readableTextColour(light, palette)).toBe(palette.background);
    const muddy = {
      primary: "#808080",
      secondary: "#8A8A8A",
      accent: "#7A7A7A",
      background: "#858585",
      text: "#909090",
    };
    // Every palette colour is a mid grey that reads on neither.
    expect(readableTextColour(hexToRgb("#5A5A5A"), muddy)).toBe("#FFFFFF");
    expect(readableTextColour(hexToRgb("#B0B0B0"), muddy)).toBe("#000000");
    for (const behind of [dark, light, hexToRgb("#3366CC"), hexToRgb("#E0A458")]) {
      const colour = readableTextColour(behind, palette);
      expect(contrastRatio(hexToRgb(colour), behind)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    }
  });

  it("veils with the brand's ground, or black/white when its text colour doesn't read on it", () => {
    expect(scrimColour(palette)).toBe(palette.background);
    expect(scrimColour({ ...palette, text: "#EEEEEE", background: "#DDDDDD" })).toBe("#000000");
    expect(scrimColour({ ...palette, text: "#111111", background: "#222222" })).toBe("#FFFFFF");
    expect(() =>
      scrimSvg(MASTER, { left: 0, top: 0, width: 1, height: 1 }, "top", "red", 0.5, 10),
    ).toThrow(TypeError);
  });
});

describe("renderVariantFrame", () => {
  it("renders exact-size JPEG frames for every format, cut around the focus point", async () => {
    const master = await splitMaster();
    for (const format of VariantFormat.options) {
      const frame = await renderVariantFrame({
        master,
        crop: { focusX: 0.5, focusY: 0.42, zoom: 1 },
        overlay: null,
        target: FORMAT_PIXELS[format],
        fonts,
        palette,
      });
      const meta = await sharp(frame).metadata();
      expect([meta.format, meta.width, meta.height, meta.space], format).toEqual([
        "jpeg",
        FORMAT_PIXELS[format].width,
        FORMAT_PIXELS[format].height,
        "srgb",
      ]);
      expect(meta.exif, format).toBeUndefined();
      expect(meta.icc, format).toBeUndefined();
    }
    // Focused on the top of the master the square is all red; on the bottom, all blue.
    const top = await renderVariantFrame({
      master,
      crop: { focusX: 0.5, focusY: 0, zoom: 1 },
      overlay: null,
      target: FORMAT_PIXELS.SQUARE_1_1,
      fonts,
      palette,
    });
    const bottom = await renderVariantFrame({
      master,
      crop: { focusX: 0.5, focusY: 1, zoom: 1 },
      overlay: null,
      target: FORMAT_PIXELS.SQUARE_1_1,
      fonts,
      palette,
    });
    // The top square is master rows 0–1079 (red to 959), the bottom one rows 840–1919.
    const isRed = ([r, , b]: number[]) => r! > 200 && b! < 60;
    const isBlue = ([r, , b]: number[]) => r! < 60 && b! > 200;
    expect(isRed(await pixel(top, 540, 900))).toBe(true);
    expect(isBlue(await pixel(top, 540, 1000))).toBe(true);
    expect(isRed(await pixel(bottom, 540, 80))).toBe(true);
    expect(isBlue(await pixel(bottom, 540, 160))).toBe(true);
  });

  it("flattens a transparent master onto the brand's ground", async () => {
    const master = await solid(MASTER, "#00000000", 4);
    const frame = await renderVariantFrame({
      master,
      crop: centre,
      overlay: null,
      target: FORMAT_PIXELS.SQUARE_1_1,
      fonts,
      palette: { ...palette, background: "#2A6F97" },
    });
    const [r, g, b] = await pixel(frame, 540, 540);
    expect(Math.abs(r! - 0x2a) + Math.abs(g! - 0x6f) + Math.abs(b! - 0x97)).toBeLessThan(12);
  });

  it("draws the overlay text inside the safe area only", async () => {
    const master = await solid(MASTER, "#777777");
    for (const format of VariantFormat.options) {
      const target = FORMAT_PIXELS[format];
      const base = { master, crop: centre, target, fonts, palette };
      const clean = await renderVariantFrame({ ...base, overlay: null });
      for (const position of ["top", "center", "bottom"] as const) {
        for (const align of ["left", "center", "right"] as const) {
          const worded = await renderVariantFrame({
            ...base,
            overlay: { ...OVERLAY, position, align },
          });
          const box = await changedBox(clean, worded);
          expect(box, `${format} ${position} ${align}`).not.toBeNull();
          expect(inside(box!, overlaySafeArea(target)), `${format} ${position} ${align}`).toBe(
            true,
          );
        }
      }
    }
  });

  it("lays a scrim from the brand's ground under the words, stronger for strong", async () => {
    const master = await solid(MASTER, "#FFFFFF");
    const target = FORMAT_PIXELS.PORTRAIT_4_5;
    const base = { master, crop: centre, target, fonts, palette };
    const soft = await renderVariantFrame({ ...base, overlay: { ...OVERLAY, scrim: "soft" } });
    const strong = await renderVariantFrame({ ...base, overlay: { ...OVERLAY, scrim: "strong" } });
    // The bottom edge darkens towards the ground (#060606), the top stays white.
    const [softEdge] = await pixel(soft, 10, target.height - 2);
    const [strongEdge] = await pixel(strong, 10, target.height - 2);
    const [top] = await pixel(strong, 10, 10);
    expect(top).toBeGreaterThan(245);
    expect(softEdge).toBeLessThan(140);
    expect(strongEdge).toBeLessThan(softEdge!);
    // On a strong dark scrim the near-white text colour reads.
    const placed = await layoutOverlay(
      await sharp(master)
        .resize(target.width, target.height)
        .raw()
        .toBuffer({ resolveWithObject: true })
        .then(({ data, info }) => ({
          data,
          info: { width: info.width, height: info.height, channels: 3 as const },
        })),
      { ...OVERLAY, scrim: "strong" },
      { fonts, palette },
    );
    expect(placed).toMatchObject({ colour: palette.text, scrim: { colour: palette.background } });
    // Without a scrim on white, the text goes dark instead.
    const bare = await layoutOverlay(
      {
        data: Buffer.alloc(target.width * target.height * 3, 255),
        info: { ...target, channels: 3 },
      },
      OVERLAY,
      { fonts, palette },
    );
    expect(bare).toMatchObject({ colour: palette.background, scrim: null });
  });

  it("sets headlines in the brand's display font and the rest in its body font", async () => {
    const master = await solid(MASTER, "#333333");
    const base = { master, crop: centre, target: FORMAT_PIXELS.SQUARE_1_1, palette };
    const render = (style: FrameOverlay["style"], typography: VisualStyleTokens["typography"]) =>
      renderVariantFrame({ ...base, fonts: typography, overlay: { ...OVERLAY, style } });
    const swapped = { display: "INTER", body: "SPACE_GROTESK" } as const;
    // The display token changes a headline, not body text; the body token the reverse.
    expect((await render("headline", fonts)).equals(await render("headline", swapped))).toBe(false);
    expect(
      (await render("body", fonts)).equals(await render("body", { ...fonts, display: "INTER" })),
    ).toBe(true);
    expect(
      (await render("body", fonts)).equals(
        await render("body", { ...fonts, body: "SPACE_GROTESK" }),
      ),
    ).toBe(false);
  });

  it("is deterministic and honours the JPEG quality", async () => {
    const master = await splitMaster();
    const options = {
      master,
      crop: { focusX: 0.5, focusY: 0.42, zoom: 1 },
      overlay: { ...OVERLAY, scrim: "soft" as const },
      target: FORMAT_PIXELS.PORTRAIT_4_5,
      fonts,
      palette,
    };
    const first = await renderVariantFrame(options);
    expect((await renderVariantFrame(options)).equals(first)).toBe(true);
    const low = await renderVariantFrame({ ...options, quality: 40 });
    expect(low.length).toBeLessThan(first.length);
  });

  it("refuses a master that isn't an image with VariantFrameSourceError", async () => {
    await expect(
      renderVariantFrame({
        master: Buffer.from("not an image"),
        crop: centre,
        overlay: null,
        target: FORMAT_PIXELS.SQUARE_1_1,
        fonts,
        palette,
      }),
    ).rejects.toBeInstanceOf(VariantFrameSourceError);
  });
});
