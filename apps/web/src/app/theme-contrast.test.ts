import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/*
 * WCAG AA contrast (4.5:1 for normal-size text) of the Enmo Green pairings in both appearances,
 * read from globals.css: the @theme block is the dark appearance, and the
 * :root:not([data-theme="dark"]) block overrides it for light, the default.
 */

const CSS = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const LIGHT_SELECTOR = ':root:not([data-theme="dark"]) {';

function tokens(block: string): Record<string, string> {
  const found: Record<string, string> = {};
  for (const match of block.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6})\s*;/gi)) {
    found[match[1]!] ??= match[2]!.toLowerCase();
  }
  return found;
}

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(value >> 16) +
    0.7152 * channel((value >> 8) & 255) +
    0.0722 * channel(value & 255)
  );
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

const lightStart = CSS.indexOf(LIGHT_SELECTOR);
const dark = tokens(CSS.slice(CSS.indexOf("@theme {"), lightStart));
const light = { ...dark, ...tokens(CSS.slice(lightStart, CSS.indexOf("\n}", lightStart))) };

/** [text, background] pairs: primary-button labels at rest and on hover, and green text. */
const PAIRS = [
  ["void", "enmo"],
  ["void", "enmo-hover"],
  ["enmo", "panel"],
  ["enmo", "void"],
] as const;

describe.each([
  ["light", light],
  ["dark", dark],
])("Enmo Green in the %s appearance", (_name, palette) => {
  it.each(PAIRS)("%s on %s is at least 4.5:1", (text, background) => {
    expect(palette[text], `--color-${text}`).toBeDefined();
    expect(palette[background], `--color-${background}`).toBeDefined();
    expect(contrast(palette[text]!, palette[background]!)).toBeGreaterThanOrEqual(4.5);
  });
});
