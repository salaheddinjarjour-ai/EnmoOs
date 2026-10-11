import { z } from "zod";
import { CLIP_LIMITS } from "../dto/clip";

/*
 * VISUAL_DIRECTOR.clips contract (Phase 2, unit G). The transcript of an uploaded recording, cut
 * into numbered sentences with their times; the agent proposes the stretches that work as short
 * posts by naming the first and last sentence of each, with a title, the hook line, a score and
 * the reason. It never writes a time: code turns the sentence numbers into start and end, so a clip
 * always starts and ends on a sentence boundary, and checks the length, the footage and overlaps
 * (checkSentenceRange, resolveClipPicks in ../dto/clip). Output follows the structured-output
 * rules in ./common.ts.
 */

/** The most sentences handed to the agent; a longer recording is read up to here. */
export const CLIP_SENTENCES_MAX = 2_000;

export const ClipSentence = z.object({
  index: z.int().min(0),
  startMs: z.int().min(0),
  endMs: z.int().min(0),
  text: z.string(),
});
export type ClipSentence = z.infer<typeof ClipSentence>;

export const ClipsPickInput = z.object({
  /** Whose footage this is; the banned words bind the titles and hooks. */
  client: z.object({ name: z.string(), bannedWords: z.array(z.string()) }),
  upload: z.object({
    fileName: z.string(),
    /** The recording's length. */
    durationMs: z.int().positive(),
    /** BCP-47 as detected ("ar", "en"); null when unknown. */
    language: z.string().nullable(),
    /** What the uploader said about it (which parts matter, who is speaking). */
    note: z.string(),
  }),
  limits: z.object({
    minMs: z.int().positive(),
    maxMs: z.int().positive(),
    maxClips: z.int().positive(),
  }),
  sentences: z.array(ClipSentence).min(1).max(CLIP_SENTENCES_MAX),
});
export type ClipsPickInput = z.infer<typeof ClipsPickInput>;

export const ClipPick = z.object({
  /** The first sentence of the clip (its index in the input). */
  startSentence: z.int().min(0),
  /** The last sentence of the clip, inclusive. */
  endSentence: z.int().min(0),
  /** What the clip is about, in a few words. */
  title: z.string().min(1).max(CLIP_LIMITS.titleMaxChars),
  /** The line the clip opens on, as a viewer would read it. */
  hook: z.string().min(1).max(CLIP_LIMITS.hookMaxChars),
  /** 0 to 10: how well it works as a short. */
  score: z.number().min(0).max(10),
  /** Why this stretch works, in a sentence or two the team reads. */
  reason: z.string().min(1).max(CLIP_LIMITS.reasonMaxChars),
});
export type ClipPick = z.infer<typeof ClipPick>;

export const ClipsPickOutput = z.object({
  /** Best first; at most input.limits.maxClips, none overlapping. */
  clips: z.array(ClipPick),
});
export type ClipsPickOutput = z.infer<typeof ClipsPickOutput>;
