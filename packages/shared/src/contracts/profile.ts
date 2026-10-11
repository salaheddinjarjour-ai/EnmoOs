import { z } from "zod";
import { compileBannedWords } from "../banned-words";
import { BrandFont, HexColor } from "../visual-style";
import { BrandContext } from "./common";
import type { Issue } from "./issues";

/*
 * MANAGER.profile contract (Phase 2, unit D). When a manager asks for a brand kit, code reads the
 * client's website (a guarded fetch, never the model) and boils the page down to a BrandKitExtraction:
 * the colours, fonts, logo candidates and the site's own words. The Manager turns that and the
 * discovery answers into a voice summary and a first skill file, and picks a palette and fonts from
 * what the site really uses. Nothing it writes reaches the client until a person accepts it.
 * Output follows the structured-output rules in ./common.ts; the business rules live in
 * validateProfile.
 */

export const PROFILE_LIMITS = {
  colors: 12,
  fonts: 8,
  logos: 8,
  images: 6,
  headings: 12,
  paragraphs: 12,
  headingChars: 200,
  paragraphChars: 400,
  voiceSummaryMaxChars: 1500,
  skillFileMaxChars: 8000,
  keywordsMax: 8,
  keywordMaxChars: 40,
} as const;

/* ─── What code read from the site (the agent's input, and the findings a person reviews) ──────── */

/** A palette slot the site itself names, e.g. a `--brand-primary` custom property. */
export const BrandKitColorRole = z.enum(["primary", "secondary", "accent", "background", "text"]);
export type BrandKitColorRole = z.infer<typeof BrandKitColorRole>;

export const BrandKitColor = z.object({
  hex: HexColor,
  /** How many times the page's CSS uses it. */
  uses: z.int().nonnegative(),
  /** The slot the site names it for, when it does. */
  role: BrandKitColorRole.nullable(),
  source: z.enum(["theme-color", "css-variable", "stylesheet"]),
});
export type BrandKitColor = z.infer<typeof BrandKitColor>;

export const BrandKitFont = z.object({
  family: z.string(),
  uses: z.int().nonnegative(),
  /** The font the renderers ship with that this one is, if it is one of them. */
  brandFont: BrandFont.nullable(),
});
export type BrandKitFont = z.infer<typeof BrandKitFont>;

export const BrandKitLogoKind = z.enum(["page-logo", "apple-touch-icon", "icon", "social-image"]);
export type BrandKitLogoKind = z.infer<typeof BrandKitLogoKind>;

export const BrandKitLogo = z.object({
  url: z.string(),
  kind: BrandKitLogoKind,
  alt: z.string().nullable(),
});
export type BrandKitLogo = z.infer<typeof BrandKitLogo>;

export const BrandKitImage = z.object({ url: z.string(), alt: z.string() });
export type BrandKitImage = z.infer<typeof BrandKitImage>;

export const BrandKitExtraction = z.object({
  /** Where the page was read, after any redirects. */
  pageUrl: z.string(),
  title: z.string().nullable(),
  siteName: z.string().nullable(),
  description: z.string().nullable(),
  /** The page's `lang`, e.g. "en" or "ar". */
  language: z.string().nullable(),
  colors: z.array(BrandKitColor).max(PROFILE_LIMITS.colors),
  fonts: z.array(BrandKitFont).max(PROFILE_LIMITS.fonts),
  logos: z.array(BrandKitLogo).max(PROFILE_LIMITS.logos),
  images: z.array(BrandKitImage).max(PROFILE_LIMITS.images),
  headings: z.array(z.string()).max(PROFILE_LIMITS.headings),
  paragraphs: z.array(z.string()).max(PROFILE_LIMITS.paragraphs),
  /** Style sheets read besides the page itself. */
  stylesheetsRead: z.int().nonnegative(),
});
export type BrandKitExtraction = z.infer<typeof BrandKitExtraction>;

/* ─── Input ─────────────────────────────────────────────────────────────────────────────────── */

