import { z } from "zod";

/*
 * Props of the EnmoTalkingHead composition: a talking-head reel cut from the client's own footage.
 * The edit (the chosen takes, in order, with their sound) arrives as one 9:16 video; everything
 * else is drawn over it from this timeline. Times are in frames of the composition.
 */

export const TALKING_HEAD_COMPOSITION_ID = "EnmoTalkingHead";

export const TalkingHeadIcon = z.enum([
  "trap",
  "likes",
  "time",
  "eye",
  "reach",
  "coins",
  "growth",
  "puzzle",
  "spark",
  "partner",
]);
export type TalkingHeadIcon = z.infer<typeof TalkingHeadIcon>;

export const TalkingHeadBeat = z.object({
  from: z.int().nonnegative(),
  to: z.int().positive(),
  /** The beat's idea in two or three words, set at the top. */
  headline: z.string(),
  /** Key words that pop in, each at its own frame (absolute). */
  chips: z.array(z.object({ text: z.string(), at: z.int().nonnegative() })),
  icon: TalkingHeadIcon.nullable(),
  /** When the icon appears (absolute frame); null with the beat. */
  iconAt: z.int().nonnegative().nullable(),
});
export type TalkingHeadBeat = z.infer<typeof TalkingHeadBeat>;

/** A full-screen motion-graphics moment between the speaker's shots (the speaker shrinks to a card). */
export const TalkingHeadCutaway = z.object({
  from: z.int().nonnegative(),
  to: z.int().positive(),
  kind: z.enum(["likes", "designs", "funnel", "growth", "method", "mascot"]),
  /** staticFile() name of the still behind it (a Higgsfield render), if any. */
  image: z.string().nullable(),
  title: z.string().nullable(),
  /** A cue inside the cutaway (frames from its start), such as the "doesn't sell" stamp. */
  markAt: z.int().nonnegative().nullable(),
});
export type TalkingHeadCutaway = z.infer<typeof TalkingHeadCutaway>;

export const TalkingHeadProps = z.object({
  /** staticFile() name of the edited 9:16 video, sound included. */
  video: z.string(),
  durationInFrames: z.int().positive(),
  /** Where each take starts in the edit, and how close it is framed (1 = as shot). */
  cuts: z.array(z.object({ from: z.int().nonnegative(), zoom: z.number().min(1).max(1.4) })),
  beats: z.array(TalkingHeadBeat),
  /** Every spoken word, for the captions. */
  words: z.array(
    z.object({ text: z.string(), from: z.int().nonnegative(), to: z.int().positive() }),
  ),
  /** Caption lines: which words (by index, end exclusive) are on screen together. */
  lines: z.array(z.object({ start: z.int().nonnegative(), end: z.int().positive() })),
  endCard: z.object({
    from: z.int().nonnegative(),
    cta: z.string(),
    line: z.string(),
    url: z.string(),
    /** staticFile() name of a still behind the end card (dimmed), if any. */
    image: z.string().nullable().default(null),
  }),
  palette: z.object({ accent: z.string(), text: z.string(), ink: z.string() }),
  cutaways: z.array(TalkingHeadCutaway).default([]),
  /** Camera moves on the speaker: a zoom (and drift) from one framing to the next. */
  moves: z
    .array(
      z.object({
        from: z.int(),
        to: z.int(),
        zoomFrom: z.number(),
        zoomTo: z.number(),
        drift: z.number(),
      }),
    )
    .default([]),
  /** Frames where the frame shakes for a beat (a word that lands hard). */
  shakes: z.array(z.int().nonnegative()).default([]),
  /** Sound effects: staticFile() name, frame, volume. */
  sfx: z
    .array(z.object({ at: z.int().nonnegative(), src: z.string(), volume: z.number() }))
    .default([]),
});
export type TalkingHeadProps = z.infer<typeof TalkingHeadProps>;
