import { z } from "zod";
import type { Platform } from "./enums";
import type { BrandFont } from "./visual-style";

/*
 * A client's discovery questionnaire: the answers the team collects in the first meeting, kept on
 * the client as they were given (Client.discovery). The team fills a sheet and exports it as CSV;
 * parseDiscoveryCsv reads that export, and profileFromDiscovery turns the answers it recognises
 * into a first draft of the client's profile (voice, style, fonts, colours, platforms). The agents
 * see the answers themselves too, in the brand block.
 */

export const DISCOVERY_LIMITS = {
  answers: 200,
  section: 120,
  question: 600,
  answer: 4000,
  source: 200,
} as const;

export const DiscoveryAnswer = z.object({
  /** The questionnaire's category ("Brand Overview"); "" when it has none. */
  section: z.string().trim().max(DISCOVERY_LIMITS.section),
  question: z.string().trim().min(1).max(DISCOVERY_LIMITS.question),
  /** As the client gave it; "" when the row was left empty. */
  answer: z.string().trim().max(DISCOVERY_LIMITS.answer),
});
export type DiscoveryAnswer = z.infer<typeof DiscoveryAnswer>;

export const ClientDiscovery = z.object({
  /** Where the answers came from, such as the CSV's file name. */
  source: z.string().trim().max(DISCOVERY_LIMITS.source),
  importedAt: z.iso.datetime({ offset: true }),
  answers: z.array(DiscoveryAnswer).min(1).max(DISCOVERY_LIMITS.answers),
});
export type ClientDiscovery = z.infer<typeof ClientDiscovery>;

export class DiscoveryCsvError extends Error {
  override readonly name = "DiscoveryCsvError";
}

/** CSV rows (RFC 4180): quoted fields may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/**
 * The answers in a questionnaire export: one per row that has a question, under the last section
 * named above it. The header row names the columns (Category, Question…, Client Response…): a
 * file without a Question column isn't the questionnaire.
 */
export function parseDiscoveryCsv(text: string): DiscoveryAnswer[] {
  if (text.includes("\uFFFD")) {
    throw new DiscoveryCsvError(
      'The file isn\'t UTF-8, so its Arabic would be lost. Save the sheet as "CSV UTF-8" and try again.',
    );
  }
  const rows = parseCsv(text);
  // A title row such as "Discovery Questionnaire" mentions questions too: the header is the row
  // that names both the question and the answer columns.
  const headerIndex = rows.findIndex(
    (cells) =>
      cells.some((cell) => /question/i.test(cell)) &&
      cells.some((cell) => /response|answer|notes/i.test(cell)),
  );
  if (headerIndex < 0) {
    throw new DiscoveryCsvError(
      "No Question and Answer columns found. Export the questionnaire sheet, header row included, as CSV.",
    );
  }
  const header = rows[headerIndex]!.map((cell) => cell.toLowerCase());
  const find = (pattern: RegExp, fallback: number) => {
    const index = header.findIndex((cell) => pattern.test(cell));
    return index >= 0 ? index : fallback;
  };
  const columns = {
    section: find(/categor|section|topic/, 0),
    question: find(/question/, 1),
    answer: find(/response|answer|notes/, 2),
  };
  const answers: DiscoveryAnswer[] = [];
  let section = "";
  for (const cells of rows.slice(headerIndex + 1)) {
    const cell = (index: number) => (cells[index] ?? "").replace(/\s+/g, " ").trim();
    if (cell(columns.section)) section = cell(columns.section);
    const question = cell(columns.question);
    if (!question) continue;
    answers.push({
      section: section.slice(0, DISCOVERY_LIMITS.section),
      question: question.slice(0, DISCOVERY_LIMITS.question),
      answer: (cells[columns.answer] ?? "").trim().slice(0, DISCOVERY_LIMITS.answer),
    });
  }
  if (answers.length === 0) {
    throw new DiscoveryCsvError("No questions found. Export the questionnaire sheet as CSV.");
  }
  return answers.slice(0, DISCOVERY_LIMITS.answers);
}

/** An answer that says nothing: blank, a dash, "N/A", "Not specified", "None". */
export function isBlankAnswer(answer: string): boolean {
  return /^(?:-+|n\/?a|none|not specified|nothing specific)?\.?$/i.test(answer.trim());
}

