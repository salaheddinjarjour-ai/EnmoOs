import { describe, expect, it } from "vitest";
import { BrandFont } from "@enmo/shared";
import { BRAND_FONT_FACES, brandFontStack } from "../src/fonts";
import { overlayType } from "../src/layout";

describe("reel fonts", () => {
  it("has a face for every brand font, each from its own file", () => {
    const files = BrandFont.options.map((font) => BRAND_FONT_FACES[font].file);
    expect(new Set(files).size).toBe(BrandFont.options.length);
  });

  it("puts Tajawal after the brand's own face, so Arabic letters never fall to a system font", () => {
    const stack = brandFontStack("POPPINS");
    expect(
      stack.startsWith('"ENMO Poppins", var(--font-poppins-file, Poppins), "ENMO Tajawal"'),
    ).toBe(true);
    expect(stack.indexOf("Poppins")).toBeLessThan(stack.indexOf("Tajawal"));
    expect(brandFontStack("TAJAWAL")).toBe(
      '"ENMO Tajawal", var(--font-tajawal-file, Tajawal), ui-sans-serif, system-ui, sans-serif',
    );
  });

  it("sets an overlay with Arabic in it in Tajawal, as the stills are", () => {
    const fonts = { display: "POPPINS" as const, body: "POPPINS" as const };
    const overlay = { style: "headline" as const, position: "bottom" as const };
    expect(overlayType({ ...overlay, text: "Growth, by design" }, fonts).font).toBe("POPPINS");
    const arabic = overlayType({ ...overlay, text: "إنمو شريك النمو" }, fonts);
    expect(arabic.font).toBe("TAJAWAL");
    // Room between lines for the marks above and below Arabic letters.
    expect(arabic.lineHeight).toBeGreaterThanOrEqual(1.45);
  });
});
