import { z } from "zod";
import { AssetKind } from "../enums";
import { MusicBedId } from "../music-beds";
import { BrandContext, FeedbackInput } from "./common";
import { COPY_LIMITS, Script } from "./copywriter";
import { VisualDirectPost } from "./visual-director";

/*
 * The Designer (VISUAL_DIRECTOR.design and .designReview, docs/decisions/ADR-0005): once a reel's
 * takes are accepted and before the Adapter cuts, the Visual Director composes the reel's motion
 * instead of the engine filling the EnmoReel template. Its output is a composition spec: for every
 * script scene, how the take is treated, how the scene cuts in, the kinetic caption cards set over
 * it (one idea per card, the words taken from the copy, emphasis words in a brand colour, kashida
 * stretch on Arabic words, letter-by-letter typing or a whole-line rise), a data cutaway when the
 * copy has one, then the music bed (back-timed so its final hit lands on the end card) and the end
 * card. @enmo/motion's EnmoDesigned composition renders exactly this spec; the web Player plays the
 * same props, so the Studio's preview is the render.
 *
 * Output schemas follow the structured-output rules in ./common.ts: every choice is an enum the
 * engine implements and nothing is nullable, so the format stays far inside the Messages API's
 * limit on union-typed parameters. The business rules (one scene per script scene, cards inside
 * their scene and clear of its cut, words from the copy, banned and immodest words, kashida only
 * on Arabic words) live in the agents package's validators.
 */

export const DESIGN_LIMITS = {
  cardsPerSceneMax: 3,
  linesPerCardMax: 2,
  /** One idea per card: a few words, big. */
  wordsPerCardMax: 8,
  wordsPerLineMax: 6,
  emphasisPerLineMax: 2,
  /** The least a card stays, before its letters are counted (a frame per letter is added). */
  cardMinSec: 0.8,
  /**
   * No caption change on the frame of a cut: a card starts this long after its scene cuts in
   * (the first scene has no cut before it, so its first card may start at 0)…
   */
  cardLeadMinSec: 0.15,
  /** …and ends this long before the next cut, or the end card. */
  cardTailMinSec: 0.1,
  cutawayItemsMax: 5,
  cutawayTextMaxChars: 40,
  endCardTextMaxChars: 60,
  notesMaxChars: 300,
  /** The review sees the contact sheet downscaled to this long edge, in pixels. */
  sheetMaxEdge: 1568,
  /** At most this many frames on a contact sheet (3 columns), so each tile stays legible. */
  sheetTilesMax: 12,
  sheetColumns: 3,
} as const;

/** A weak design is composed again at most this many times (each time with the review's notes). */
export const MAX_DESIGN_ITERATIONS = 2;

/*
 * The vocabulary the engine implements. A spec may only use these: the composition has one
 * implementation per value and the validator refuses anything else.
 */

/** The camera on the take while the scene plays: still, a slow push in, a slow pull out, a drift. */
export const SceneTreatment = z.enum(["hold", "push", "pull", "drift"]);
export type SceneTreatment = z.infer<typeof SceneTreatment>;

/**
 * How a scene cuts in from the one before: a hard cut, the zoom-blur punch with a light leak, a
 * crossfade, a slide up, or a whip pan. The first scene always cuts (nothing comes before it).
 */
export const SceneCutIn = z.enum(["cut", "punch", "fade", "slideUp", "whipLeft", "whipRight"]);
export type SceneCutIn = z.infer<typeof SceneCutIn>;

/** type: letter by letter, a letter a frame; rise: the whole line rises in at once. */
export const CardAnim = z.enum(["type", "rise"]);
export type CardAnim = z.infer<typeof CardAnim>;

/** lower: just above the platforms' caption and buttons; middle: the centre band of the frame. */
export const CardPlacement = z.enum(["upper", "middle", "lower"]);
export type CardPlacement = z.infer<typeof CardPlacement>;

/** A camera punch-in as the card lands: none, a soft settle, or a sharp hit with a blur. */
export const CardPunch = z.enum(["none", "soft", "hard"]);
export type CardPunch = z.infer<typeof CardPunch>;

