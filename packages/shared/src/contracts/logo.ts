import { z } from "zod";
import { compileBannedWords } from "../banned-words";
import { IsoDateTime } from "../dto/common";
import { DESIGN_MODESTY_TERMS } from "./designer";
import type { Issue } from "./issues";

/*
 * Logo ideas: three concept marks for a business, which need not be a client yet. MANAGER.logo
 * writes the three image prompts; the media queue renders each. A concept goes nowhere, so nothing
 * here touches approval or publishing. Output follows the structured-output rules in ./common.ts;
 * the business rules live in validateLogo.
 */

export const LOGO_LIMITS = {
  ideas: 3,
  businessNameMaxChars: 80,
  aboutMaxChars: 400,
  styleMaxChars: 160,
  conceptMaxChars: 120,
  promptMaxChars: 700,
  listMax: 12,
  /** Sets one person may start in an hour. */
  perPersonHourly: 10,
} as const;

/**
 * A request to design a logo, English and Arabic: a design intent ("I need a logo for my bakery",
 * "logo ideas for Qahwa", "صمم لي شعار لمطعمي"), or a message that is nothing but "logo for X". A
 * logo the work merely uses ("put our logo on the post") or announces ("announce our new logo on
 * Instagram", "منشور عن شعار جديد") isn't one: those are posts.
 */
export const LOGO_REQUEST =
  /^(?![\s\S]*\b(?:put|add|place|use|include|show|overlay|remove|move|hide|resize)\b[^.!?\n]{0,30}\blogos?\b)(?![\s\S]*\b(?:announce|announcing|announcement|reveal|revealing|unveil|unveiling|launch|launching|posts?|captions?|reels?|story|stories|carousels?|tiktok)\b)(?![\s\S]*(?:منشور|بوست|ريل|كابشن|ستوري|أعلن|اعلن|إعلان|اعلان|إطلاق|اطلاق|حط))(?:[\s\S]*?(?:\b(?:design|create|make|draw|generate|sketch|need|want|like)\b\s+(?:me\s+|us\s+)?(?:a|an|some|a\s+few|few|new|a\s+new|our\s+new|concept)\s+(?:(?!with\b|on\b|in\b|of\b|for\b|and\b|video\b)\w+\s+){0,2}?logos?\b|\blogos?\s+(?:ideas?|concepts?)\b|\bconcept\s+logos?\b|\blogo\s+design\b|(?:تصميم|صمم|صممي|صمملي|اعمل|اعملي|اعملوا|سوي|سوولي|ابغى|أبغى|ابغا|ابي|أبي|عايز|عايزة|اريد|أريد|محتاج|محتاجة)\s+(?:لي\s+|لنا\s+|لينا\s+)?(?:\S+\s+)?(?:لوجو|شعار)(?:\s|$|[.!?،؟]))|\s*(?:(?:a\s+|a\s+new\s+|new\s+)?logo(?:\s+for\s+[^.!?\n]+)?|(?:لوجو|شعار)(?:\s+(?:جديد|ل\S+[^.!?؟\n]*))?)\s*[.!?؟]?\s*$)/iu;

/** What a person is told when they ask for a person in a logo. */
export const LOGO_NO_PEOPLE_NOTE = "Logos here don't show people. Try a shape or a symbol.";

const PEOPLE = compileBannedWords([
  ...DESIGN_MODESTY_TERMS,
  "woman",
  "women",
  "girl",
  "girls",
  "lady",
  "ladies",
  "bride",
  "brides",
  "dancer",
  "dancers",
  "model",
  "models",
  "face",
  "faces",
  "portrait",
  "portraits",
  "person",
  "people",
  "امرأة",
  "مرأة",
  "نساء",
  "سيدة",
  "بنت",
  "بنات",
  "فتاة",
  "عروس",
  "عارضة",
  "راقصة",
  "وجه",
  "شخص",
]);

/** Words before a term that ask for it in the picture, not for it as the business's customers. */
const IN_THE_PICTURE =
  /\b(?:with|showing|shows?|draw|drawing|picture|image|photo|holding|wearing|logo)\b|صورة|رسمة|رسم|فيها|فيه|\sمع\s/i;

/**
 * Whether the words typed ask for a person in the logo. The style line describes the picture, so
 * any such word counts. "What does the business do?" describes the business, and a salon for women
 * or a face cream shop is a real business, so there the word counts only when it is asked for in
 * the picture. The business name is text set in the logo and is never checked.
 */
export function asksForPeople(input: { about: string; style: string }): boolean {
  if (PEOPLE.find(input.style).length > 0) return true;
  return PEOPLE.find(input.about).some((hit) =>
    IN_THE_PICTURE.test(input.about.slice(Math.max(0, hit.index - 40), hit.index)),
  );
}

