import { compileBannedWords, type BannedWordMatcher } from "./banned-words";
import {
  DESIGN_LIMITS,
  DESIGN_MODESTY_TERMS,
  type CaptionCard,
  type CaptionLine,
  type CompositionSpec,
  type DesignCopy,
  type DesignScene,
} from "./contracts/designer";
import type { CopywriterOutput, Scene, Script } from "./contracts/copywriter";
import { RULE_CODE, type Issue } from "./contracts/issues";
import { hasArabic } from "./visual-style";

/*
 * The business rules of a composition spec (ADR-0005), as pure functions over the spec and the copy
 * it is set against: one entry per script scene, every card inside its scene and clear of its cut,
 * long enough to type and read, words that are the copy's own, emphasis the engine can draw
 * (kashida on Arabic only), cutaways drawn only from numbers the copy has, an end card whose contact
 * the copy carries, and none of the brand's banned words nor ENMO's modest-visuals terms. The
 * Designer's validator (packages/agents) adds the agent-only rule (a revision must change
 * something); the Studio's editor runs these as the person types, and the API's cut route refuses a
 * spec that breaks them, so the three never disagree on what a valid design is.
 */

/** Enum-like values of a spec, not prose: skipped by the banned-word scan. */
export const DESIGN_BANNED_SCAN_IGNORE = [
  "treatment",
  "cutIn",
  "anim",
  "placement",
  "stroke",
  "strokeTone",
  "punch",
  "kind",
  "tone",
  "icon",
  "size",
  "bed",
  "theme",
] as const;

/** Frames per second of the reel, for the typing allowance (a letter a frame). */
const FPS = 30;
/** Comparisons on seconds the model (or a person) wrote as decimals. */
const EPSILON = 1e-6;

/** Arabic harakat, shadda, sukun, superscript alef and the Quranic marks that sit on a letter. */
const ARABIC_MARKS = /[ً-ْٰۖ-ۭ]/u;
/** What the copy comparison drops: format characters, Latin accents, Arabic marks and tatweel. */
const IGNORABLE = /[\p{Cf}̀-ًͯ-ٰٟۖ-ۭـ]/gu;
const NON_WORD = /[^\p{L}\p{N}]+/gu;

/** Typing units of `text`: a letter together with the marks on it (as the kinetic captions type). */
export function typingUnits(text: string): number {
  let count = 0;
  for (const char of text) {
    if (ARABIC_MARKS.test(char) && count > 0) continue;
    count += 1;
  }
  return count;
}

/** `text` as the copy comparison sees it: folded, marks dropped, one space between words. */
export function normalizeForCopy(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(IGNORABLE, "")
    .normalize("NFC")
    .replace(NON_WORD, " ")
    .trim();
}

/** The copy the Designer sees in a post's copy; null for a post without a script. */
export function designCopyOf(copy: Pick<CopywriterOutput, "script" | "cta" | "caption">) {
  if (!copy.script) return null;
  return { script: copy.script, cta: copy.cta, caption: copy.caption } satisfies DesignCopy;
}

/** The texts a scene's words may come from: its voiceover and overlay, the cta and the hook. */
export function designCopySources(copy: DesignCopy, scene: Scene | null): string[] {
  const texts = [scene?.voiceover ?? "", scene?.overlayText ?? "", copy.cta, copy.script.hookText];
  return texts.map(normalizeForCopy).filter((text) => text.length > 0);
}

