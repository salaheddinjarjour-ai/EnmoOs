import { z } from "zod";
import type { Platform } from "./enums";
import type { BrandFont } from "./visual-style";

/*
 * A client's discovery questionnaire: the answers the team collects in the first meeting, kept on
 * the client as they were given (Client.discovery). The team fills a sheet and exports it as CSV;
 * parseDiscoveryCsv reads that export, and profileFromDiscovery turns the answers it recognises
 * into a first draft of the client's profile (voice, style, fonts, platforms). The agents see the
 * answers themselves too, in the brand block.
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

/** What profileFromDiscovery could fill in; anything it didn't recognise is left out. */
export interface DiscoveryProfile {
  name?: string;
  brandVoice?: string;
  keywords?: string[];
  imagery?: string;
  avoid?: string[];
  typography?: { display: BrandFont; body: BrandFont };
  platforms?: Platform[];
}

/** The first answered question matching `pattern`. */
function answerTo(answers: readonly DiscoveryAnswer[], pattern: RegExp): string | undefined {
  const found = answers.find((item) => pattern.test(item.question) && !isBlankAnswer(item.answer));
  return found?.answer.replace(/\s+/g, " ").trim();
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

/** Voice guide lines, in this order, from the answers that describe how the brand speaks. */
const VOICE_LINES: ReadonlyArray<[string, RegExp]> = [
  ["What it offers", /what does .* offer|main products|services\?/i],
  ["Value proposition", /value proposition/i],
  ["Should be seen as", /perceived/i],
  ["Personality", /personality/i],
  ["Always get across", /values or messages|always be communicated/i],
  ["What sets it apart", /different from (?:its )?competitors/i],
  ["Never say", /words, phrases,? or claims/i],
  ["Mandatory wording", /mandatory claims|disclaimers/i],
];

/**
 * A first draft of the client's profile from its discovery answers, for the questionnaire the
 * team uses (matched on the questions' wording). Only what was answered is filled.
 */
export function profileFromDiscovery(answers: readonly DiscoveryAnswer[]): DiscoveryProfile {
  const profile: DiscoveryProfile = {};

  const name = answerTo(answers, /official brand name|brand name/i);
  if (name) profile.name = name.slice(0, 120);

  const voice = VOICE_LINES.flatMap(([label, pattern]) => {
    const answer = answerTo(answers, pattern);
    return answer ? [`${label}: ${answer}`] : [];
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
    const named = FONT_NAMES.filter(([pattern]) => pattern.test(fonts)).map(([, font]) => font);
    const latin = named.find((font) => font !== "TAJAWAL") ?? named[0];
    if (latin) profile.typography = { display: latin, body: latin };
  }

  const platforms = answerTo(answers, /which platforms/i);
  if (platforms) {
    const named = PLATFORM_NAMES.filter(([pattern]) => pattern.test(platforms));
    if (named.length > 0) profile.platforms = named.map(([, platform]) => platform);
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
