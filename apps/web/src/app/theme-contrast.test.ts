import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BELL_BADGE_CLASS } from "@/components/shell/bell-model";

/*
 * WCAG AA contrast (4.5:1 for normal-size text, 3:1 for the focus ring) of the colour pairings in
 * both appearances, read from globals.css: the @theme block is the dark appearance, and the
 * :root:not([data-theme="dark"]) block overrides it for light, the default. Also the hero surface,
 * whose white text sits on a gradient that is the same in both, and the bell's badge, whose
 * colours can come from Tailwind's own palette (read from its theme.css, OKLCH turned into sRGB).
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
const TAILWIND = readFileSync(
  new URL("../../node_modules/tailwindcss/theme.css", import.meta.url),
  "utf8",
);

/** OKLCH (lightness 0-1, chroma, hue in degrees) to sRGB, out-of-gamut channels clipped. */
function oklchToRgb(l: number, c: number, hue: number): Rgb {
  const a = c * Math.cos((hue * Math.PI) / 180);
  const b = c * Math.sin((hue * Math.PI) / 180);
  const lms = [
    (l + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    (l - 0.1055613458 * a - 0.0638541728 * b) ** 3,
    (l - 0.0894841775 * a - 1.291485548 * b) ** 3,
  ] as const;
  const linear = [
    4.0767416621 * lms[0] - 3.3077115913 * lms[1] + 0.2309699292 * lms[2],
    -1.2684380046 * lms[0] + 2.6097574011 * lms[1] - 0.3413193965 * lms[2],
    -0.0041960863 * lms[0] - 0.7034186147 * lms[1] + 1.707614701 * lms[2],
  ];
  return linear.map((value) => {
    const x = Math.min(1, Math.max(0, value));
    return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  }) as Rgb;
}

/** A colour by its utility name ("enmo", "red-700"): the appearance's token, else Tailwind's. */
function colour(name: string, palette: Record<string, string>): Rgb {
  if (palette[name]) return toRgb(palette[name]);
  const value = new RegExp(`--color-${name}:\\s*([^;]+);`).exec(TAILWIND)?.[1]?.trim();
  if (!value) throw new Error(`No colour named ${name}`);
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (short) return toRgb(`#${short[1]!.repeat(2)}${short[2]!.repeat(2)}${short[3]!.repeat(2)}`);
  if (/^#[0-9a-f]{6}$/i.test(value)) return toRgb(value);
  const oklch = /^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)$/.exec(value);
  if (!oklch) throw new Error(`Can't read --color-${name}: ${value}`);
  return oklchToRgb(Number(oklch[1]) / 100, Number(oklch[2]), Number(oklch[3]));
}
const darkTints = tints(darkBlock);
const lightTints = { ...darkTints, ...tints(lightBlock) };

describe("muted text on a translucent ground", () => {
  // A sent message's bubble and the Studio timeline's end card lay paper over the page at 5-6%.
  for (const [name, palette] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    it(`keeps 4.5:1 in the ${name} appearance`, () => {
      for (const surface of ["void", "panel", "raised"]) {
        const ground = over(toRgb(palette.paper!), 0.06, toRgb(palette[surface]!));
        expect(contrast(toRgb(palette.steel!), ground)).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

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
  // A count on a primary button (the Calendar's "Publishing plan"): the button's colours swapped.
  ["enmo", "on-enmo"],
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

describe("The bell's badge", () => {
  it("reads Tailwind's palette as the browser does", () => {
    // red-700 is #c10007 in Tailwind's own colour reference.
    expect(colour("red-700", {}).map(Math.round)).toEqual([193, 0, 7]);
  });

  describe.each([
    ["light", light],
    ["dark", dark],
  ])("in the %s appearance", (_name, palette) => {
    it.each(Object.entries(BELL_BADGE_CLASS))(
      "%s: its number is at least 4.5:1 on its ground",
      (_tone, classes) => {
        const ground = /\bbg-([a-z][a-z0-9-]*)/.exec(classes)?.[1];
        const text = /\btext-([a-z][a-z0-9-]*)/.exec(classes)?.[1];
        expect(ground && text, classes).toBeTruthy();
        expect(contrast(colour(text!, palette), colour(ground!, palette))).toBeGreaterThanOrEqual(
          4.5,
        );
      },
    );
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
