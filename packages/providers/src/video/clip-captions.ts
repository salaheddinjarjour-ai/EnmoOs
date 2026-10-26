import {
  cleanCaptionText,
  hasArabic,
  startsRightToLeft,
  type BrandFont,
  type CaptionWord,
  type VisualStyleTokens,
} from "@enmo/shared";
import { VIDEO_SAFE_ZONE, VIDEO_SIZE } from "./ffmpeg-overlay";

/*
 * Word-by-word captions for a rendered clip, written as an ASS subtitle file that ffmpeg burns in
 * with libass. libass shapes Arabic (letters join inside a word) and runs a line right to left,
 * which drawtext line by line cannot promise. The words come from the transcript untouched: a page
 * shows a few of them together, and the word being spoken is lit in the brand's colour, one event
 * per word. Nothing is added, respelled or dropped, and letters are never spaced or split.
 */

/** A page holds at most this many words, or this many letters, so it fits on one or two lines. */
export const CAPTION_PAGE_WORDS = 4;
export const CAPTION_PAGE_LETTERS = 22;
/** A silence this long starts a new page. */
export const CAPTION_PAGE_GAP_MS = 600;
/** A word is lit for at least this long, so a very short one still shows. */
const MIN_EVENT_MS = 40;

const TERMINAL = /[.!?…؟۔]["'”’)\]»]*$/u;

export interface CaptionPage {
  words: CaptionWord[];
}

/** The words in pages: by count, by letters, at a pause, and after a sentence's closing mark. */
export function captionPages(words: readonly CaptionWord[]): CaptionPage[] {
  const pages: CaptionPage[] = [];
  let current: CaptionWord[] = [];
  let letters = 0;
  for (const word of words) {
    const size = Array.from(word.text).length;
    const previous = current[current.length - 1];
    const full =
      current.length >= CAPTION_PAGE_WORDS ||
      (current.length > 0 && letters + 1 + size > CAPTION_PAGE_LETTERS) ||
      (previous !== undefined &&
        (word.startMs - previous.endMs >= CAPTION_PAGE_GAP_MS || TERMINAL.test(previous.text)));
    if (full) {
      pages.push({ words: current });
      current = [];
      letters = 0;
    }
    letters += (current.length > 0 ? 1 : 0) + size;
    current.push(word);
  }
  if (current.length > 0) pages.push({ words: current });
  return pages;
}

/**
 * The family libass looks the brand font up by (the file's own family name, from the font's name
 * table) and whether to ask for its bold face; the file is copied into the scratch directory and
 * found with fontsdir.
 */
export const CAPTION_FONT_FACE: Readonly<Record<BrandFont, { family: string; bold: boolean }>> = {
  SPACE_GROTESK: { family: "Space Grotesk", bold: true },
  INTER: { family: "Inter SemiBold", bold: false },
  JETBRAINS_MONO: { family: "JetBrains Mono", bold: false },
  POPPINS: { family: "Poppins SemiBold", bold: false },
  TAJAWAL: { family: "Tajawal", bold: true },
};

/** Fallback when the brand's colours are too pale to stand out from the white words. */
const FALLBACK_HIGHLIGHT = "#FFD84A";

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** The colour of the word being spoken: the brand's primary or accent, unless it is near white. */
export function captionHighlight(palette: VisualStyleTokens["palette"]): string {
  for (const colour of [palette.primary, palette.accent]) {
    if (/^#[0-9A-Fa-f]{6}$/.test(colour) && luminance(colour) < 0.5) return colour.toUpperCase();
  }
  return FALLBACK_HIGHLIGHT;
}

/** "#RRGGBB" → ASS's "BBGGRR". */
function assColour(hex: string): string {
  return `${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();
}

/** Seconds as ASS reads them: H:MM:SS.cc. */
function assTime(ms: number): string {
  const centis = Math.round(Math.max(0, ms) / 10);
  const h = Math.floor(centis / 360_000);
  const m = Math.floor((centis % 360_000) / 6_000);
  const s = Math.floor((centis % 6_000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(centis % 100).padStart(2, "0")}`;
}

/**
 * A word as ASS text: braces and backslashes would start an override tag, so they are swapped out,
 * and line breaks and other control characters would end the Dialogue line and let the rest start
 * a new line of the script (a "[V4+ Styles]" section, a "Style:" row), so they become a space.
 */
function assText(text: string): string {
  return cleanCaptionText(text).replace(/\{/g, "(").replace(/\}/g, ")").replace(/\\/g, "/");
}

/** Right-to-left mark: makes a line that starts with a Latin word still run right to left. */
const RLM = "‏";

export interface CaptionTrackInput {
  words: readonly CaptionWord[];
  /** The clip's language as the transcript gave it ("ar"); decides the direction with the words. */
  language: string | null;
  font: BrandFont;
  palette: VisualStyleTokens["palette"];
}

export interface CaptionTrack {
  /** The .ass file's text. */
  ass: string;
  /** Whether lines run right to left. */
  rtl: boolean;
  pages: readonly CaptionPage[];
}

/** Whether the clip's lines run right to left: the language says so, or its first words are Arabic. */
export function captionsRunRightToLeft(
  words: readonly CaptionWord[],
  language: string | null,
): boolean {
  if (language?.toLowerCase().startsWith("ar")) return true;
  const text = words.map((word) => word.text).join(" ");
  return hasArabic(text) && startsRightToLeft(text);
}

/**
 * The captions as an ASS file for a 1080×1920 clip. One event per word: its page's words on
 * screen, the word being spoken lit, shown from when it starts until the next word does (a page's
 * last word until it ends). Encoding -1 asks libass to find each line's direction by itself, and
 * Arabic clips begin every line with a right-to-left mark so a Latin first word can't turn it.
 */
export function buildCaptionTrack(input: CaptionTrackInput): CaptionTrack {
  const rtl = captionsRunRightToLeft(input.words, input.language);
  const pages = captionPages(input.words);
  const face = CAPTION_FONT_FACE[input.font];
  const { width, height } = VIDEO_SIZE;
  const marginSide = Math.round(width * VIDEO_SAFE_ZONE.left * 1.5);
  const marginBottom = Math.round(height * 0.21);
  const highlight = assColour(captionHighlight(input.palette));

  const events: string[] = [];
  for (const page of pages) {
    page.words.forEach((word, i) => {
      const next = page.words[i + 1];
      const startMs = word.startMs;
      const endMs = Math.max(next ? next.startMs : word.endMs, startMs + MIN_EVENT_MS);
      const text = page.words
        .map((other, j) =>
          j === i ? `{\\1c&H${highlight}&}${assText(other.text)}{\\r}` : assText(other.text),
        )
        .join(" ");
      events.push(
        `Dialogue: 0,${assTime(startMs)},${assTime(endMs)},Caption,,0,0,0,,${rtl ? RLM : ""}${text}`,
      );
    });
  }

  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    // White words with a dark outline read on any footage. Spacing stays 0: spaced letters don't join.
    `Style: Caption,${face.family},88,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,${face.bold ? -1 : 0},0,0,0,100,100,0,0,1,6,2,2,${marginSide},${marginSide},${marginBottom},-1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\n");
  return { ass, rtl, pages };
}
