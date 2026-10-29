import { z } from "zod";

/*
 * Props of the EnmoTalkingHead composition: a talking-head reel cut from the client's own footage.
 * The edit (the chosen takes, in order, graded) arrives as one 9:16 video, and the speaker alone
 * (with alpha) as a second one, so things can sit behind him; the soundtrack (voice, music and
 * effects, mixed and levelled) arrives as one audio file. Everything else is drawn from this
 * timeline. Times are in frames of the composition.
 */

export const TALKING_HEAD_COMPOSITION_ID = "EnmoTalkingHead";

export const TalkingHeadIcon = z.enum(["clock", "phone", "heart", "eye", "coin"]);
export type TalkingHeadIcon = z.infer<typeof TalkingHeadIcon>;

/** A caption word that does more than light up when spoken. */
export const TalkingHeadEmphasis = z.object({
  /** Index into `words`. */
  word: z.int().nonnegative(),
  /**
   * key: the phrase's key word, in the tone and a little larger; stretch: a kashida grows inside
   * the word; icon: the same, with a line icon sitting on the stretch; strike: a marker line
   * crosses the word out; pop: the word lands bigger.
   */
  kind: z.enum(["key", "stretch", "icon", "strike", "pop"]),
  /** Where the kashida goes (characters before it), for stretch and icon. */
  split: z.int().nonnegative().default(0),
  icon: TalkingHeadIcon.nullable().default(null),
  /** The accent, or the alert colour for a word that warns (a trap, a crossed-out trend). */
  tone: z.enum(["accent", "alert"]).default("accent"),
});
export type TalkingHeadEmphasis = z.infer<typeof TalkingHeadEmphasis>;

/** A full-screen motion-graphics scene; the speaker's voice carries on under it. */
export const TalkingHeadCutaway = z.object({
  from: z.int().nonnegative(),
  to: z.int().positive(),
  /**
   * ENMO's own scenes (likes, designs, funnel, method), or scenes drawn from `data` for a client
   * brand: stats (counters and colour swatches), cards (a stack of product cards, optionally with
   * a layer cross-section), chips (a cloud of options), rolls (product rolls standing side by side,
   * one per item: `label` is its size tag, `to` its height relative to the tallest, and the
   * swatch at the same index its colour).
   */
  kind: z.enum(["likes", "designs", "funnel", "method", "stats", "cards", "chips", "rolls"]),
  /** staticFile() name of the still behind it (a Higgsfield render), if any. */
  image: z.string().nullable(),
  /** A cue inside the scene (frames from its start), such as the "doesn't sell" stamp. */
  markAt: z.int().nonnegative().nullable(),
  /** What a data-drawn scene shows. */
  data: z
    .object({
      title: z.string().nullable().default(null),
      items: z
        .array(
          z.object({
            label: z.string(),
            body: z.string().nullable().default(null),
            /** A range that counts up (stats), or a fixed value. */
            from: z.number().nullable().default(null),
            to: z.number().nullable().default(null),
            value: z.string().nullable().default(null),
            unit: z.string().nullable().default(null),
            /** Layer names, top to bottom, drawn as a cross-section (cards). */
            layers: z.array(z.string()).nullable().default(null),
          }),
        )
        .default([]),
      /** CSS colours, "clear" or "custom" (stats). */
      swatches: z.array(z.string()).default([]),
      /** The item drawn in the accent (cards, chips). */
      highlight: z.int().nonnegative().nullable().default(null),
    })
    .nullable()
    .default(null),
});
export type TalkingHeadCutaway = z.infer<typeof TalkingHeadCutaway>;

/** Something drawn behind the speaker (between the background and him). */
export const TalkingHeadBackdrop = z.object({
  from: z.int().nonnegative(),
  to: z.int().positive(),
  /** growth: a chart world; logo: the wordmark extruded in 3D; wordmark: the wordmark, flat. */
  kind: z.enum(["growth", "logo", "wordmark"]),
});
export type TalkingHeadBackdrop = z.infer<typeof TalkingHeadBackdrop>;

