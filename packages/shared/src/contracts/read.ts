import { z } from "zod";
import {
  CreationIntent,
  asksForNewImage,
  resolveIntent,
  type ResolvedIntent,
} from "../creation-intent";
import { AspectRatio } from "../platform-rules";
import { BrandContext } from "./common";
import type { Issue } from "./issues";
import { LOGO_REQUEST } from "./logo";
import { IntakeMessage } from "./manager";
import { aspectFromText, breaksModesty, quickImageSubject } from "./quick-image";
import { REFERENCE_PHOTOS_PER_SHOT_MAX, ReferencePhoto } from "./visual-director";

/*
 * Two small steps in front of a conversation, both for people who write the way they talk (Levantine,
 * Egyptian, Gulf, Modern Standard Arabic, English, or a mix).
 *
 * MANAGER.read: what one message asks for, and for a picture, what the image model is told. It
 * replaces the word rules of creation-intent.ts, which know few everyday Arabic words (3 Dec 2026:
 * 32 of 57 messages read right, against 56 for the model); they stay as what decides when the model
 * can't be asked.
 *
 * MANAGER.improve: a rough note as a clear request, for its writer to read and change before
 * sending. Nothing is sent or made by it.
 *
 * Outputs follow the structured-output rules in ./common.ts; business rules live in the validators.
 */

export const READ_LIMITS = {
  /** The conversation's last turns the reader is given: enough for "make it warmer". */
  threadMaxMessages: 8,
  pictureMaxChars: 1200,
  changeMaxChars: 400,
  understoodMaxChars: 220,
} as const;

/** What a message asks for; a logo has its own page, so it is told apart from a picture. */
export const MessageIntent = z.enum(["image", "campaign", "question", "none", "unclear", "logo"]);
export type MessageIntent = z.infer<typeof MessageIntent>;

/** The shape asked for, or "keep": the picture's own, or a square for a new one. */
export const ReadAspect = z.enum([...AspectRatio.options, "keep"]);
export type ReadAspect = z.infer<typeof ReadAspect>;

export const ReadInput = z.object({
  /** The message, as typed. */
  message: z.string(),
  brand: BrandContext,
  /** The picture this conversation already has, which the message may be about. */
  picture: z.object({ description: z.string(), aspectRatio: AspectRatio }).nullable(),
  /** "image" when the person pressed the button for one: only the picture is left to read. */
  chosen: CreationIntent.nullable(),
  /** The person named the picture to change. */
  changing: z.boolean(),
  /** The client's own photos a picture may be made from, by short names. */
  photos: z.array(ReferencePhoto),
  thread: z.array(IntakeMessage),
});
export type ReadInput = z.infer<typeof ReadInput>;

export const ReadOutput = z.object({
  intent: MessageIntent,
  /** A picture of its own, not a change to the one there. */
  newPicture: z.boolean(),
  /** What the image model is told, in English; "" for anything but a picture. */
  picture: z.string(),
  /** For a change: the order to a picture editor, in English; else "". */
  change: z.string(),
  aspectRatio: ReadAspect,
  /** The client's photos the picture is made from; [] when it shows nothing of theirs. */
  photoIds: z.array(z.string()),
  /** False when the message asks for what the modest-visuals rule forbids. */
  modest: z.boolean(),
  /** One sentence back to the person, in their language: what was understood. */
  understood: z.string(),
});
export type ReadOutput = z.infer<typeof ReadOutput>;

