import {
  PROFILE_LIMITS,
  compileBannedWords,
  type BrandKitColor,
  type BrandKitColorRole,
  type ManagerProfileInput,
  type ManagerProfileOutput,
} from "@enmo/shared";
import { clip, joinList, scrubBannedWords, sentence } from "./text";

/** The same site read for the same client, however often it is asked. */
export function profileSubject(input: ManagerProfileInput): unknown {
  return [input.brand.clientId, input.site.pageUrl];
}

const SLOTS: readonly BrandKitColorRole[] = [
  "primary",
  "secondary",
  "accent",
  "background",
  "text",
];

/** A colour the eye reads as a brand colour: not close to a grey. */
function isSaturated(hex: string): boolean {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) >= 40;
}

/** Slots the site names, then the most used saturated colours for primary and accent. */
function pickPalette(colors: readonly BrandKitColor[]): ManagerProfileOutput["palette"] {
  const named = new Map<BrandKitColorRole, string>();
  for (const color of colors) {
    if (color.role && !named.has(color.role)) named.set(color.role, color.hex);
  }
  const used = new Set(named.values());
  const spare = colors.filter((color) => isSaturated(color.hex) && !used.has(color.hex));
  // The next unused saturated colour, taken only for a slot the site doesn't name.
  const pick = (slot: BrandKitColorRole): string | null =>
    named.get(slot) ?? spare.shift()?.hex ?? null;
  return {
    primary: pick("primary"),
    secondary: named.get("secondary") ?? null,
    accent: pick("accent"),
    background: named.get("background") ?? null,
    text: named.get("text") ?? null,
  };
}

/** The renderer fonts the site's own fonts are, most used first: display from the first, body the next. */
function pickTypography(input: ManagerProfileInput): ManagerProfileOutput["typography"] {
  const shipped = input.site.fonts.flatMap((font) => (font.brandFont ? [font.brandFont] : []));
  const distinct = [...new Set(shipped)];
  return { display: distinct[0] ?? null, body: distinct[1] ?? distinct[0] ?? null };
}

function skillFileOf(input: ManagerProfileInput, output: ManagerProfileOutput): string {
  const { brand, site } = input;
  const name = site.siteName ?? brand.name;
  const about = site.description ?? site.paragraphs[0] ?? null;
  const palette = SLOTS.flatMap((slot) => {
    const hex = output.palette[slot];
    return hex ? [`${slot} ${hex}`] : [];
  });
  const fonts = site.fonts.map((font) => font.family);
  const lines = [`# ${brand.name}`, ""];
  lines.push(
    "## What the business does",
    about ? sentence(clip(about, 300)) : "Not stated on the site.",
    "",
  );
  if (site.headings.length > 0) {
    lines.push("## Words and claims", ...site.headings.slice(0, 6).map((h) => `- ${h}`), "");
  }
  lines.push("## How it sounds", output.voiceSummary, "");
  lines.push(
    "## Visual identity",
    palette.length > 0 ? `- Colours: ${joinList(palette)}` : "- Colours: none settled yet",
    fonts.length > 0 ? `- Fonts on the site: ${joinList(fonts)}` : "- Fonts: none found",
    "",
  );
  lines.push(
    "## Open questions",
    `- Who is ${name} for, and what should a customer do after seeing a post?`,
    "- Which claims on the site are safe to repeat in posts?",
  );
  if (brand.skillFile?.trim()) {
    lines.push("", "## Earlier notes", clip(brand.skillFile.trim(), 1200));
  }
  return lines.join("\n");
}

/** A first profile from what the scan found: deterministic, and only ever uses what the site has. */
export function mockProfile(input: ManagerProfileInput): ManagerProfileOutput {
  const { site, brand } = input;
  const palette = pickPalette(site.colors);
  const typography = pickTypography(input);
  const opening = site.paragraphs[0] ?? site.description ?? null;
  const voiceSummary = clip(
    [
      opening
        ? `The site speaks in short, direct lines, as in "${clip(opening, 120)}"`
        : `There is little copy on the site to judge the voice from.`,
      brand.brandVoice.trim()
        ? `The team's own guide still applies: ${clip(brand.brandVoice.trim(), 300)}`
        : "",
    ]
      .filter(Boolean)
      .map(sentence)
      .join(" "),
    PROFILE_LIMITS.voiceSummaryMaxChars,
  );
  const keywords = site.headings
    .flatMap((heading) => heading.split(/[^\p{L}\p{N}]+/u))
    .filter((word) => word.length > 3)
    .slice(0, 5)
    .map((word) => clip(word.toLowerCase(), PROFILE_LIMITS.keywordMaxChars));
  const output: ManagerProfileOutput = {
    voiceSummary,
    skillFile: "",
    palette,
    typography,
    keywords: [...new Set(keywords)],
  };
  output.skillFile = clip(skillFileOf(input, output), PROFILE_LIMITS.skillFileMaxChars);
  return scrubBannedWords(output, compileBannedWords(brand.bannedWords), ["palette", "typography"]);
}