/** One idea on screen for the kinetic captions: one or two lines, with hand-drawn strokes. */
export const TalkingHeadCard = z.object({
  from: z.int().nonnegative(),
  /** When the card slides up and out (the next card's start, or a little after its last word). */
  to: z.int().positive(),
  /** Distance of the card's bottom edge from the bottom of the frame, in pixels. */
  bottom: z.number(),
  lines: z.array(
    z.object({
      /** Indexes into `words`, in reading order. */
      words: z.array(z.int().nonnegative()).min(1),
      size: z.number(),
      /** type: letter by letter as spoken; rise: the whole line rises in as its first word starts. */
      anim: z.enum(["type", "rise"]),
    }),
  ),
  deco: z
    .array(
      z.object({
        kind: z.enum(["underline", "swoosh", "circle"]),
        line: z.int().nonnegative(),
        /** Frames after the line has finished typing. */
        delay: z.int().default(0),
        tone: z.enum(["text", "accent", "alert"]).default("text"),
      }),
    )
    .default([]),
  /** This card's own pool under the words (0-1); null uses the reel's captionPlate. */
  plate: z.number().min(0).max(1).nullable().default(null),
});
export type TalkingHeadCard = z.infer<typeof TalkingHeadCard>;

/**
 * A B-roll insert: a clip (already cut to length, 9:16, 30 fps), or a still (.jpg/.png) moved
 * like a camera would, over the speaker's voice.
 */
export const TalkingHeadBroll = z.object({
  from: z.int().nonnegative(),
  to: z.int().positive(),
  /** staticFile() name of the clip; it plays from its first frame at `from`. */
  src: z.string(),
  /** A slow push across the insert (1 = as cut). */
  zoomFrom: z.number().default(1),
  /** A sideways drift across the insert, in pixels (for a still, a camera move on it). */
  panX: z.number().default(0),
  zoomTo: z.number().default(1.06),
  /** How dark the shade under the captions gets at the bottom (0-1); more for bright footage. */
  shade: z.number().min(0).max(1).default(0.42),
});
export type TalkingHeadBroll = z.infer<typeof TalkingHeadBroll>;