/** Whether `text` is a contiguous run of whole words in one of `sources` (normalised). */
export function isFromCopy(text: string, sources: readonly string[]): boolean {
  const wanted = normalizeForCopy(text);
  if (wanted.length === 0) return false;
  return sources.some((source) => ` ${source} `.includes(` ${wanted} `));
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

function letters(text: string): number {
  return [...text].length;
}

function seconds(value: number): string {
  return `${Math.round(value * 100) / 100}s`;
}

/** The scene at `position`, and what is wrong with the entry there, when something is. */
function sceneAt(
  spec: CompositionSpec,
  script: Script,
  position: number,
): { scene: Scene | null; issues: Issue[] } {
  const entry = spec.scenes[position]!;
  const expected = script.scenes[position];
  if (!expected) {
    return {
      scene: null,
      issues: [
        {
          path: `scenes[${position}]`,
          message: `The script has no scene at position ${position}; design exactly one entry per script scene, in script order.`,
        },
      ],
    };
  }
  if (entry.sceneIndex !== expected.index) {
    return {
      scene: expected,
      issues: [
        {
          path: `scenes[${position}].sceneIndex`,
          message: `Position ${position} is script scene ${expected.index}; set sceneIndex to ${expected.index}.`,
        },
      ],
    };
  }
  return { scene: expected, issues: [] };
}

/** The least a card may stay on screen: the floor plus a frame per letter it types. */
export function cardMinSec(card: Pick<CaptionCard, "lines">): number {
  const units = card.lines.reduce((sum, line) => sum + typingUnits(line.text), 0);
  return DESIGN_LIMITS.cardMinSec + units / FPS;
}

/**
 * The longest a card may stay in the scene at `position` (in script order) lasting `durationSec`:
 * what is left between the lead after its cut (none for the first scene) and the tail before the
 * next cut.
 */
export function cardWindowSec(position: number, durationSec: number): number {
  const lead = position === 0 ? 0 : DESIGN_LIMITS.cardLeadMinSec;
  return durationSec - lead - DESIGN_LIMITS.cardTailMinSec;
}

/**
 * How many letters one card can type in that scene: the window less the floor every card stays,
 * at a frame a letter. 0 when the scene is too short for a card of even one letter. The slack is
 * the per-card checks' own (designTimingIssues lets the start, the end and the stay each be off by
 * EPSILON), so a card those checks accept is never one this says has no room.
 */
export function cardRoomUnits(position: number, durationSec: number): number {
  const spare = cardWindowSec(position, durationSec) - DESIGN_LIMITS.cardMinSec;
  return Math.max(0, Math.floor((spare + 3 * EPSILON) * FPS));
}

/** The least a scene at `position` may last to hold one card that types `units` letters. */
export function sceneMinSecForCard(position: number, units: number): number {
  const lead = position === 0 ? 0 : DESIGN_LIMITS.cardLeadMinSec;
  return lead + DESIGN_LIMITS.cardMinSec + units / FPS + DESIGN_LIMITS.cardTailMinSec;
}

const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/**
 * The word a scene's first card opens with: the first of its on-screen text, else of what is
 * spoken, as a card would type it (its own punctuation inside, none around it). Null for a scene
 * with no words.
 */
export function firstCardWord(scene: Pick<Scene, "voiceover" | "overlayText">): string | null {
  for (const text of [scene.overlayText, scene.voiceover]) {
    for (const token of text.split(/\s+/)) {
      const bare = token.replace(EDGE_PUNCTUATION, "");
      if (bare.length > 0) return bare;
    }
  }
  return null;
}

/**
 * Whether the scene at `position` owes a card: it has words, and one card can type at least the
 * first of them between the cuts. A scene too short for that is left without a card: the rule
 * that every scene with words has one would otherwise ask for a card no timing allows (a 1s scene
 * leaves 0.75s for a card that stays 0.8s), or for a stray short word from further in.
 */
export function sceneHoldsACard(
  scene: Pick<Scene, "voiceover" | "overlayText" | "durationSec">,
  position: number,
): boolean {
  const first = firstCardWord(scene);
  if (first === null) return false;
  return cardRoomUnits(position, scene.durationSec) >= typingUnits(first);
}

/** A scene with words and no room for the first of them: the one that goes without a card. */
export function sceneTooShortForACard(
  scene: Pick<Scene, "voiceover" | "overlayText" | "durationSec">,
  position: number,
): boolean {
  return firstCardWord(scene) !== null && !sceneHoldsACard(scene, position);
}

/**
 * Where the spec's cards break the timing rules against `script`: an entry per scene in script
 * order; cards in time order, never overlapping, starting cardLeadMinSec after their scene's cut
 * (the first scene may start at 0), ending cardTailMinSec before the scene ends, and staying at
 * least cardMinSec plus a frame per letter. In a scene that owes no card because it is too short
 * (sceneTooShortForACard), a card too long to fit wherever it is put gets one issue that says to
 * leave the scene without cards, instead of two that cannot both be met. Reused by the API to
 * check a stored spec against a retimed script.
 */
export function designTimingIssues(spec: CompositionSpec, script: Script): Issue[] {
  const issues: Issue[] = [];
  if (spec.scenes.length !== script.scenes.length) {
    const indexes = script.scenes.map((scene) => scene.index).join(", ");
    issues.push({
      path: "scenes",
      message: `The script has ${script.scenes.length} scene${script.scenes.length === 1 ? "" : "s"} (${indexes}); design exactly one entry per scene, in script order.`,
    });
  }
  spec.scenes.forEach((entry, position) => {
    const { scene, issues: sceneIssues } = sceneAt(spec, script, position);
    issues.push(...sceneIssues);
    if (!scene) return;
    const duration = scene.durationSec;
    const lead = position === 0 ? 0 : DESIGN_LIMITS.cardLeadMinSec;
    const cardIssues: Issue[] = [];
    let previous: CaptionCard | null = null;
    entry.cards.forEach((card, c) => {
      const path = `scenes[${position}].cards[${c}]`;
      if (card.endSec <= card.startSec + EPSILON) {
        cardIssues.push({
          path: `${path}.endSec`,
          message: `The card ends (${seconds(card.endSec)}) before it starts (${seconds(card.startSec)}); endSec must be later than startSec.`,
        });
      }
      if (previous && card.startSec < previous.endSec - EPSILON) {
        cardIssues.push({
          path: `${path}.startSec`,
          message: `The card starts at ${seconds(card.startSec)} while the card before it runs to ${seconds(previous.endSec)}; cards of a scene follow each other in time and never overlap.`,
        });
      }
      if (card.startSec < lead - EPSILON) {
        cardIssues.push({
          path: `${path}.startSec`,
          code: RULE_CODE.designCardStartsOnCut,
          message: `The card starts ${seconds(card.startSec)} after the scene cuts in; no caption may change on the frame of a cut, so start it at least ${seconds(lead)} in.`,
        });
      }
      if (card.endSec > duration - DESIGN_LIMITS.cardTailMinSec + EPSILON) {
        cardIssues.push({
          path: `${path}.endSec`,
          code: RULE_CODE.designCardPastSceneEnd,
          message: `The card runs to ${seconds(card.endSec)} but scene ${scene.index} lasts ${seconds(duration)}; end it at least ${seconds(DESIGN_LIMITS.cardTailMinSec)} before the scene ends (by ${seconds(duration - DESIGN_LIMITS.cardTailMinSec)}), clear of the next cut.`,
        });
      }
      const least = cardMinSec(card);
      if (card.endSec - card.startSec < least - EPSILON) {
        cardIssues.push({
          path: `${path}.endSec`,
          code: RULE_CODE.designCardTooBrief,
          message: `The card stays ${seconds(card.endSec - card.startSec)}; with its letters typed a frame each it needs at least ${seconds(least)} to type and be read. Keep it longer or give it fewer words.`,
        });
      }
      previous = card;
    });
    // A card that could never fit this scene, wherever it is put: only then is "no cards" the
    // answer. A card that fits and merely sits wrong keeps its own message.
    const window = cardWindowSec(position, duration);
    const hopeless = entry.cards.some((card) => cardMinSec(card) > window + 3 * EPSILON);
    if (hopeless && sceneTooShortForACard(scene, position)) {
      // One instruction that can be followed, on the first card's end, where the Studio shows a
      // card that runs past its scene.
      issues.push({
        path: `scenes[${position}].cards[0].endSec`,
        code: RULE_CODE.designSceneTooShortForCard,
        message: `Scene ${scene.index} lasts ${seconds(duration)}, too short for a card of its words: clear of its cuts there is ${seconds(Math.max(0, cardWindowSec(position, duration)))}, and a card stays at least ${seconds(DESIGN_LIMITS.cardMinSec)} plus a frame per letter. Give this scene no cards (an empty list).`,
      });
      return;
    }
    issues.push(...cardIssues);
  });
  return issues;
}

function lineIssues(
  line: CaptionLine,
  path: string,
  sources: readonly string[],
  cardWords: number,
): Issue[] {
  const issues: Issue[] = [];
  const lineWords = words(line.text);
  if (lineWords.length === 0) {
    issues.push({ path: `${path}.text`, message: "A caption line needs words." });
    return issues;
  }
  if (lineWords.length > DESIGN_LIMITS.wordsPerLineMax) {
    issues.push({
      path: `${path}.text`,
      message: `The line has ${lineWords.length} words; a caption line carries at most ${DESIGN_LIMITS.wordsPerLineMax}. Split the idea over two cards.`,
    });
  }
  if (cardWords > DESIGN_LIMITS.wordsPerCardMax) {
    issues.push({
      path: `${path}.text`,
      message: `The card carries ${cardWords} words; one idea per card means at most ${DESIGN_LIMITS.wordsPerCardMax}. Split it over two cards.`,
    });
  }
  if (!isFromCopy(line.text, sources)) {
    issues.push({
      path: `${path}.text`,
      message: `"${line.text}" is not a run of the copy's words; a caption line is taken word for word from the scene's voiceover or overlay text (or the cta or the hook), never written anew.`,
    });
  }
  line.emphasis.forEach((mark, m) => {
    const markPath = `${path}.emphasis[${m}]`;
    const word = lineWords[mark.wordIndex];
    if (word === undefined) {
      issues.push({
        path: `${markPath}.wordIndex`,
        message: `The line has ${lineWords.length} word${lineWords.length === 1 ? "" : "s"} (indexes 0 to ${lineWords.length - 1}); wordIndex ${mark.wordIndex} names none of them.`,
      });
      return;
    }
    const stretching = mark.kind === "stretch" || mark.kind === "icon";
    if (stretching && (!hasArabic(word) || letters(word) < 3)) {
      issues.push({
        path: `${markPath}.kind`,
        message: `A kashida only grows inside an Arabic word of three letters or more; "${word}" can't stretch. Use "key" or "pop" on it.`,
      });
    }
    if (stretching && mark.kashidaSplit >= letters(word)) {
      issues.push({
        path: `${markPath}.kashidaSplit`,
        message: `"${word}" has ${letters(word)} letters; kashidaSplit must be smaller (0 lets the engine split it in the middle).`,
      });
    }
    if (mark.kind === "icon" && mark.icon === "none") {
      issues.push({
        path: `${markPath}.icon`,
        message: 'Kind "icon" needs an icon: one of clock, phone, heart, eye or coin.',
      });
    }
    if (mark.kind !== "icon" && mark.icon !== "none") {
      issues.push({
        path: `${markPath}.icon`,
        message: `Only kind "icon" carries an icon; set icon to "none" for a ${mark.kind} word.`,
      });
    }
  });
  return issues;
}

function cardContentIssues(
  entry: DesignScene,
  scene: Scene,
  position: number,
  copy: DesignCopy,
): Issue[] {
  const issues: Issue[] = [];
  const sources = designCopySources(copy, scene);
  // A scene too short to show any of its own words is left without a card (sceneHoldsACard).
  if (entry.cards.length === 0 && sceneHoldsACard(scene, position)) {
    issues.push({
      path: `scenes[${position}].cards`,
      code: RULE_CODE.designSceneNeedsCard,
      message: `Scene ${scene.index} has words (its voiceover or overlay) but no card; most feeds are muted, so set its idea on screen in at least one card.`,
    });
  }
  entry.cards.forEach((card, c) => {
    const path = `scenes[${position}].cards[${c}]`;
    const cardWords = card.lines.reduce((sum, line) => sum + words(line.text).length, 0);
    card.lines.forEach((line, l) => {
      issues.push(...lineIssues(line, `${path}.lines[${l}]`, sources, cardWords));
    });
  });
  return issues;
}

function cutawayIssues(
  entry: DesignScene,
  scene: Scene,
  position: number,
  copy: DesignCopy,
): Issue[] {
  const issues: Issue[] = [];
  const { cutaway } = entry;
  const path = `scenes[${position}].cutaway`;
  if (cutaway.kind === "none") {
    if (cutaway.title.trim().length > 0 || cutaway.items.length > 0) {
      issues.push({
        path,
        message: 'A scene without a cutaway has kind "none", an empty title and no items.',
      });
    }
    return issues;
  }
  if (cutaway.items.length === 0) {
    issues.push({
      path: `${path}.items`,
      message: `A ${cutaway.kind} cutaway shows 1 to ${DESIGN_LIMITS.cutawayItemsMax} items; add them, or set kind to "none".`,
    });
  }
  const sources = designCopySources(copy, scene);
  if (cutaway.title.trim().length > 0 && !isFromCopy(cutaway.title, sources)) {
    issues.push({
      path: `${path}.title`,
      message: `"${cutaway.title}" is not in the copy; a cutaway shows only numbers and words the scene's copy carries.`,
    });
  }
  cutaway.items.forEach((item, i) => {
    if (item.label.trim().length === 0) {
      issues.push({
        path: `${path}.items[${i}].label`,
        message: "Every cutaway item needs a label.",
      });
    } else if (!isFromCopy(item.label, sources)) {
      issues.push({
        path: `${path}.items[${i}].label`,
        message: `"${item.label}" is not in the copy; a cutaway shows only words the scene's copy carries.`,
      });
    }
    if (item.value.trim().length > 0 && !isFromCopy(item.value, sources)) {
      issues.push({
        path: `${path}.items[${i}].value`,
        message: `"${item.value}" is not in the copy; a cutaway shows only numbers the scene's copy carries, written as the copy writes them.`,
      });
    }
  });
  return issues;
}

function endCardIssues(spec: CompositionSpec, copy: DesignCopy): Issue[] {
  const issues: Issue[] = [];
  const { endCard } = spec;
  if (endCard.headline.trim().length === 0) {
    issues.push({
      path: "endCard.headline",
      message: "The end card needs its headline: the copy's call to action.",
    });
  }
  if (endCard.contact.trim().length > 0) {
    const sources = [copy.cta, copy.caption, copy.script.hookText]
      .map(normalizeForCopy)
      .filter((text) => text.length > 0);
    if (!isFromCopy(endCard.contact, sources)) {
      issues.push({
        path: "endCard.contact",
        message: `"${endCard.contact}" is not in the copy; the end card carries a handle, URL or number only when the copy already does. Otherwise set contact to "".`,
      });
    }
  }
  return issues;
}

function joinPath(prefix: string, path: string): string {
  if (!prefix || !path) return prefix || path;
  return path.startsWith("[") ? `${prefix}${path}` : `${prefix}.${path}`;
}

/** Banned-word hits anywhere in `value`, as issues under `prefix`. */
export function designBannedWordIssues(
  value: unknown,
  matcher: BannedWordMatcher,
  prefix = "",
): Issue[] {
  return matcher.scan(value, { ignoreKeys: DESIGN_BANNED_SCAN_IGNORE }).map((hit) => ({
    path: joinPath(prefix, hit.path),
    message: `Uses the banned word "${hit.term}"${hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`}. Rewrite without it.`,
  }));
}

/** What a design may never say: the brand's banned words, what its style avoids, ENMO's modesty terms. */
export interface DesignWordRules {
  bannedWords: readonly string[];
  /** The brand's VisualStyleTokens.avoid. */
  avoid: readonly string[];
}

export function designBannedMatcher(rules: DesignWordRules): BannedWordMatcher {
  return compileBannedWords([...rules.bannedWords, ...DESIGN_MODESTY_TERMS, ...rules.avoid]);
}

/**
 * The content rules against the copy: the first scene cuts, every spoken scene long enough for a
 * card has one, lines are runs of the copy, emphasis the engine can draw, cutaways from the copy's
 * numbers, at least one card in the reel (when any scene has room for one), an end card the copy
 * carries. Timing is designTimingIssues.
 */
export function designContentIssues(spec: CompositionSpec, copy: DesignCopy): Issue[] {
  const { script } = copy;
  const issues: Issue[] = [];
  spec.scenes.forEach((entry, position) => {
    const scene = script.scenes[position];
    if (!scene || entry.sceneIndex !== scene.index) return;
    if (position === 0 && entry.cutIn !== "cut") {
      issues.push({
        path: "scenes[0].cutIn",
        message: 'The first scene has nothing before it to cut from; use "cut".',
      });
    }
    issues.push(...cardContentIssues(entry, scene, position, copy));
    issues.push(...cutawayIssues(entry, scene, position, copy));
  });
  const roomSomewhere = script.scenes.some((scene, position) => sceneHoldsACard(scene, position));
  if (roomSomewhere && spec.scenes.every((entry) => entry.cards.length === 0)) {
    issues.push({
      path: "scenes",
      message: "The reel has no caption card at all; set each scene's idea on screen.",
    });
  }
  issues.push(...endCardIssues(spec, copy));
  return issues;
}

/**
 * Every rule a stored spec must pass: timing against the script, content against the copy, and
 * the word rules. [] when the spec can be rendered. The Studio runs it on each change; the API's
 * cut route refuses a spec it rejects, with these messages.
 */
export function validateCompositionSpec(
  spec: CompositionSpec,
  copy: DesignCopy,
  rules: DesignWordRules | BannedWordMatcher,
): Issue[] {
  const matcher = "scan" in rules ? rules : designBannedMatcher(rules);
  return [
    ...designTimingIssues(spec, copy.script),
    ...designContentIssues(spec, copy),
    ...designBannedWordIssues(spec, matcher),
  ];
}
