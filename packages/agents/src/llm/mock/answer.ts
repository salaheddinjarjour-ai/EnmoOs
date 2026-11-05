import type { AnswerBasis, AnswerInput, AnswerOutput } from "@enmo/shared";

/*
 * MockLlm's MANAGER.answer: the prompt's rules made mechanical, so the suites run without a key.
 * It quotes the part of the profile the question names, and says so when the profile is empty
 * there. It never adds a fact of its own.
 */

const ABOUT: readonly { words: RegExp; basis: AnswerBasis }[] = [
  {
    words: /\b(look|colou?rs?|palette|visual|style|fonts?|imagery|lighting)\b|لون|ألوان/i,
    basis: "visual_style",
  },
  { words: /\b(avoid|banned|forbidden|never say|not say)\b|ممنوع/i, basis: "banned_words" },
  { words: /\b(platforms?|instagram|facebook|tiktok|channels?)\b|منصات/i, basis: "platforms" },
];

export function answerSubject(input: AnswerInput): unknown {
  return [input.question, input.brand.clientId, input.brand.brandVoice];
}

function quoted(text: string, max = 240): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

export function mockAnswer(input: AnswerInput): AnswerOutput {
  const { brand } = input;
  const basis = ABOUT.find((entry) => entry.words.test(input.question))?.basis ?? "brand_voice";
  if (basis === "visual_style") {
    const { palette, keywords } = brand.visualStyle;
    const look = keywords.length > 0 ? ` Style: ${keywords.join(", ")}.` : "";
    return {
      reply: `${brand.name}'s profile has primary ${palette.primary} and accent ${palette.accent}.${look}`,
      basis: ["visual_style"],
    };
  }
  if (basis === "banned_words") {
    return brand.bannedWords.length > 0
      ? {
          reply: `${brand.name}'s profile says to avoid: ${brand.bannedWords.join(", ")}.`,
          basis: ["banned_words"],
        }
      : { reply: `${brand.name}'s profile lists no words to avoid yet.`, basis: [] };
  }
  if (basis === "platforms") {
    return brand.platforms.length > 0
      ? {
          reply: `${brand.name} is set up for ${brand.platforms.join(", ")}.`,
          basis: ["platforms"],
        }
      : { reply: `${brand.name} has no platform switched on yet.`, basis: [] };
  }
  const voice = brand.brandVoice.trim();
  if (!voice) {
    return {
      reply: `${brand.name}'s profile has no voice guide yet, so I can't answer that from it.`,
      basis: [],
    };
  }
  return { reply: `From ${brand.name}'s voice guide: ${quoted(voice)}`, basis: ["brand_voice"] };
}

export function narrateAnswer(input: AnswerInput, output: object): string {
  const basis = (output as Partial<AnswerOutput>).basis ?? [];
  return basis.length === 0
    ? `Reading "${input.question}": the profile doesn't hold it.`
    : `Reading "${input.question}": answering from ${basis.join(", ")}.`;
}