/* ─── The agent ──────────────────────────────────────────────────────── */

export const LogoInput = z.object({
  businessName: z.string(),
  /** What the business does, in the person's words; "" when they didn't say. */
  about: z.string(),
  /** The look they asked for; "" when they didn't say. */
  style: z.string(),
});
export type LogoInput = z.infer<typeof LogoInput>;

export const LogoIdeaDraft = z.object({
  /** The idea in a few plain words, for the person. */
  concept: z.string(),
  /** What the image model is told. */
  prompt: z.string(),
});
export type LogoIdeaDraft = z.infer<typeof LogoIdeaDraft>;

export const LogoOutput = z.object({ ideas: z.array(LogoIdeaDraft) });
export type LogoOutput = z.infer<typeof LogoOutput>;

/** Words that bring a person into the picture. A logo has none, whoever the business is for. */
const HUMAN_FIGURE =
  /\b(?:woman|women|girl|lady|man|men|boy|person|people|human|figure|silhouette|face|portrait|character|model|hair|body|chef|barista)s?\b/i;

export function validateLogo(output: LogoOutput, input: LogoInput): Issue[] {
  const issues: Issue[] = [];
  if (output.ideas.length !== LOGO_LIMITS.ideas) {
    issues.push({ path: "ideas", message: `Write exactly ${LOGO_LIMITS.ideas} ideas.` });
  }
  const seen = new Set<string>();
  output.ideas.forEach((idea, index) => {
    const path = `ideas.${index}`;
    const prompt = idea.prompt.trim();
    if (!idea.concept.trim() || idea.concept.length > LOGO_LIMITS.conceptMaxChars) {
      issues.push({
        path: `${path}.concept`,
        message: `Say the idea in under ${LOGO_LIMITS.conceptMaxChars} characters.`,
      });
    }
    if (!prompt || prompt.length > LOGO_LIMITS.promptMaxChars) {
      issues.push({
        path: `${path}.prompt`,
        message: `Write the prompt in under ${LOGO_LIMITS.promptMaxChars} characters.`,
      });
    }
    if (!prompt.includes(input.businessName.trim())) {
      issues.push({
        path: `${path}.prompt`,
        message: `Spell the name exactly as given: ${input.businessName.trim()}.`,
      });
    }
    // The name may be someone's: only the words around it count.
    const around = prompt.replaceAll(input.businessName.trim(), "");
    if (HUMAN_FIGURE.test(around) || PEOPLE.find(around).length > 0) {
      issues.push({ path: `${path}.prompt`, message: "No people or body parts in a logo." });
    }
    if (seen.has(prompt.toLowerCase())) {
      issues.push({ path: `${path}.prompt`, message: "Make the three ideas different." });
    }
    seen.add(prompt.toLowerCase());
  });
  return issues;
}

/* ─── The API ────────────────────────────────────────────────────────── */

export const CreateLogoSetRequest = z.strictObject({
  businessName: z
    .string()
    .trim()
    .min(1, "Type the business name")
    .max(LOGO_LIMITS.businessNameMaxChars),
  about: z.string().trim().max(LOGO_LIMITS.aboutMaxChars).default(""),
  style: z.string().trim().max(LOGO_LIMITS.styleMaxChars).default(""),
});
export type CreateLogoSetRequest = z.input<typeof CreateLogoSetRequest>;

export const LogoIdeaState = z.enum(["making", "ready", "failed"]);
export type LogoIdeaState = z.infer<typeof LogoIdeaState>;

export const LogoIdeaDto = z.object({
  id: z.string(),
  concept: z.string(),
  state: LogoIdeaState,
  url: z.string().nullable(),
  /** A stand-in the test server drew, never to be presented as a logo. */
  standIn: z.boolean(),
  error: z.string().nullable(),
});
export type LogoIdeaDto = z.infer<typeof LogoIdeaDto>;

export const LogoSetDto = z.object({
  id: z.string(),
  businessName: z.string(),
  about: z.string(),
  style: z.string(),
  /** Still working: the ideas are being written, or one is still rendering. */
  making: z.boolean(),
  error: z.string().nullable(),
  ideas: z.array(LogoIdeaDto),
  createdAt: IsoDateTime,
  /** On POST only, when the person's earlier set came back instead of a new one. */
  notice: z.string().optional(),
});
export type LogoSetDto = z.infer<typeof LogoSetDto>;

export const LogoSetListResponse = z.object({ items: z.array(LogoSetDto) });
export type LogoSetListResponse = z.infer<typeof LogoSetListResponse>;
