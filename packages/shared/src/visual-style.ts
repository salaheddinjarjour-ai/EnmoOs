import { z } from "zod";
import { deepFreeze } from "./internal";

export const HexColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Expected a #RRGGBB colour")
  .toUpperCase();
export type HexColor = z.infer<typeof HexColor>;

/** The brand fonts the renderers ship with (OFL TTFs in packages/providers/fonts). */
export const BrandFont = z.enum(["SPACE_GROTESK", "INTER", "JETBRAINS_MONO", "POPPINS", "TAJAWAL"]);
export type BrandFont = z.infer<typeof BrandFont>;

/** Tajawal is the one brand font with Arabic letters (it has Latin ones too). */
export const ARABIC_BRAND_FONT: BrandFont = "TAJAWAL";

/**
 * The least line pitch, in ems, for Arabic: its marks sit above and below the letters, so lines
 * set as tight as a Latin headline would run one line's hamza into the next line's letters.
 */
export const ARABIC_MIN_LINE_HEIGHT = 1.45;

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/u;

/** Whether `text` has any Arabic letter. */
export function hasArabic(text: string): boolean {
  return ARABIC_SCRIPT.test(text);
}

/** Digit groups a reader takes as one number: a phone number, a date, a long figure, or "+20". */
const GROUPED_NUMBER = /\+?\d+(?:[ .\-/]\d+)+|\+\d+/g;
const LEFT_TO_RIGHT_ISOLATE = "\u2066";
const POP_DIRECTIONAL_ISOLATE = "\u2069";
const NO_BREAK_SPACE = "\u00A0";

/**
 * Arabic text with a number made of groups ("واتساب: +20 111 173 3833"): the spaces between the
 * groups take the Arabic direction, so the groups show in reverse order ("173 111 20+"), and a
 * line can break between them. Each such number is set left to right in an isolate, its spaces
 * made no-break, so it reads as written and stays on one line. Other text is returned as it is.
 */
export function keepNumbersTogether(text: string): string {
  if (!hasArabic(text) || text.includes(LEFT_TO_RIGHT_ISOLATE)) return text;
  return text.replace(
    GROUPED_NUMBER,
    (number) =>
      `${LEFT_TO_RIGHT_ISOLATE}${number.replaceAll(" ", NO_BREAK_SPACE)}${POP_DIRECTIONAL_ISOLATE}`,
  );
}

const FIRST_STRONG =
  /[A-Za-z\u00C0-\u024F\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/u;

/** Whether `text` reads right to left: its first letter (Latin or Arabic) is Arabic. */
export function startsRightToLeft(text: string): boolean {
  const first = FIRST_STRONG.exec(text)?.[0];
  return first !== undefined && hasArabic(first);
}

/**
 * The font a piece of text is set in: the brand's own, unless the text has Arabic in it and that
 * font has no Arabic letters, when it is Tajawal (the other fonts would draw empty boxes).
 */
export function brandFontForText(font: BrandFont, text: string): BrandFont {
  return hasArabic(text) ? ARABIC_BRAND_FONT : font;
}

export const OverlayPosition = z.enum(["TOP", "CENTER", "BOTTOM"]);
export type OverlayPosition = z.infer<typeof OverlayPosition>;

/*
 * Every leaf has a default so that partial input and older JSON stored in Client.visualStyle
 * both parse into a complete token set. Updates replace the whole object.
 */
export const VisualStyleTokens = z.object({
  // Brand-neutral greys until the client's own colours are set: Enmo Green (#4ADE80) is ENMO's
  // action colour and must not end up in a client's renders by default.
  palette: z
    .object({
      primary: HexColor.default("#F5F5F4"),
      secondary: HexColor.default("#8B8B90"),
      accent: HexColor.default("#A8A29E"),
      background: HexColor.default("#060606"),
      text: HexColor.default("#F5F5F4"),
    })
    .prefault({}),
  typography: z
    .object({
      display: BrandFont.default("SPACE_GROTESK"),
      body: BrandFont.default("INTER"),
    })
    .prefault({}),
  /** Style keywords the Visual Director keeps consistent across shots. */
  keywords: z
    .array(z.string().trim().min(1).max(40))
    .max(12)
    .default(() => []),
  lighting: z.string().trim().max(200).default(""),
  /** Free-form art direction: photography style, subjects, composition. */
  imagery: z.string().trim().max(1000).default(""),
  /** Things renders must never show; folded into negative prompts. */
  avoid: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .default(() => []),
  /** Default placement for text overlays drawn by the Adapter. */
  overlay: z
    .object({
      position: OverlayPosition.default("BOTTOM"),
      scrim: z.boolean().default(true),
    })
    .prefault({}),
});
export type VisualStyleTokens = z.output<typeof VisualStyleTokens>;
export type VisualStyleTokensInput = z.input<typeof VisualStyleTokens>;

/** A fresh, mutable default token set. */
export function defaultVisualStyle(): VisualStyleTokens {
  return VisualStyleTokens.parse({});
}

export const DEFAULT_VISUAL_STYLE: Readonly<VisualStyleTokens> = deepFreeze(defaultVisualStyle());
