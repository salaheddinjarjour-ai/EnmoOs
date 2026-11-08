import { defaultVisualStyle, QUICK_IMAGE_MODESTY_RULE, type BrandContext } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { brandHash, brandSnapshot } from "./brand-snapshot";

function brand(overrides: Partial<BrandContext> = {}): BrandContext {
  return {
    clientId: "c1",
    name: "Layla Bakery",
    timezone: "Africa/Cairo",
    brandVoice: "Warm and plain.\nNever salesy.",
    bannedWords: ["cheap"],
    visualStyle: { ...defaultVisualStyle(), keywords: ["warm", "film grain"], avoid: ["alcohol"] },
    platforms: ["INSTAGRAM", "TIKTOK"],
    ...overrides,
  };
}

describe("the brand file written into a client's design project", () => {
  it("carries the profile and the rules that always hold", () => {
    const file = brandSnapshot(brand());
    expect(file.startsWith("# Layla Bakery: brand, from ENMO\n")).toBe(true);
    expect(file).toContain(QUICK_IMAGE_MODESTY_RULE);
    expect(file).toContain("Nothing made here is published by itself.");
    expect(file).toContain("Warm and plain.\nNever salesy.");
    expect(file).toContain("- cheap");
    expect(file).toContain("- Style: warm, film grain");
    expect(file).toContain("- Never show: alcohol");
    expect(file).toContain("- Instagram\n- TikTok");
  });

  it("says plainly what the profile doesn't hold", () => {
    const file = brandSnapshot(brand({ brandVoice: " ", bannedWords: [], platforms: [] }));
    expect(file).toContain("No voice guide on file yet.");
    expect(file).toContain("- None listed.");
    expect(file).toContain("- None switched on yet.");
  });

  it("keeps the discovery answers to one line each and to twelve of them", () => {
    const discovery = Array.from({ length: 20 }, (_, index) => ({
      section: "About",
      question: `Question ${index + 1}?`,
      answer: `Answer\n${index + 1}`,
    }));
    const file = brandSnapshot(brand({ discovery }));
    expect(file).toContain("- Question 1?: Answer 1");
    expect(file).toContain("- Question 12?: Answer 12");
    expect(file).not.toContain("Question 13?");
  });

  it("is the same file for the same profile, and a different one when the profile changes", () => {
    expect(brandHash(brandSnapshot(brand()))).toBe(brandHash(brandSnapshot(brand())));
    expect(brandHash(brandSnapshot(brand({ brandVoice: "Bold." })))).not.toBe(
      brandHash(brandSnapshot(brand())),
    );
  });
});
