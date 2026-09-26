import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_VISUAL_STYLE,
  FORMAT_PIXELS,
  VariantFormat,
  type FrameCrop,
  type PixelSize,
} from "@enmo/shared";
import { cropRect, renderVariantFrame } from "../src";

const MASTER: PixelSize = { width: 1080, height: 1920 };
const centre: FrameCrop = { focusX: 0.5, focusY: 0.5, zoom: 1 };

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

describe("renderVariantFrame", () => {
  it("renders exact-size JPEG frames for every format", async () => {
    const master = await sharp({
      create: { width: 1080, height: 1920, channels: 4, background: "#2a6f97" },
    })
      .png()
      .toBuffer();
    for (const format of VariantFormat.options) {
      const frame = await renderVariantFrame({
        master,
        masterSize: MASTER,
        crop: { focusX: 0.5, focusY: 0.42, zoom: 1 },
        overlay: null,
        target: FORMAT_PIXELS[format],
        fonts: DEFAULT_VISUAL_STYLE.typography,
        palette: DEFAULT_VISUAL_STYLE.palette,
      });
      const meta = await sharp(frame).metadata();
      expect([meta.format, meta.width, meta.height], format).toEqual([
        "jpeg",
        FORMAT_PIXELS[format].width,
        FORMAT_PIXELS[format].height,
      ]);
    }
  });
});
