import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { BrandFont, DEFAULT_VISUAL_STYLE, brandFontForText, startsRightToLeft } from "@enmo/shared";
import {
  BRAND_FONT_FILES,
  brandFontDescription,
  brandFontFile,
  fontsDir,
  layoutOverlay,
  locateFontsDir,
} from "../src";

const SAMPLE = "Iftar, iced. WWW iii 0123";
const ARABIC = "إنمو شريك النمو";

/** Renders `text` and fingerprints the pixels, so two renders compare by the glyphs drawn. */
async function fingerprint(font: string, fontfile?: string, text = SAMPLE): Promise<string> {
  const { data, info } = await sharp({
    text: { text, font, rgba: true, dpi: 72, ...(fontfile ? { fontfile } : {}) },
  })
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info.width).toBeGreaterThan(0);
  return `${info.width}x${info.height}:${createHash("sha1").update(data).digest("hex")}`;
}

describe("brand fonts", () => {
  it("resolves the committed fonts directory through the package name", () => {
    expect(path.basename(fontsDir())).toBe("fonts");
    expect(existsSync(path.join(fontsDir(), "README.md"))).toBe(true);
  });

  it("finds the fonts beside a bundle shipped without the workspace packages, or where told", () => {
    const missing = () => {
      throw Object.assign(new Error("Cannot find module"), { code: "MODULE_NOT_FOUND" });
    };
    // The Hostinger upload: /app/dist/chunk.js, fonts copied to /app/fonts.
    expect(
      locateFontsDir({
        env: undefined,
        moduleUrl: "file:///app/dist/chunk-AB12.js",
        resolvePackageJson: missing,
      }),
    ).toBe(path.join("/app", "fonts"));
    expect(
      locateFontsDir({
        env: " /srv/fonts ",
        moduleUrl: "file:///app/dist/x.js",
        resolvePackageJson: missing,
      }),
    ).toBe("/srv/fonts");
    expect(
      locateFontsDir({
        env: "",
        moduleUrl: "file:///app/dist/x.js",
        resolvePackageJson: () => "/repo/packages/providers/package.json",
      }),
    ).toBe(path.join("/repo/packages/providers", "fonts"));
  });

  it("ships every brand font as a TTF with its OFL licence", () => {
    for (const font of BrandFont.options) {
      const file = brandFontFile(font);
      expect(path.basename(file)).toBe(BRAND_FONT_FILES[font]);
      // TrueType files start with the sfnt version 0x00010000.
      expect(readFileSync(file).subarray(0, 4)).toEqual(Buffer.from([0, 1, 0, 0]));
      const licence = path.join(fontsDir(), `${BRAND_FONT_FILES[font].split("-")[0]}-OFL.txt`);
      expect(readFileSync(licence, "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
    }
  });

  it("draws text with each font file in sharp, not with a fallback font", async () => {
    const fallback = await fingerprint("NoSuchFamily 48");
    const rendered = new Set<string>();
    for (const font of BrandFont.options) {
      const print = await fingerprint(brandFontDescription(font, 48), brandFontFile(font));
      expect(print, font).not.toBe(fallback);
      rendered.add(print);
    }
    expect(rendered.size).toBe(BrandFont.options.length);
  });

  it("draws Arabic with Tajawal's own letters", async () => {
    const tajawal = await fingerprint(
      brandFontDescription("TAJAWAL", 48),
      brandFontFile("TAJAWAL"),
      ARABIC,
    );
    expect(tajawal).not.toBe(await fingerprint("NoSuchFamily 48", undefined, ARABIC));
    // Poppins has no Arabic: Pango would borrow some installed font's letters for these words.
    expect(tajawal).not.toBe(
      await fingerprint(brandFontDescription("POPPINS", 48), brandFontFile("POPPINS"), ARABIC),
    );
  });

  it("sets words with Arabic in them in Tajawal, whatever the brand's fonts", async () => {
    expect(brandFontForText("POPPINS", "ENMO, your growth partner")).toBe("POPPINS");
    expect(brandFontForText("POPPINS", `ENMO - ${ARABIC}`)).toBe("TAJAWAL");
    expect(brandFontForText("SPACE_GROTESK", "١٢٣ نمو")).toBe("TAJAWAL");

    const frame = {
      data: Buffer.alloc(1080 * 1350 * 3, 40),
      info: { width: 1080, height: 1350, channels: 3 as const },
    };
    const style = {
      fonts: { display: "POPPINS" as const, body: "POPPINS" as const },
      palette: DEFAULT_VISUAL_STYLE.palette,
    };
    const overlay = {
      text: ARABIC,
      style: "headline" as const,
      position: "bottom" as const,
      align: "center" as const,
      scrim: "none" as const,
    };
    expect((await layoutOverlay(frame, overlay, style))!.font).toBe("TAJAWAL");
    expect((await layoutOverlay(frame, { ...overlay, text: "Growth" }, style))!.font).toBe(
      "POPPINS",
    );
  });

  it("keeps right-aligned Arabic on the right, every line of it", async () => {
    expect(startsRightToLeft(ARABIC)).toBe(true);
    expect(startsRightToLeft(`ENMO - ${ARABIC}`)).toBe(false);
    const frame = {
      data: Buffer.alloc(1080 * 1350 * 3, 40),
      info: { width: 1080, height: 1350, channels: 3 as const },
    };
    const placed = await layoutOverlay(
      frame,
      {
        text: "إنمو شريكك في النمو",
        style: "headline",
        position: "bottom",
        align: "right",
        scrim: "none",
      },
      { fonts: { display: "POPPINS", body: "POPPINS" }, palette: DEFAULT_VISUAL_STYLE.palette },
    );
    // The text layer: two lines at this size. The last line's ink must end at the right edge.
    const layer = placed!.composites.at(-1)!.input as Buffer;
    const { data, info } = await sharp(layer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let right = 0;
    for (let y = Math.floor(info.height * 0.6); y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        if (data[(y * info.width + x) * 4 + 3]! > 128) right = Math.max(right, x);
      }
    }
    expect(right / info.width).toBeGreaterThan(0.9);
  });
});
