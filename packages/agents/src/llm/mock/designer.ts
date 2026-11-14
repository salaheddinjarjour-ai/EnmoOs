import {
  DESIGN_LIMITS,
  MUSIC_BED_IDS,
  firstCardWord,
  hasArabic,
  sceneHoldsACard,
  type CaptionCard,
  type CaptionEmphasis,
  type CaptionLine,
  type CutawayItem,
  type DesignInput,
  type DesignOutput,
  type DesignReviewInput,
  type DesignReviewOutput,
  type DesignScene,
  type Scene,
  type SceneCutIn,
  type SceneTreatment,
} from "@enmo/shared";
import {
  DESIGN_BANNED_SCAN_IGNORE,
  designBannedWords,
  normalizeForCopy,
  typingUnits,
} from "../../validators/designer";
import type { MockCall } from "./call";
import { createRng, hashOf } from "./seed";
import { clip, scrubBannedWords } from "./text";

/*
 * VISUAL_DIRECTOR.design and .designReview for MockLlm (registered in ./index.ts).
 *
 * design: a composition a careful Designer would make from the copy alone. Each scene's words (its
 * overlay text, else its voiceover) are cut into runs of a few words at the copy's punctuation,
 * each run one card: a short lead line and the idea line in large type, or one large line. Cards
 * are spread over the scene inside the timing rules (clear of the cut, long enough to type). The
 * idea line's longest word takes the accent; every other card stretches an Arabic word with a
 * kashida instead; a negation pops in the alert colour. Treatments and cut-ins cycle, the music
 * bed follows the post's hash, the end card carries the copy's call to action. Feedback changes
 * the animation pattern and the cut-ins; review notes change the treatments and the bed.
 *
 * designReview: accepts any design whose contact sheet reached the call as an image; the `weak`
 * fault asks for a revision with notes. Fault counts are kept per post, so "designReview:weak*3"
 * exhausts one post's iterations and escalates it.
 */

const FPS = 30;
/** Words per card from the mock (the contract allows wordsPerCardMax). */
const RUN_WORDS_MAX = 7;
const CARD_GAP_SEC = 0.1;
/** Room left on top of the rules, so two-decimal rounding never lands on a limit. */
const SLACK_SEC = 0.05;
const LEAD_SEC = 0.2;
const FEEDBACK_QUOTE_MAX = 120;
const REVIEW_QUOTE_MAX = 100;

const TREATMENTS: readonly SceneTreatment[] = ["push", "pull", "drift", "hold"];
const CUT_INS: readonly SceneCutIn[] = ["punch", "fade", "slideUp", "whipLeft", "whipRight"];
const CUT_INS_REVISED: readonly SceneCutIn[] = [
  "fade",
  "punch",
  "whipRight",
  "slideUp",
  "whipLeft",
];
const NEGATIONS = new Set(["لا", "لن", "ليس", "no", "never", "stop", "don't", "dont"]);
/** A token that is a number as the copy writes it ("90+", "7.6%", "٩٠"). */
const NUMBER = /^[\d٠-٩][\d٠-٩.,%+]*$/u;
const TRAILING_PUNCTUATION = /[.!?،,؛:;]+$/u;
const ENDS_SENTENCE = /[.!?،,؛:;]$/u;
const CONTACT = /@[\p{L}\p{N}_.]+|https?:\/\/\S+|\bwww\.\S+/u;

