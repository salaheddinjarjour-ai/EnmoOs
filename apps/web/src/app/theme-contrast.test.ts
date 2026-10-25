import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * WCAG AA contrast (4.5:1 for normal-size text, 3:1 for the focus ring) of the colour pairings in
 * both appearances, read from globals.css: the @theme block is the dark appearance, and the
 * :root:not([data-theme="dark"]) block overrides it for light, the default. Also the hero surface,
 * whose white text sits on a gradient that is the same in both.
 */

const CSS = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const LIGHT_SELECTOR = ':root:not([data-theme="dark"]) {';

type Rgb = [number, number, number];

function tokens(block: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
    found[match[1]!] ??= match[2]!.toLowerCase();
  }
  return found;
}

/** Translucent tokens, e.g. --color-enmo-soft: rgb(21 119 59 / 0.1). */
function tints(block: string): Record<string, { rgb: Rgb; alpha: number }> {
  const found: Record<string, { rgb: Rgb; alpha: number }> = {};
  for (const match of block.matchAll(
    /--color-([a-z-]+):\s*rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([\d.]+)\s*\)\s*;/gi,
  )) {
    found[match[1]!] ??= {
      rgb: [Number(match[2]), Number(match[3]), Number(match[4])],
      alpha: Number(match[5]),
    };
  }
  return found;
}

function toRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

function over(top: Rgb, alpha: number, bottom: Rgb): Rgb {
  return top.map((value, index) => value * alpha + bottom[index]! * (1 - alpha)) as Rgb;
}

const lightStart = CSS.indexOf(LIGHT_SELECTOR);
const darkBlock = CSS.slice(CSS.indexOf("@theme {"), lightStart);
const lightBlock = CSS.slice(lightStart, CSS.indexOf("\n}", lightStart));
const dark = tokens(darkBlock);
const light = { ...dark, ...tokens(lightBlock) };
const darkTints = tints(darkBlock);
const lightTints = { ...darkTints, ...tints(lightBlock) };

/** [text, background] pairs: text on the surfaces, primary-button labels, and green text. */
const PAIRS = [
  ["paper", "void"],
  ["paper", "panel"],
  ["paper", "raised"],
  ["steel", "void"],
  ["steel", "panel"],
  ["steel", "raised"],
  ["on-enmo", "enmo"],
  ["on-enmo", "enmo-hover"],
  ["enmo", "panel"],
  ["enmo", "raised"],
  ["enmo", "void"],
] as const;

describe.each([
  ["light", light, lightTints],
  ["dark", dark, darkTints],
])("The %s appearance", (_name, palette, tint) => {
  it.each(PAIRS)("%s on %s is at least 4.5:1", (text, background) => {
    expect(palette[text], `--color-${text}`).toBeDefined();
    expect(palette[background], `--color-${background}`).toBeDefined();
    expect(contrast(toRgb(palette[text]!), toRgb(palette[background]!))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it.each(["panel", "raised", "void"] as const)(
    "green text on its soft tint over %s (chips, badges) is at least 4.5:1",
    (surface) => {
      const soft = tint["enmo-soft"];
      expect(soft, "--color-enmo-soft").toBeDefined();
      const background = over(soft!.rgb, soft!.alpha, toRgb(palette[surface]!));
      expect(contrast(toRgb(palette.enmo!), background)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(["panel", "void"] as const)("the green focus ring on %s is at least 3:1", (surface) => {
    expect(contrast(toRgb(palette.enmo!), toRgb(palette[surface]!))).toBeGreaterThanOrEqual(3);
  });
});

describe("The hero surface", () => {
  const gradient = /linear-gradient\(120deg,([^;]+?)\);/.exec(CSS)?.[1] ?? "";
  const stops = [...gradient.matchAll(/#[0-9a-f]{6}/gi)].map((match) => toRgb(match[0]));
  const WHITE: Rgb = [255, 255, 255];

  it("has the gradient's three stops", () => {
    expect(stops).toHaveLength(3);
  });

  it.each([0, 1, 2])("white text on stop %i is at least 4.5:1", (index) => {
    expect(contrast(WHITE, stops[index]!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([0, 1, 2])("85% white (labels) on stop %i is at least 4.5:1", (index) => {
    expect(contrast(over(WHITE, 0.85, stops[index]!), stops[index]!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([0, 1, 2])("the mint highlight on stop %i is at least 4.5:1", (index) => {
    expect(contrast(toRgb(light["enmo-mint"]!), stops[index]!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(toRgb(dark["enmo-mint"]!), stops[index]!)).toBeGreaterThanOrEqual(4.5);
  });
});
