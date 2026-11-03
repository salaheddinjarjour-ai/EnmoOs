import { z } from "zod";
import { IsoDateTime } from "../dto/common";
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
} as const;

/**
 * A request to design a logo, English and Arabic: "a logo for Layali", "design us a new logo",
 * "صمم لي شعار". A logo the work merely uses isn't one ("put our logo on the post", "add the logo").
 */
export const LOGO_REQUEST =
  /^(?![\s\S]*\b(?:put|add|place|use|include|show|overlay|remove|move|hide|resize)\b[^.!?\n]{0,30}\blogos?\b)[\s\S]*?(?:\b(?:design|create|make|draw|generate|sketch|need|want)\b\s+(?:me\s+|us\s+)?(?:a|an|some|a\s+few|few|new|a\s+new|our\s+new|concept)\s+(?:(?!with\b|on\b|in\b|of\b|for\b|and\b|post\b|video\b|reel\b|story\b)\w+\s+){0,2}?logos?\b|\ba\s+(?:new\s+|concept\s+)?logo\s+for\b|\blogos?\s+(?:ideas?|concepts?)\b|\bnew\s+logo\b|\bconcept\s+logo\b|\blogo\s+design\b|(?:تصميم|صمم|صممي|صمملي|اعمل|اعملي|اعملوا|سوي|سوولي|ابغى|أبغى|ابغا|ابي|أبي|عايز|عايزة|اريد|أريد|محتاج|محتاجة)\s+(?:لي\s+|لنا\s+|لينا\s+)?(?:\S+\s+)?(?:لوجو|شعار)(?:\s|$|[.!?،])|(?:لوجو|شعار)\s+(?:جديد|لشركة|لمحل|لمطعم|لمشروع))/iu;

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
    if (HUMAN_FIGURE.test(prompt.replaceAll(input.businessName.trim(), ""))) {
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
});
export type LogoSetDto = z.infer<typeof LogoSetDto>;

export const LogoSetListResponse = z.object({ items: z.array(LogoSetDto) });
export type LogoSetListResponse = z.infer<typeof LogoSetListResponse>;