/** A hand-drawn stroke around the card's last line, drawn after it has typed. */
export const CardStroke = z.enum(["none", "underline", "swoosh", "circle"]);
export type CardStroke = z.infer<typeof CardStroke>;

export const StrokeTone = z.enum(["text", "accent", "alert"]);
export type StrokeTone = z.infer<typeof StrokeTone>;

/**
 * key: the word in the tone, a little larger; stretch: a kashida grows inside it (Arabic only);
 * icon: the same, with a line icon landing on the stretch; strike: a marker crosses it out; pop:
 * it lands bigger.
 */
export const EmphasisKind = z.enum(["key", "stretch", "icon", "strike", "pop"]);
export type EmphasisKind = z.infer<typeof EmphasisKind>;

/** The brand's accent (the colour of what is good), or the alert red (a trap, a warning, a "no"). */
export const EmphasisTone = z.enum(["accent", "alert"]);
export type EmphasisTone = z.infer<typeof EmphasisTone>;

/** The line icons the engine draws ("none" for every kind but icon). */
export const CaptionIcon = z.enum(["none", "clock", "phone", "heart", "eye", "coin"]);
export type CaptionIcon = z.infer<typeof CaptionIcon>;

/** Caption type sizes on the 1080-wide reel: a small lead line, a medium line, the big idea. */
export const LineSize = z.enum(["small", "medium", "large"]);
export type LineSize = z.infer<typeof LineSize>;

/**
 * A full-frame data scene drawn over the dimmed take while the scene plays: counters (stats) or a
 * cloud of option chips, on the brand's primary colour. "none" for an ordinary scene.
 */
export const CutawayKind = z.enum(["none", "stats", "chips"]);
export type CutawayKind = z.infer<typeof CutawayKind>;

/** dark: the brand's ground colour with its name as a wordmark; light: a white card. */
export const EndCardTheme = z.enum(["dark", "light"]);
export type EndCardTheme = z.infer<typeof EndCardTheme>;

/* ─── The spec ──────────────────────────────────────────────────────────────────────────────────── */

export const CaptionEmphasis = z.object({
  /** Index of the word in its line's text (split on spaces), 0-based. */
  wordIndex: z.int().nonnegative(),
  kind: EmphasisKind,
  tone: EmphasisTone,
  /** The icon for kind "icon"; "none" otherwise. */
  icon: CaptionIcon,
  /** Letters before the kashida (stretch, icon); 0 lets the engine split the word in the middle. */
  kashidaSplit: z.int().nonnegative(),
});
export type CaptionEmphasis = z.infer<typeof CaptionEmphasis>;

export const CaptionLine = z.object({
  /** The words, exactly as the copy has them (a run of the scene's voiceover or overlay text). */
  text: z.string().min(1),
  size: LineSize,
  emphasis: z.array(CaptionEmphasis).max(DESIGN_LIMITS.emphasisPerLineMax),
});
export type CaptionLine = z.infer<typeof CaptionLine>;

/** One idea on screen: one or two lines, timed inside its scene. */
export const CaptionCard = z.object({
  /** Seconds after the scene starts. */
  startSec: z.number().nonnegative(),
  /** Seconds after the scene starts; the card slides up and out here. */
  endSec: z.number().positive(),
  lines: z.array(CaptionLine).min(1).max(DESIGN_LIMITS.linesPerCardMax),
  anim: CardAnim,
  placement: CardPlacement,
  stroke: CardStroke,
  strokeTone: StrokeTone,
  punch: CardPunch,
  /** A soft pool of the ground colour under the words, for light or busy footage. */
  plate: z.boolean(),
});
export type CaptionCard = z.infer<typeof CaptionCard>;

export const CutawayItem = z.object({
  /** What the item is; for stats, the label under the number. */
  label: z.string().max(DESIGN_LIMITS.cutawayTextMaxChars),
  /** For stats, the number as the copy writes it ("90+", "7.6%"); "" for chips. */
  value: z.string().max(DESIGN_LIMITS.cutawayTextMaxChars),
});
export type CutawayItem = z.infer<typeof CutawayItem>;