export type DiscoveryPaletteSlot = "primary" | "secondary" | "accent" | "background" | "text";

/** One colour of the palette a questionnaire suggests. */
export interface DiscoveryPaletteColor {
  /** #RRGGBB. */
  hex: string;
  /**
   * The colour as the questionnaire named it; null for a code given without a name, or for a text
   * colour picked to read on the background.
   */
  name: string | null;
  /** Guessed from the name, not a code the client gave. */
  guessed: boolean;
}

export type DiscoveryPalette = Partial<Record<DiscoveryPaletteSlot, DiscoveryPaletteColor>>;

/** What profileFromDiscovery could fill in; anything it didn't recognise is left out. */
export interface DiscoveryProfile {
  name?: string;
  brandVoice?: string;
  keywords?: string[];
  imagery?: string;
  avoid?: string[];
  typography?: { display: BrandFont; body: BrandFont };
  platforms?: Platform[];
  /** Platforms the client asked for that EnmoOS doesn't post to ("LinkedIn", "X"), in its order. */
  otherPlatforms?: string[];
  /** The brand colours answer as given, when there is one. */
  colorsNamed?: string;
  /** A starting palette from that answer, when it names colours or codes we can read. */
  palette?: DiscoveryPalette;
}

/** The first answered question matching `pattern`, leaving out the answers in `skip`. */
function answerTo(
  answers: readonly DiscoveryAnswer[],
  pattern: RegExp,
  skip: ReadonlySet<string> = new Set(),
): string | undefined {
  return answers
    .filter((item) => pattern.test(item.question) && !isBlankAnswer(item.answer))
    .map((item) => item.answer.replace(/\s+/g, " ").trim())
    .find((answer) => !skip.has(answer));
}

/** "A modern, premium and bold direction." → ["modern", "premium", "bold"]. */
function phrases(answer: string, max: number, maxLength: number): string[] {
  return answer
    .split(/,|;|\band\b/i)
    .map((part) =>
      part
        .trim()
        .replace(/^(?:a|an|the)\s+/i, "")
        .replace(/\s+(?:direction|style|look)\.?$/i, "")
        .replace(/[.\s]+$/, ""),
    )
    .filter((part) => part.length > 0 && part.length <= maxLength)
    .slice(0, max);
}

const FONT_NAMES: ReadonlyArray<[RegExp, BrandFont]> = [
  [/poppins/i, "POPPINS"],
  [/space\s*grotesk/i, "SPACE_GROTESK"],
  [/\binter\b/i, "INTER"],
  [/jetbrains/i, "JETBRAINS_MONO"],
  [/tajawal/i, "TAJAWAL"],
];

const PLATFORM_NAMES: ReadonlyArray<[RegExp, Platform]> = [
  [/instagram/i, "INSTAGRAM"],
  [/facebook/i, "FACEBOOK"],
  [/tiktok/i, "TIKTOK"],
];

/** Platforms a questionnaire asks for that EnmoOS doesn't post to: named for the team, not dropped. */
const OTHER_PLATFORM_NAMES: ReadonlyArray<[RegExp, string]> = [
  [/linked\s*in/i, "LinkedIn"],
  // "X" only as an item of the list: not the "x" of "3 x posts" or "1080 x 1080".
  [/(?:^|[,;/&]|\band\b)\s*x\s*(?:$|[,;/&().]|\band\b)|twitter|x\.com/i, "X"],
  [/youtube/i, "YouTube"],
  [/behance/i, "Behance"],
  [/snap\s*chat/i, "Snapchat"],
  [/pinterest/i, "Pinterest"],
  [/\bthreads\b/i, "Threads"],
  [/dribbble/i, "Dribbble"],
  [/whats\s*app/i, "WhatsApp"],
  [/telegram/i, "Telegram"],
];