export function validateRead(output: ReadOutput, input: ReadInput): Issue[] {
  const issues: Issue[] = [];
  const picture = output.picture.trim();
  if (output.intent === "image" && output.modest && !picture) {
    issues.push({ path: "picture", message: "Describe the picture for the image model." });
  }
  const change = output.change.trim();
  if (output.intent === "image" && output.modest && !output.newPicture && !change) {
    issues.push({ path: "change", message: "Say in one order what to change in the picture." });
  }
  if (change.length > READ_LIMITS.changeMaxChars) {
    issues.push({
      path: "change",
      message: `Give the order in under ${READ_LIMITS.changeMaxChars} characters.`,
    });
  }
  if (output.modest && breaksModesty(picture)) {
    issues.push({
      path: "modest",
      message:
        "The picture shows a woman's hair or revealing clothes. If the message asks for that, return false; if it doesn't, describe her in a hijab and long, loose clothes.",
    });
  }
  if (picture.length > READ_LIMITS.pictureMaxChars) {
    issues.push({
      path: "picture",
      message: `Describe the picture in under ${READ_LIMITS.pictureMaxChars} characters.`,
    });
  }
  if (output.understood.length > READ_LIMITS.understoodMaxChars) {
    issues.push({
      path: "understood",
      message: `Say it back in under ${READ_LIMITS.understoodMaxChars} characters.`,
    });
  }
  if (input.chosen && output.intent !== input.chosen) {
    issues.push({ path: "intent", message: `The person chose "${input.chosen}": return that.` });
  }
  if (!output.newPicture && output.intent === "image" && input.picture === null) {
    issues.push({
      path: "newPicture",
      message: "There is no picture to change: this is a new one.",
    });
  }
  if (input.changing && output.newPicture) {
    issues.push({ path: "newPicture", message: "The person named the picture to change." });
  }
  const offered = new Set(input.photos.map((photo) => photo.id));
  output.photoIds.forEach((id, index) => {
    if (!offered.has(id)) {
      issues.push({ path: `photoIds.${index}`, message: `${id} isn't one of the photos listed.` });
    }
  });
  if (output.photoIds.length > REFERENCE_PHOTOS_PER_SHOT_MAX) {
    issues.push({
      path: "photoIds",
      message: `Name at most ${REFERENCE_PHOTOS_PER_SHOT_MAX} photos.`,
    });
  }
  return issues;
}

/**
 * The same answer from the word rules alone: what a message is taken for when the reader can't be
 * asked (no allowance left, no answer in time), and what the test model answers.
 */
export function readByRules(
  input: Pick<ReadInput, "message" | "picture" | "chosen" | "changing">,
): ReadOutput {
  const said = input.message.trim();
  const intent: ResolvedIntent | "logo" = input.changing
    ? "image"
    : (input.chosen ??
      (LOGO_REQUEST.test(said)
        ? "logo"
        : resolveIntent(said, { hasImage: input.picture !== null })));
  const change =
    intent === "image" &&
    input.picture !== null &&
    (input.changing || (input.chosen === null && !asksForNewImage(said)));
  const image = intent === "image";
  return {
    intent,
    newPicture: image && !change,
    picture: image ? quickImageSubject(said, change ? input.picture!.description : null) : "",
    change: change ? said.slice(0, READ_LIMITS.changeMaxChars) : "",
    aspectRatio: image ? aspectFromText(said, change ? input.picture!.aspectRatio : "1:1") : "keep",
    photoIds: [],
    modest: true,
    understood: "",
  };
}

/* ─── Improving a request ────────────────────────────────────────────────────────────────────── */

export const IMPROVE_LIMITS = {
  textMaxChars: 1600,
  missingMax: 3,
  missingMaxChars: 120,
} as const;

export const ImproveInput = z.object({
  /** What the person has typed so far. */
  text: z.string(),
  brand: BrandContext,
  chosen: CreationIntent.nullable(),
});
export type ImproveInput = z.infer<typeof ImproveInput>;

export const ImproveOutput = z.object({
  /** The same request, clear, in the person's own language. */
  text: z.string(),
  /** Short questions whose answers would make the result better; [] when nothing is missing. */
  missing: z.array(z.string()),
});
export type ImproveOutput = z.infer<typeof ImproveOutput>;

export function validateImprove(output: ImproveOutput): Issue[] {
  const issues: Issue[] = [];
  if (!output.text.trim()) issues.push({ path: "text", message: "Write the request." });
  if (output.text.length > IMPROVE_LIMITS.textMaxChars) {
    issues.push({
      path: "text",
      message: `Keep the request under ${IMPROVE_LIMITS.textMaxChars} characters.`,
    });
  }
  if (output.missing.length > IMPROVE_LIMITS.missingMax) {
    issues.push({ path: "missing", message: `Ask at most ${IMPROVE_LIMITS.missingMax} things.` });
  }
  output.missing.forEach((question, index) => {
    if (!question.trim() || question.length > IMPROVE_LIMITS.missingMaxChars) {
      issues.push({
        path: `missing.${index}`,
        message: `Ask in one short line, under ${IMPROVE_LIMITS.missingMaxChars} characters.`,
      });
    }
  });
  return issues;
}