export const SceneCutaway = z.object({
  kind: CutawayKind,
  /** "" when kind is none. */
  title: z.string().max(DESIGN_LIMITS.cutawayTextMaxChars),
  /** [] when kind is none; 1 to cutawayItemsMax otherwise. */
  items: z.array(CutawayItem).max(DESIGN_LIMITS.cutawayItemsMax),
});
export type SceneCutaway = z.infer<typeof SceneCutaway>;

export const DesignScene = z.object({
  /** The script scene (Scene.index); the spec has exactly one entry per scene, in script order. */
  sceneIndex: z.int().nonnegative(),
  treatment: SceneTreatment,
  cutIn: SceneCutIn,
  cards: z.array(CaptionCard).max(DESIGN_LIMITS.cardsPerSceneMax),
  cutaway: SceneCutaway,
});
export type DesignScene = z.infer<typeof DesignScene>;

export const DesignMusic = z.object({
  bed: MusicBedId,
});
export type DesignMusic = z.infer<typeof DesignMusic>;

export const DesignEndCard = z.object({
  /** The call to action, from the copy's cta (or its hook). */
  headline: z.string().min(1).max(DESIGN_LIMITS.endCardTextMaxChars),
  /** A second line under it: the brand's name, or a line from the copy. */
  line: z.string().max(DESIGN_LIMITS.endCardTextMaxChars),
  /** A handle, URL or number the copy already carries; "" when the copy has none. */
  contact: z.string().max(DESIGN_LIMITS.endCardTextMaxChars),
  theme: EndCardTheme,
});
export type DesignEndCard = z.infer<typeof DesignEndCard>;

/** What the Designer composes, and what EnmoDesigned renders. Stored as the variant's design. */
export const CompositionSpec = z.object({
  scenes: z.array(DesignScene).min(1).max(COPY_LIMITS.scenesMax),
  music: DesignMusic,
  endCard: DesignEndCard,
  /** One or two sentences for the team: what the design does and why (the Studio's version log). */
  notes: z.string().max(DESIGN_LIMITS.notesMaxChars),
});
export type CompositionSpec = z.infer<typeof CompositionSpec>;

/* ─── VISUAL_DIRECTOR.design ─────────────────────────────────────────────────────────────────── */

/** One of the post's accepted takes, as the Designer sees it. */
export const DesignTake = z.object({
  assetId: z.string().min(1),
  shotId: z.string().nullable(),
  sceneIndex: z.int().nonnegative().nullable(),
  kind: AssetKind,
  /** The take's own length for a clip; null for a still. */
  durationSec: z.number().positive().nullable(),
  /** The prompt it was rendered from, clipped: what the frame shows. */
  prompt: z.string(),
  reviewScore: z.number().nullable(),
});
export type DesignTake = z.infer<typeof DesignTake>;

/** The copy the design is set from: the script's scenes with their timings and words. */
export const DesignCopy = z.object({
  script: Script.extend({ scenes: Script.shape.scenes.max(COPY_LIMITS.scenesMax) }),
  cta: z.string(),
  caption: z.string(),
});
export type DesignCopy = z.infer<typeof DesignCopy>;

export const DesignLanguage = z.object({
  /** The copy has Arabic letters (kashida and the Arabic caption face apply). */
  arabic: z.boolean(),
  /** The copy reads right to left. */
  rtl: z.boolean(),
});
export type DesignLanguage = z.infer<typeof DesignLanguage>;

export const DesignInput = z.object({
  brand: BrandContext,
  post: VisualDirectPost,
  copy: DesignCopy,
  /** The post's accepted takes, in scene order. */
  takes: z.array(DesignTake).min(1),
  language: DesignLanguage,
  /** Revision feedback (a reviewer's, QA's, a Studio note), verbatim. */
  feedback: FeedbackInput,
  /** The spec being revised, when this is a revision or a later iteration. */
  previousSpec: CompositionSpec.nullable(),
  /** The design review's notes on previousSpec, when this iteration follows a "revise". */
  reviewNotes: z.string().nullable(),
  /** 1 for the first composition; each iteration after a "revise" adds one. */
  attempt: z.int().positive(),
  /** The last iteration before the team decides: 1 + the iterations the loop allows. */
  maxAttempts: z
    .int()
    .positive()
    .max(1 + MAX_DESIGN_ITERATIONS),
});
export type DesignInput = z.infer<typeof DesignInput>;