/** The names `table` finds in `text`, in the order the text gives them. */
function namedIn<T>(text: string, table: ReadonlyArray<[RegExp, T]>): T[] {
  return table
    .map(([pattern, value]) => ({ value, at: text.search(pattern) }))
    .filter((found) => found.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((found) => found.value);
}

/**
 * Voice guide lines, in this order, from the answers that say how the brand speaks. What it sells
 * and how it is positioned stay with the answers (the agents read those too), out of the voice.
 */
const VOICE_LINES: ReadonlyArray<[string, RegExp]> = [
  ["Tone", /tone of voice|\btone\b|brand voice|how should .* (?:sound|speak)/i],
  ["Personality", /personality/i],
  ["Never say", /words, phrases,? or claims/i],
  ["Mandatory wording", /mandatory claims|disclaimers/i],
];

/* ─── Colours ───────────────────────────────────────────────────────────────────────────────── */

/** A guess for each colour name briefs use; the words in COLOR_SHADES before it shift it. */
const COLOR_GUESSES: Readonly<Record<string, string>> = {
  black: "#000000",
  white: "#FFFFFF",
  grey: "#808080",
  gray: "#808080",
  silver: "#C0C0C0",
  charcoal: "#36454F",
  red: "#D32F2F",
  maroon: "#800000",
  burgundy: "#800020",
  orange: "#F57C00",
  yellow: "#FBC02D",
  gold: "#C9A227",
  green: "#2E7D32",
  olive: "#708238",
  lime: "#7CB342",
  mint: "#98D7C2",
  teal: "#00897B",
  turquoise: "#1ABC9C",
  cyan: "#00ACC1",
  blue: "#1E63D6",
  navy: "#1F2A5C",
  purple: "#6A1B9A",
  violet: "#7E57C2",
  lavender: "#B39DDB",
  pink: "#E91E63",
  magenta: "#C2185B",
  coral: "#FF7F50",
  peach: "#FFCBA4",
  brown: "#795548",
  beige: "#E8DCC4",
  cream: "#FFF8E1",
  ivory: "#FFFFF0",
  sand: "#D8C3A5",
};

/** How a word before a colour name shifts the guess: towards white, black or mid grey, and how far. */
const COLOR_SHADES: Readonly<Record<string, [target: number, amount: number]>> = {
  light: [255, 0.45],
  pale: [255, 0.6],
  dark: [0, 0.4],
  deep: [0, 0.3],
  almost: [128, 0.135],
  near: [128, 0.135],
  off: [128, 0.135],
};

const CODE = /#([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z])/i;
const CODES = new RegExp(CODE.source, "gi");

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex(values: readonly number[]): string {
  const part = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${values.map(part).join("")}`.toUpperCase();
}

/** "Almost Black" → #111111: a guess at a colour from its name; null for a name we don't know. */
export function guessColor(name: string): string | null {
  const words = name.toLowerCase().split(/[^a-z]+/);
  const at = words.findIndex((word) => Object.hasOwn(COLOR_GUESSES, word));
  if (at < 0) return null;
  let rgb = channels(COLOR_GUESSES[words[at]!]!);
  for (const word of words.slice(0, at)) {
    if (!Object.hasOwn(COLOR_SHADES, word)) continue;
    const [target, amount] = COLOR_SHADES[word]!;
    rgb = rgb.map((value) => value + (target - value) * amount) as typeof rgb;
  }
  return toHex(rgb);
}

/** Black, white, greys and creams: the colours a background or text is set in. */
function isNeutral(hex: string): boolean {
  const rgb = channels(hex);
  return Math.max(...rgb) - Math.min(...rgb) < 40;
}

function isDark(hex: string): boolean {
  const [r, g, b] = channels(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

/** "Blue (#0A3E9E)" → the code, if any, and the words around it as its name. */
function readColor(part: string): { code: string | null; name: string } {
  const code = CODE.exec(part)?.[1] ?? null;
  const name = part
    .replace(CODE, "")
    .replace(/[()[\]:/=]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s–—-]+|[\s–—-]+$/g, "");
  return { code, name };
}

/**
 * A starting palette from the brand colours answer, in the order it names them: colours for
 * primary, secondary and accent, the first neutral for the background and the second for text (or
 * one that reads on that background). Codes the client wrote are kept as given; the rest are
 * guesses from the names, marked as such. Null when it names nothing we can read.
 */
export function paletteFromAnswer(answer: string): DiscoveryPalette | null {
  const colors: DiscoveryPaletteColor[] = [];
  const add = ({ code, name }: { code: string | null; name: string }) => {
    if (code) {
      const hex = code.length === 3 ? [...code].map((c) => c + c).join("") : code;
      colors.push({ hex: `#${hex}`.toUpperCase(), name: name || null, guessed: false });
    } else if (name && name.length <= 40) {
      const hex = guessColor(name);
      if (hex) colors.push({ hex, name, guessed: true });
    }
  };
  for (const item of answer.split(/[,;\n&]|\band\b/i)) {
    // A slash joins a name and its code ("Blue / #0A3E9E") or lists colours ("Navy / Gold"): an
    // item with one code is one colour; otherwise each name takes the code right after it.
    const parts = (item.match(CODES)?.length ?? 0) === 1 ? [item] : item.split("/");
    for (let i = 0; i < parts.length; i += 1) {
      const color = readColor(parts[i]!);
      const next = i + 1 < parts.length ? readColor(parts[i + 1]!) : null;
      if (!color.code && next?.code && !next.name) {
        add({ code: next.code, name: color.name });
        i += 1;
      } else add(color);
    }
  }
  if (colors.length === 0) return null;

  const palette: DiscoveryPalette = {};
  const neutrals = colors.filter((color) => isNeutral(color.hex));
  const colourful = colors.filter((color) => !isNeutral(color.hex));
  const [background, text, ...moreNeutrals] = neutrals;
  const brand = [...colourful, ...moreNeutrals];
  (["primary", "secondary", "accent"] as const).forEach((slot, index) => {
    if (brand[index]) palette[slot] = brand[index];
  });
  if (background) {
    palette.background = background;
    palette.text = text ?? {
      hex: isDark(background.hex) ? "#FFFFFF" : "#111111",
      name: null,
      guessed: true,
    };
  }
  return palette;
}