export const TalkingHeadProps = z
  .object({
    /** staticFile() name of the graded 9:16 edit (its own sound is not used). */
    video: z.string(),
    /** staticFile() name of the speaker alone with alpha (VP9 WebM), for backdrops; or null. */
    subject: z.string().nullable().default(null),
    /** staticFile() name of the final soundtrack; or null for a silent render. */
    audio: z.string().nullable().default(null),
    durationInFrames: z.int().positive(),
    /** Where each framing starts, and how close it is (1 = as shot). */
    cuts: z.array(z.object({ from: z.int().nonnegative(), zoom: z.number().min(1).max(1.4) })),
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
    /** Frames where the frame shakes (a word or a stamp that lands hard). */
    shakes: z.array(z.int().nonnegative()).default([]),
    /** Cut points dressed as transitions: a zoom-blur punch, and a light leak over the cut. */
    transitions: z
      .array(z.object({ at: z.int().nonnegative(), leak: z.int().min(0).max(3).nullable() }))
      .default([]),
    /** Every spoken word, for the captions. */
    words: z.array(
      z.object({ text: z.string(), from: z.int().nonnegative(), to: z.int().positive() }),
    ),
    /** Caption lines: which words (by index, end exclusive) are on screen together. */
    lines: z.array(z.object({ start: z.int().nonnegative(), end: z.int().positive() })),
    /**
     * karaoke: the whole line shows, the words still to come dimmed and the spoken one lit;
     * reveal: each word appears as it is spoken, only the key words coloured;
     * phrase: the whole idea types on at once, its key word coloured and landing when spoken;
     * cards: the kinetic captions (`cards`), letter-by-letter typing with strokes and icons.
     */
    captionStyle: z.enum(["karaoke", "reveal", "phrase", "cards"]).default("karaoke"),
    cards: z.array(TalkingHeadCard).default([]),
    /** cards: how dark a soft pool of the ink colour under each card is (0 = none), for light footage. */
    captionPlate: z.number().min(0).max(1).default(0),
    emphasis: z.array(TalkingHeadEmphasis).default([]),
    broll: z.array(TalkingHeadBroll).default([]),
    cutaways: z.array(TalkingHeadCutaway).default([]),
    backdrops: z.array(TalkingHeadBackdrop).default([]),
    endCard: z.object({
      from: z.int().nonnegative(),
      cta: z.string(),
      line: z.string(),
      url: z.string(),
      /** staticFile() name of a still behind the end card (dimmed), if any. */
      image: z.string().nullable().default(null),
      /** staticFile() name of a clip behind the end card (dimmed), used instead of the still. */
      video: z.string().nullable().default(null),
      /** dark: ENMO's card; light: a white card carrying a client's full-colour logo. */
      theme: z.enum(["dark", "light"]).default("dark"),
      /** staticFile() name of the client's logo, for the light card. */
      logo: z.string().nullable().default(null),
    }),
    palette: z.object({
      accent: z.string(),
      text: z.string(),
      ink: z.string(),
      alert: z.string().default("#FF5A6E"),
      /** A client's primary colour, the ground of its scenes and end card. */
      primary: z.string().nullable().default(null),
    }),
  })
  .superRefine((props, ctx) => {
    // What the field types cannot say: ranges that end before they start (a <Sequence> of no
    // length throws), indexes past the words (undefined dereferences mid-render), and colours the
    // ink() helper cannot parse.
    const issue = (path: PropertyKey[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    const words = props.words.length;
    const ranged: [string, readonly { from: number; to: number }[]][] = [
      ["moves", props.moves],
      ["cards", props.cards],
      ["broll", props.broll],
      ["cutaways", props.cutaways],
      ["backdrops", props.backdrops],
    ];
    for (const [key, items] of ranged) {
      items.forEach((item, index) => {
        if (item.to <= item.from) {
          issue([key, index, "to"], `ends at ${item.to}, before it starts at ${item.from}`);
        }
      });
    }
    props.lines.forEach((line, index) => {
      if (line.end <= line.start || line.end > words) {
        issue(
          ["lines", index],
          `words ${line.start}..${line.end} are not inside the ${words} words`,
        );
      }
    });
    props.cards.forEach((card, index) => {
      card.lines.forEach((line, lineIndex) => {
        line.words.forEach((word, wordIndex) => {
          if (word >= words) {
            issue(
              ["cards", index, "lines", lineIndex, "words", wordIndex],
              `word ${word} is past the ${words} words`,
            );
          }
        });
      });
      card.deco.forEach((deco, decoIndex) => {
        if (deco.line >= card.lines.length) {
          issue(
            ["cards", index, "deco", decoIndex, "line"],
            `line ${deco.line} is past the card's ${card.lines.length} line(s)`,
          );
        }
      });
    });
    props.emphasis.forEach((emphasis, index) => {
      if (emphasis.word >= words) {
        issue(["emphasis", index, "word"], `word ${emphasis.word} is past the ${words} words`);
      }
      if ((emphasis.kind === "stretch" || emphasis.kind === "icon") && emphasis.split <= 0) {
        issue(["emphasis", index, "split"], `a ${emphasis.kind} needs a split point`);
      }
      if (emphasis.kind === "icon" && emphasis.icon === null) {
        issue(["emphasis", index, "icon"], "an icon emphasis needs an icon");
      }
    });
    if (props.endCard.from > props.durationInFrames) {
      issue(
        ["endCard", "from"],
        `the end card starts at ${props.endCard.from}, after the reel ends at ${props.durationInFrames}`,
      );
    }
    for (const [key, value] of Object.entries(props.palette)) {
      if (value !== null && !/^#[0-9a-fA-F]{6}$/.test(value)) {
        issue(["palette", key], `${value} is not a #RRGGBB colour`);
      }
    }
  });
export type TalkingHeadProps = z.infer<typeof TalkingHeadProps>;