export const DesignOutput = CompositionSpec;
export type DesignOutput = z.infer<typeof DesignOutput>;

/* ─── VISUAL_DIRECTOR.designReview ───────────────────────────────────────────────────────────── */

/** One frame on the contact sheet: when it was taken and what should be on screen there. */
export const DesignSheetTile = z.object({
  /** 0-based, reading order on the sheet (left to right, top to bottom). */
  index: z.int().nonnegative(),
  frame: z.int().nonnegative(),
  sec: z.number().nonnegative(),
  /** The script scene playing at that frame; -1 on the end card. */
  sceneIndex: z.int().min(-1),
  /** What the tile should show ("scene 2, card 1: …" or "end card"). */
  label: z.string(),
});
export type DesignSheetTile = z.infer<typeof DesignSheetTile>;

/** The contact sheet under review; the pixels travel as an image block beside the input. */
export const DesignSheet = z.object({
  tiles: z.array(DesignSheetTile).min(1).max(DESIGN_LIMITS.sheetTilesMax),
  columns: z.int().positive(),
  rows: z.int().positive(),
  width: z.int().positive(),
  height: z.int().positive(),
  /**
   * The engine could not render frames here (no browser on this server), so the sheet was drawn
   * from the spec itself: the words of each card on the palette at its time. It can only get the
   * words, their order, their timing and the colours right, so that is all the review judges.
   */
  placeholder: z.boolean(),
});
export type DesignSheet = z.infer<typeof DesignSheet>;

export const DesignReviewInput = z.object({
  spec: CompositionSpec,
  sheet: DesignSheet,
  copy: DesignCopy,
  attempt: z.int().positive(),
  maxAttempts: z
    .int()
    .positive()
    .max(1 + MAX_DESIGN_ITERATIONS),
  brand: BrandContext,
});
export type DesignReviewInput = z.infer<typeof DesignReviewInput>;

export const DesignReviewVerdict = z.enum(["accept", "revise"]);
export type DesignReviewVerdict = z.infer<typeof DesignReviewVerdict>;

export const DesignReviewOutput = z.object({
  verdict: DesignReviewVerdict,
  /** 0–10: readable, on brand, paced right, nothing on the frame of a cut. */
  score: z.number().min(0).max(10),
  /** What is wrong, one problem per entry; [] for a clean accept. */
  issues: z.array(z.string()),
  /** What the Designer should change (revise only); null on accept. */
  notes: z.string().nullable(),
});
export type DesignReviewOutput = z.infer<typeof DesignReviewOutput>;

/* ─── Standing rules ─────────────────────────────────────────────────────────────────────────── */

/**
 * ENMO's standing modest-visuals rule (docs/knowledge/constraints/brand-enmo-visuals.yaml: no
 * uncovered hair, no short or revealing clothing, in any image or footage), as it reaches the
 * Designer. The Designer puts no new imagery on screen: every frame is a take the Visual Director
 * accepted, brand type or a data scene drawn from the copy. What it does write is words, so the
 * rule is enforced on the words the same way the brand's banned words are: none of these terms,
 * in any spelling or casing, may appear in a caption, a cutaway, the end card or the notes. The
 * validator scans with compileBannedWords, so the matching (word boundaries, folded letters,
 * Arabic forms) is the one the banned-word scan uses everywhere else.
 */
export const DESIGN_MODESTY_TERMS: readonly string[] = [
  "bikini",
  "lingerie",
  "swimsuit",
  "swimwear",
  "underwear",
  "nude",
  "naked",
  "topless",
  "cleavage",
  "miniskirt",
  "mini skirt",
  "hot pants",
  "crop top",
  "uncovered hair",
  "بيكيني",
  "عاري",
  "عارية",
  "مايوه",
];