/** One post's design, stable across its revisions and iterations (so faults land on one post). */
export function designSubject(input: DesignInput): unknown {
  return { clientId: input.brand.clientId, post: [input.post.ref, input.post.type] };
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function bare(word: string): string {
  return word.replace(TRAILING_PUNCTUATION, "");
}

function hasWordChars(word: string): boolean {
  return normalizeForCopy(word).length > 0;
}

/** The scene's words as runs of a few words each, cut at its punctuation then by length. */
function runsOf(scene: Scene): string[][] {
  const source = scene.overlayText.trim() || scene.voiceover.trim();
  const tokens = words(source);
  const chunks: string[][] = [];
  let current: string[] = [];
  for (const token of tokens) {
    current.push(token);
    if (ENDS_SENTENCE.test(token)) {
      chunks.push(current);
      current = [];
    }
  }
  if (current.length > 0) chunks.push(current);
  const runs: string[][] = [];
  for (const chunk of chunks) {
    const pieces = Math.ceil(chunk.length / RUN_WORDS_MAX);
    const size = Math.ceil(chunk.length / pieces);
    for (let start = 0; start < chunk.length; start += size) {
      const run = chunk.slice(start, start + size).filter(hasWordChars);
      if (run.length > 0) runs.push(run);
    }
  }
  return runs;
}

function cardUnits(run: readonly string[]): number {
  return run.reduce((sum, word) => sum + typingUnits(word), 0);
}

function minSec(run: readonly string[]): number {
  return DESIGN_LIMITS.cardMinSec + cardUnits(run) / FPS + SLACK_SEC;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * How many of the runs fit the scene, and the frame of each: cards share the scene's time after
 * the lead and tail, each given at least what its letters need; too many runs for the scene lose
 * the last ones, and a scene too short for even its first run's words shows fewer of them. Where
 * the mock's own margins leave no room but the rules still owe the scene a card (sceneHoldsACard),
 * its first word goes on alone, from the lead to the tail; a scene too short for that has none.
 */
function timeCards(
  runs: string[][],
  scene: Scene,
  position: number,
): { run: string[]; startSec: number; endSec: number }[] {
  const lead = position === 0 ? 0 : LEAD_SEC;
  const available = scene.durationSec - lead - DESIGN_LIMITS.cardTailMinSec - SLACK_SEC;
  let kept = runs.slice(0, DESIGN_LIMITS.cardsPerSceneMax);
  const fits = (list: string[][]) =>
    list.reduce((sum, run) => sum + minSec(run), 0) + CARD_GAP_SEC * (list.length - 1) <= available;
  while (kept.length > 1 && !fits(kept)) kept = kept.slice(0, -1);
  if (kept.length === 1 && !fits(kept)) {
    let run = kept[0]!;
    while (run.length > 1 && !fits([run])) run = run.slice(0, -1);
    kept = fits([run]) ? [run] : [];
  }
  if (kept.length === 0) {
    const first = firstCardWord(scene);
    if (first === null || !sceneHoldsACard(scene, position)) return [];
    return [
      {
        run: [first],
        startSec: position === 0 ? 0 : DESIGN_LIMITS.cardLeadMinSec,
        endSec: scene.durationSec - DESIGN_LIMITS.cardTailMinSec,
      },
    ];
  }
  const mins = kept.map(minSec);
  const extra =
    (available - mins.reduce((sum, value) => sum + value, 0) - CARD_GAP_SEC * (kept.length - 1)) /
    kept.length;
  let start = lead;
  return kept.map((run, index) => {
    const end = start + mins[index]! + extra;
    const card = { run, startSec: round2(start), endSec: round2(end) };
    start = end + CARD_GAP_SEC;
    return card;
  });
}

function longestIndex(run: readonly string[]): number {
  let best = 0;
  run.forEach((word, index) => {
    if ([...bare(word)].length > [...bare(run[best]!)].length) best = index;
  });
  return best;
}

/** The first Arabic word of four letters or more, for a kashida; -1 when the line has none. */
function stretchable(run: readonly string[]): number {
  return run.findIndex((word) => hasArabic(word) && [...bare(word)].length >= 4);
}

function emphasisOf(run: readonly string[], cardCounter: number): CaptionEmphasis[] {
  const marks: CaptionEmphasis[] = [];
  const key = longestIndex(run);
  const stretch = cardCounter % 2 === 1 ? stretchable(run) : -1;
  if (stretch >= 0) {
    marks.push({
      wordIndex: stretch,
      kind: "stretch",
      tone: "accent",
      icon: "none",
      kashidaSplit: Math.floor([...run[stretch]!].length / 2),
    });
  }
  if (stretch !== key && marks.length < DESIGN_LIMITS.emphasisPerLineMax) {
    marks.push({ wordIndex: key, kind: "key", tone: "accent", icon: "none", kashidaSplit: 0 });
  }
  const negation = run.findIndex((word) => NEGATIONS.has(normalizeForCopy(word)));
  if (
    negation >= 0 &&
    marks.length < DESIGN_LIMITS.emphasisPerLineMax &&
    marks.every((mark) => mark.wordIndex !== negation)
  ) {
    marks.push({ wordIndex: negation, kind: "pop", tone: "alert", icon: "none", kashidaSplit: 0 });
  }
  return marks;
}

function linesOf(run: readonly string[], cardCounter: number): CaptionLine[] {
  if (run.length < 4) {
    return [{ text: run.join(" "), size: "large", emphasis: emphasisOf(run, cardCounter) }];
  }
  const leadCount = run.length >= 5 ? 2 : 1;
  const lead = run.slice(0, leadCount);
  const idea = run.slice(leadCount);
  return [
    { text: lead.join(" "), size: leadCount === 1 ? "medium" : "small", emphasis: [] },
    { text: idea.join(" "), size: "large", emphasis: emphasisOf(idea, cardCounter) },
  ];
}

function cutawayOf(scene: Scene): DesignScene["cutaway"] {
  const tokens = words(scene.overlayText.trim() || scene.voiceover.trim());
  const items: CutawayItem[] = [];
  tokens.forEach((token, index) => {
    const value = bare(token);
    if (!NUMBER.test(value)) return;
    const neighbour = tokens[index + 1] ?? tokens[index - 1] ?? "";
    const label = bare(neighbour);
    if (label && !NUMBER.test(label) && hasWordChars(label)) items.push({ label, value });
  });
  if (items.length < 2) return { kind: "none", title: "", items: [] };
  return { kind: "stats", title: "", items: items.slice(0, DESIGN_LIMITS.cutawayItemsMax) };
}

function channel(hex: string, index: number): number {
  return parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

/** Rough perceived lightness of a #RRGGBB colour, 0 (black) to 1 (white). */
function luminance(hex: string): number {
  if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) return 0;
  return (0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2)) / 255;
}

export function mockDesign(input: DesignInput, _call: MockCall): DesignOutput {
  const { copy, feedback, reviewNotes } = input;
  const seed = hashOf({
    ...(designSubject(input) as object),
    feedback: feedback?.verbatim ?? null,
    review: reviewNotes,
  });
  const rng = createRng(seed);
  const revised = feedback !== null;
  const treatmentOffset = reviewNotes === null ? 0 : 2;
  let cardCounter = 0;
  let cardCount = 0;

  const scenes = copy.script.scenes.map((scene, position): DesignScene => {
    const timed = timeCards(runsOf(scene), scene, position);
    const cards = timed.map((card, c): CaptionCard => {
      const lines = linesOf(card.run, cardCounter);
      const single = lines.length === 1;
      const anim = single
        ? (cardCounter + (revised ? 1 : 0)) % 2 === 0
          ? "rise"
          : "type"
        : revised
          ? "rise"
          : "type";
      cardCounter += 1;
      cardCount += 1;
      return {
        startSec: card.startSec,
        endSec: card.endSec,
        lines,
        anim,
        placement: "lower",
        stroke: c === 0 ? "underline" : "none",
        strokeTone: "text",
        punch: c === 0 ? (position === 0 ? "hard" : "soft") : "none",
        plate: false,
      };
    });
    const cutIns = revised ? CUT_INS_REVISED : CUT_INS;
    return {
      sceneIndex: scene.index,
      treatment: TREATMENTS[(position + treatmentOffset) % TREATMENTS.length]!,
      cutIn: position === 0 ? "cut" : cutIns[(position - 1) % cutIns.length]!,
      cards,
      cutaway: cutawayOf(scene),
    };
  });

  const bedIndex =
    (hashOf(designSubject(input)) + (reviewNotes === null ? 0 : 1)) % MUSIC_BED_IDS.length;
  const bed = MUSIC_BED_IDS[bedIndex]!;
  const headline =
    clip(copy.cta.trim() || copy.script.hookText.trim(), DESIGN_LIMITS.endCardTextMaxChars) ||
    input.brand.name;
  const contact = bare(CONTACT.exec(copy.cta)?.[0] ?? "");
  const notes = clip(
    [
      `${cardCount} card${cardCount === 1 ? "" : "s"} over ${scenes.length} scene${scenes.length === 1 ? "" : "s"} on the ${bed} bed, the key word of each idea in the accent${rng.next() < 0.5 ? ", the hook punched in hard" : ", the ideas typing on as they land"}.`,
      feedback === null ? null : `Revision: ${clip(feedback.verbatim, FEEDBACK_QUOTE_MAX)}`,
      reviewNotes === null
        ? null
        : `Reworked on the review: ${clip(reviewNotes, REVIEW_QUOTE_MAX)}`,
    ]
      .filter((part): part is string => part !== null)
      .join(" "),
    DESIGN_LIMITS.notesMaxChars,
  );
  const output: DesignOutput = {
    scenes,
    music: { bed },
    endCard: {
      headline,
      line: clip(input.brand.name, DESIGN_LIMITS.endCardTextMaxChars),
      contact: clip(contact, DESIGN_LIMITS.endCardTextMaxChars),
      theme: luminance(input.brand.visualStyle.palette.background) > 0.6 ? "light" : "dark",
    },
    notes,
  };
  return scrubBannedWords(output, designBannedWords(input.brand), DESIGN_BANNED_SCAN_IGNORE);
}

/** A design with the brand's first banned word in its notes; null falls back to `invalid`. */
export function mockDesignWithBannedWord(input: DesignInput): DesignOutput | null {
  const term = input.brand.bannedWords.map((word) => word.trim().replace(/^#+/, "")).find(Boolean);
  if (!term) return null;
  const output = mockDesign(input, { images: [] });
  return {
    ...output,
    notes: `${clip(output.notes, DESIGN_LIMITS.notesMaxChars - term.length - 1)} ${term}`,
  };
}

/* ─── review ─────────────────────────────────────────────────────────────────────────────────── */

/** One post's design under review, whatever the iteration (the spec changes, the post doesn't). */
export function designReviewSubject(input: DesignReviewInput): unknown {
  return {
    clientId: input.brand.clientId,
    scenes: input.spec.scenes.length,
    hook: input.copy.script.hookText,
  };
}

/** The contact sheet the call carried; a review without one never saw the design. */
function sheetOf(call: MockCall): MockCall["images"][number] {
  const image = call.images[0];
  if (!image) {
    throw new Error(
      "MockLlm VISUAL_DIRECTOR.designReview got no image: the contact sheet never reached the model",
    );
  }
  return image;
}

function score(input: DesignReviewInput, low: number, high: number): number {
  const rng = createRng(hashOf({ subject: designReviewSubject(input), attempt: input.attempt }));
  return Math.round((low + rng.next() * (high - low)) * 10) / 10;
}

export function mockDesignReview(input: DesignReviewInput, call: MockCall): DesignReviewOutput {
  sheetOf(call);
  return { verdict: "accept", score: score(input, 7.6, 9.2), issues: [], notes: null };
}

/** A valid `revise` verdict (the `weak` fault): what a reviewer says of a card on a cut. */
export function mockWeakDesignReview(input: DesignReviewInput, call: MockCall): DesignReviewOutput {
  sheetOf(call);
  const position = input.spec.scenes.findIndex(
    (scene, index) => index > 0 && scene.cards.length > 0,
  );
  const scene = Math.max(1, position + 1);
  return {
    verdict: "revise",
    score: score(input, 3.5, 5),
    issues: [
      `Scene ${scene}, card 1 lands within a few frames of the cut; the words change while the frame is still moving.`,
      `The lead line of scene ${scene} is set small and can't be read at phone size.`,
    ],
    notes: `Start the first card of scene ${scene} at least 0.3 s into the scene, and set its lead line medium.`,
  };
}