/**
 * A first draft of the client's profile from its discovery answers, for the questionnaire the
 * team uses (matched on the questions' wording). Only what was answered is filled.
 */
export function profileFromDiscovery(answers: readonly DiscoveryAnswer[]): DiscoveryProfile {
  const profile: DiscoveryProfile = {};

  const name = answerTo(answers, /official brand name|brand name/i);
  if (name) profile.name = name.slice(0, 120);

  // One question can match two lines ("the brand personality and tone of voice"): its answer goes
  // into the voice once.
  const said = new Set<string>();
  const voice = VOICE_LINES.flatMap(([label, pattern]) => {
    const answer = answerTo(answers, pattern, said);
    if (!answer) return [];
    said.add(answer);
    return [`${label}: ${answer}`];
  });
  if (voice.length > 0) profile.brandVoice = voice.join("\n").slice(0, 10_000);

  const style = answerTo(answers, /desired visual style/i);
  if (style) profile.keywords = phrases(style, 12, 40);

  const imagery = [
    answerTo(answers, /photography or imagery/i),
    answerTo(answers, /image-led|typography-led/i),
  ].filter((part): part is string => Boolean(part));
  if (imagery.length > 0) profile.imagery = imagery.join(" ").slice(0, 1000);

  const avoid = answerTo(answers, /visual styles? .*avoid|styles? .*never be used/i);
  if (avoid && !/^no$/i.test(avoid)) profile.avoid = phrases(avoid, 20, 80);

  const fonts = answerTo(answers, /fonts|typefaces/i);
  if (fonts) {
    // Every font we ship that it names, in its order: the first for headlines, the next for body.
    const [display, body] = namedIn(fonts, FONT_NAMES);
    if (display) profile.typography = { display, body: body ?? display };
  }

  const colors = answerTo(answers, /brand colou?rs|official colou?rs|colou?r palette/i);
  if (colors) {
    profile.colorsNamed = colors.slice(0, 200);
    const palette = paletteFromAnswer(colors);
    if (palette) profile.palette = palette;
  }

  const platforms = answerTo(answers, /which platforms/i);
  if (platforms) {
    const named = PLATFORM_NAMES.filter(([pattern]) => pattern.test(platforms));
    if (named.length > 0) profile.platforms = named.map(([, platform]) => platform);
    const others = namedIn(platforms, OTHER_PLATFORM_NAMES);
    if (others.length > 0) profile.otherPlatforms = others;
  }

  return profile;
}

/** The answers worth showing an agent: answered ones, each cut to `maxLength`. */
export function answeredDiscovery(
  answers: readonly DiscoveryAnswer[],
  maxLength = 500,
): DiscoveryAnswer[] {
  return answers
    .filter((item) => !isBlankAnswer(item.answer))
    .map((item) => ({
      ...item,
      answer:
        item.answer.length > maxLength ? `${item.answer.slice(0, maxLength - 1)}…` : item.answer,
    }));
}
