import { z } from "zod";
import { VERBATIM_TEXT_MAX_LENGTH } from "../dto/common";
import { FeedbackTarget } from "../enums";
import { IntakeMessage } from "./manager";
import type { Issue } from "./issues";

/*
 * MANAGER.steer contract. Someone writes to the Manager while a campaign is in production: it
 * answers in a sentence or two and says which posts the message changes. Code applies the changes
 * and reports them, so the reply never has to claim anything was done. Output follows the
 * structured-output rules in ./common.ts (every absent value is "", not null); the business rules
 * live in validateSteer.
 */

export const STEER_LIMITS = {
  replyMaxChars: 400,
  /** The thread the Manager reads, newest last. */
  threadMaxMessages: 20,
  captionMaxChars: 300,
} as const;

/** "stopped": a step was handed to a person and nothing moves the post until it is retried. */
export const SteerPostState = z.enum([
  "being made",
  "stopped",
  "waiting for approval",
  "approved",
  "failed",
]);
export type SteerPostState = z.infer<typeof SteerPostState>;

export const SteerPost = z.object({
  ref: z.string(),
  type: z.string(),
  hook: z.string(),
  caption: z.string(),
  state: SteerPostState,
});
export type SteerPost = z.infer<typeof SteerPost>;

export const SteerInput = z.object({
  /** What the person just wrote. */
  message: z.string(),
  clientName: z.string(),
  thread: z.array(IntakeMessage),
  posts: z.array(SteerPost),
});
export type SteerInput = z.infer<typeof SteerInput>;

export const SteerChange = z.object({
  postRef: z.string(),
  target: FeedbackTarget,
  /** What to change on this post, in the person's own words. */
  feedback: z.string(),
});
export type SteerChange = z.infer<typeof SteerChange>;

export const SteerOutput = z.object({
  /** The answer, or "" when the message only asks for changes. */
  reply: z.string(),
  changes: z.array(SteerChange),
});
export type SteerOutput = z.infer<typeof SteerOutput>;

export function validateSteer(output: SteerOutput, input: SteerInput): Issue[] {
  const issues: Issue[] = [];
  const reply = output.reply.trim();
  if (!reply && output.changes.length === 0) {
    issues.push({ path: "reply", message: "Answer the person, or name the changes." });
  }
  if (reply.length > STEER_LIMITS.replyMaxChars) {
    issues.push({
      path: "reply",
      message: `Keep the reply under ${STEER_LIMITS.replyMaxChars} characters.`,
    });
  }
  const refs = new Set(input.posts.map((post) => post.ref));
  const seen = new Set<string>();
  output.changes.forEach((change, index) => {
    const path = `changes.${index}`;
    if (!refs.has(change.postRef)) {
      issues.push({ path: `${path}.postRef`, message: `There is no post ${change.postRef}.` });
    }
    if (seen.has(change.postRef)) {
      issues.push({ path: `${path}.postRef`, message: "One change per post: join them." });
    }
    seen.add(change.postRef);
    const feedback = change.feedback.trim();
    if (!feedback) issues.push({ path: `${path}.feedback`, message: "Say what to change." });
    if (feedback.length > VERBATIM_TEXT_MAX_LENGTH) {
      issues.push({ path: `${path}.feedback`, message: "That change is too long." });
    }
  });
  return issues;
}
