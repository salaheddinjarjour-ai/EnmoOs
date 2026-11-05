import { z } from "zod";
import { BrandContext } from "./common";
import type { Issue } from "./issues";
import { IntakeMessage } from "./manager";

/*
 * MANAGER.answer: a question asked in a client's conversation, answered from what the client's
 * profile holds. Nothing is made and nothing is changed. The answer names the parts of the profile
 * it rests on, so a reader can tell what the client told us from what the Manager knows in general.
 * Output follows the structured-output rules in ./common.ts; the business rules live in
 * validateAnswer.
 */

export const ANSWER_LIMITS = {
  replyMaxChars: 1200,
  /** The conversation's last turns the Manager is given. */
  threadMaxMessages: 12,
} as const;

/** Where an answer comes from. */
export const AnswerBasis = z.enum([
  "brand_voice",
  "visual_style",
  "banned_words",
  "platforms",
  "discovery",
  "skill_file",
  /** Not from the client's profile: what the Manager knows about marketing in general. */
  "general",
]);
export type AnswerBasis = z.infer<typeof AnswerBasis>;

export const ANSWER_BASIS_LABEL: Readonly<Record<AnswerBasis, string>> = {
  brand_voice: "Brand voice",
  visual_style: "Visual style",
  banned_words: "Words to avoid",
  platforms: "Platforms",
  discovery: "Discovery answers",
  skill_file: "Client skill file",
  general: "General knowledge, not this client's profile",
};

export const AnswerInput = z.object({
  /** What the person just asked. */
  question: z.string(),
  brand: BrandContext,
  thread: z.array(IntakeMessage),
});
export type AnswerInput = z.infer<typeof AnswerInput>;

export const AnswerOutput = z.object({
  reply: z.string(),
  /** The parts the answer rests on; [] when the profile doesn't hold it and the reply says so. */
  basis: z.array(AnswerBasis),
});
export type AnswerOutput = z.infer<typeof AnswerOutput>;

export function validateAnswer(output: AnswerOutput, input: AnswerInput): Issue[] {
  const issues: Issue[] = [];
  const reply = output.reply.trim();
  if (!reply) issues.push({ path: "reply", message: "Answer the person." });
  if (reply.length > ANSWER_LIMITS.replyMaxChars) {
    issues.push({
      path: "reply",
      message: `Keep the answer under ${ANSWER_LIMITS.replyMaxChars} characters.`,
    });
  }
  const seen = new Set<AnswerBasis>();
  output.basis.forEach((basis, index) => {
    const path = `basis.${index}`;
    if (seen.has(basis)) issues.push({ path, message: "Name each part once." });
    seen.add(basis);
    if (basis === "discovery" && !(input.brand.discovery && input.brand.discovery.length > 0)) {
      issues.push({ path, message: "This client has no discovery answers on file." });
    }
    if (basis === "skill_file" && !input.brand.skillFile) {
      issues.push({ path, message: "This client has no skill file." });
    }
    if (basis === "brand_voice" && !input.brand.brandVoice.trim()) {
      issues.push({ path, message: "This client has no voice guide on file." });
    }
    if (basis === "banned_words" && input.brand.bannedWords.length === 0) {
      issues.push({ path, message: "This client's profile lists no words to avoid." });
    }
    if (basis === "platforms" && input.brand.platforms.length === 0) {
      issues.push({ path, message: "This client has no platform switched on." });
    }
  });
  return issues;
}