export const ManagerProfileInput = z.object({
  /** The client as the team has it so far: voice, style, discovery answers and any skill file. */
  brand: BrandContext,
  /** Untrusted: the text of a public web page. */
  site: BrandKitExtraction,
});
export type ManagerProfileInput = z.infer<typeof ManagerProfileInput>;

/* ─── Output ────────────────────────────────────────────────────────────────────────────────── */

/** `#RRGGBB` as the model writes it; the validator holds it to the site's colours. */
const PaletteColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Expected a #RRGGBB colour");

export const ManagerProfileOutput = z.object({
  /** A paragraph on how the client sounds, written to become the brand voice. */
  voiceSummary: z.string(),
  /** Markdown: the client's first skill file. */
  skillFile: z.string(),
  /** Palette slots filled from the site's own colours; null where nothing on the site fits. */
  palette: z.object({
    primary: PaletteColor.nullable(),
    secondary: PaletteColor.nullable(),
    accent: PaletteColor.nullable(),
    background: PaletteColor.nullable(),
    text: PaletteColor.nullable(),
  }),
  /** The renderer fonts that match the site's; null where none does. */
  typography: z.object({ display: BrandFont.nullable(), body: BrandFont.nullable() }),
  keywords: z.array(z.string()),
});
export type ManagerProfileOutput = z.infer<typeof ManagerProfileOutput>;

/** Business rules the schema can't express (DESIGN §C): invented colours, banned words, empty drafts. */
export function validateProfile(output: ManagerProfileOutput, input: ManagerProfileInput): Issue[] {
  const issues: Issue[] = [];
  const voice = output.voiceSummary.trim();
  if (!voice) issues.push({ path: "voiceSummary", message: "Write the voice summary." });
  if (voice.length > PROFILE_LIMITS.voiceSummaryMaxChars) {
    issues.push({
      path: "voiceSummary",
      message: `Keep the voice summary under ${PROFILE_LIMITS.voiceSummaryMaxChars} characters.`,
    });
  }
  const skill = output.skillFile.trim();
  if (!skill) issues.push({ path: "skillFile", message: "Write the skill file." });
  if (skill.length > PROFILE_LIMITS.skillFileMaxChars) {
    issues.push({
      path: "skillFile",
      message: `Keep the skill file under ${PROFILE_LIMITS.skillFileMaxChars} characters.`,
    });
  }
  if (output.keywords.length > PROFILE_LIMITS.keywordsMax) {
    issues.push({ path: "keywords", message: `At most ${PROFILE_LIMITS.keywordsMax} keywords.` });
  }
  output.keywords.forEach((keyword, i) => {
    if (!keyword.trim() || keyword.length > PROFILE_LIMITS.keywordMaxChars) {
      issues.push({
        path: `keywords[${i}]`,
        message: `A keyword is one to ${PROFILE_LIMITS.keywordMaxChars} characters.`,
      });
    }
  });

  const found = new Set(input.site.colors.map((color) => color.hex.toUpperCase()));
  for (const [slot, hex] of Object.entries(output.palette)) {
    if (hex !== null && !found.has(hex.toUpperCase())) {
      issues.push({
        path: `palette.${slot}`,
        message: `${hex} is not a colour found on the site; use one of ${[...found].join(", ") || "none (set it to null)"}, or null.`,
      });
    }
  }
  const siteFonts = new Set(
    input.site.fonts.flatMap((font) => (font.brandFont ? [font.brandFont] : [])),
  );
  for (const slot of ["display", "body"] as const) {
    const font = output.typography[slot];
    if (font !== null && !siteFonts.has(font)) {
      issues.push({
        path: `typography.${slot}`,
        message: `${font} is not one of the fonts the site uses; use ${[...siteFonts].join(", ") || "null"}, or null.`,
      });
    }
  }

  const banned = compileBannedWords(input.brand.bannedWords);
  if (banned.terms.length > 0) {
    for (const hit of banned.scan(output)) {
      issues.push({
        path: hit.path,
        message: `Contains the banned word "${hit.term}"; rephrase without it.`,
      });
    }
  }
  return issues;
}
