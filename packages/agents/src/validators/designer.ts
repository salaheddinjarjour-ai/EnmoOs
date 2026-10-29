import {
  DESIGN_LIMITS,
  DESIGN_MODESTY_TERMS,
  compileBannedWords,
  hasArabic,
  type BannedWordMatcher,
  type CaptionCard,
  type CaptionLine,
  type CompositionSpec,
  type DesignCopy,
  type DesignInput,
  type DesignOutput,
  type DesignReviewInput,
  type DesignReviewOutput,
  type DesignScene,
  type Issue,
  type Scene,
  type Script,
} from "@enmo/shared";

/*
 * Business rules of the Designer contracts (ADR-0005). A composition spec has exactly one entry
 * per script scene, every card sits inside its scene and clear of its cut, stays long enough to be
 * typed and read, carries words that are the copy's own (never invented), emphasises words the
 * engine can emphasise (kashida on Arabic only), draws data scenes only from numbers the copy has,
 * closes on an end card whose contact the copy carries, and uses none of the brand's banned words
 * nor ENMO's modest-visuals terms. Messages are written for the model to act on.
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
/** Comparisons on seconds the model wrote as decimals. */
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

/** A card's words, typing units and the least it may stay on screen. */
function cardMinSec(card: CaptionCard): number {
  const units = card.lines.reduce((sum, line) => sum + typingUnits(line.text), 0);
  return DESIGN_LIMITS.cardMinSec + units / FPS;
}

/**
 * Where the spec's cards break the timing rules against `script`: an entry per scene in script
 * order; cards in time order, never overlapping, starting cardLeadMinSec after their scene's cut
 * (the first scene may start at 0), ending cardTailMinSec before the scene ends, and staying at
 * least cardMinSec plus a frame per letter. Reused by the API to check a stored spec against a
 * retimed script.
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
    let previous: CaptionCard | null = null;
    entry.cards.forEach((card, c) => {
      const path = `scenes[${position}].cards[${c}]`;
      if (card.endSec <= card.startSec + EPSILON) {
        issues.push({
          path: `${path}.endSec`,
          message: `The card ends (${seconds(card.endSec)}) before it starts (${seconds(card.startSec)}); endSec must be later than startSec.`,
        });
      }
      if (previous && card.startSec < previous.endSec - EPSILON) {
        issues.push({
          path: `${path}.startSec`,
          message: `The card starts at ${seconds(card.startSec)} while the card before it runs to ${seconds(previous.endSec)}; cards of a scene follow each other in time and never overlap.`,
        });
      }
      if (card.startSec < lead - EPSILON) {
        issues.push({
          path: `${path}.startSec`,
          message: `The card starts ${seconds(card.startSec)} after the scene cuts in; no caption may change on the frame of a cut, so start it at least ${seconds(lead)} in.`,
        });
      }
      if (card.endSec > duration - DESIGN_LIMITS.cardTailMinSec + EPSILON) {
        issues.push({
          path: `${path}.endSec`,
          message: `The card runs to ${seconds(card.endSec)} but scene ${scene.index} lasts ${seconds(duration)}; end it at least ${seconds(DESIGN_LIMITS.cardTailMinSec)} before the scene ends (by ${seconds(duration - DESIGN_LIMITS.cardTailMinSec)}), clear of the next cut.`,
        });
      }
      const least = cardMinSec(card);
      if (card.endSec - card.startSec < least - EPSILON) {
        issues.push({
          path: `${path}.endSec`,
          message: `The card stays ${seconds(card.endSec - card.startSec)}; with its letters typed a frame each it needs at least ${seconds(least)} to type and be read. Keep it longer or give it fewer words.`,
        });
      }
      previous = card;
    });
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
  const spoken = scene.voiceover.trim().length > 0 || scene.overlayText.trim().length > 0;
  if (spoken && entry.cards.length === 0) {
    issues.push({
      path: `scenes[${position}].cards`,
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

function endCardIssues(output: DesignOutput, input: DesignInput): Issue[] {
  const issues: Issue[] = [];
  const { endCard } = output;
  if (endCard.headline.trim().length === 0) {
    issues.push({
      path: "endCard.headline",
      message: "The end card needs its headline: the copy's call to action.",
    });
  }
  if (endCard.contact.trim().length > 0) {
    const sources = [input.copy.cta, input.copy.caption, input.copy.script.hookText]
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

/** A revision that returns the previous spec unchanged. */
function unchangedRevisionIssues(output: DesignOutput, input: DesignInput): Issue[] {
  if (input.feedback === null || input.previousSpec === null) return [];
  return canonical(output) === canonical(input.previousSpec)
    ? [
        {
          path: "scenes",
          message:
            "This is the previous design unchanged; apply the feedback to the cards, cuts, music or end card.",
        },
      ]
    : [];
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(item).sort())
      sorted[key] = (item as Record<string, unknown>)[key];
    return sorted;
  });
}

function joinPath(prefix: string, path: string): string {
  if (!prefix || !path) return prefix || path;
  return path.startsWith("[") ? `${prefix}${path}` : `${prefix}.${path}`;
}

function bannedWordIssues(value: unknown, matcher: BannedWordMatcher, prefix = ""): Issue[] {
  return matcher.scan(value, { ignoreKeys: DESIGN_BANNED_SCAN_IGNORE }).map((hit) => ({
    path: joinPath(prefix, hit.path),
    message: `Uses the banned word "${hit.term}"${hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`}. Rewrite without it.`,
  }));
}

/** The brand's banned words, what its visual style never shows, and ENMO's modest-visuals terms. */
export function designBannedWords(brand: DesignInput["brand"]): BannedWordMatcher {
  return compileBannedWords([
    ...brand.bannedWords,
    ...DESIGN_MODESTY_TERMS,
    ...brand.visualStyle.avoid,
  ]);
}

/** VISUAL_DIRECTOR.design business rules; [] when the spec can be rendered. */
export function validateDesign(output: DesignOutput, input: DesignInput): Issue[] {
  const { script } = input.copy;
  const issues: Issue[] = [...designTimingIssues(output, script)];
  output.scenes.forEach((entry, position) => {
    const scene = script.scenes[position];
    if (!scene || entry.sceneIndex !== scene.index) return;
    if (position === 0 && entry.cutIn !== "cut") {
      issues.push({
        path: "scenes[0].cutIn",
        message: 'The first scene has nothing before it to cut from; use "cut".',
      });
    }
    issues.push(...cardContentIssues(entry, scene, position, input.copy));
    issues.push(...cutawayIssues(entry, scene, position, input.copy));
  });
  if (output.scenes.every((entry) => entry.cards.length === 0)) {
    issues.push({
      path: "scenes",
      message: "The reel has no caption card at all; set each scene's idea on screen.",
    });
  }
  issues.push(...endCardIssues(output, input));
  issues.push(...unchangedRevisionIssues(output, input));
  issues.push(...bannedWordIssues(output, designBannedWords(input.brand)));
  return issues;
}

/** VISUAL_DIRECTOR.designReview business rules; [] when the verdict can be acted on. */
export function validateDesignReview(
  output: DesignReviewOutput,
  input: DesignReviewInput,
): Issue[] {
  const issues: Issue[] = [];
  if (output.verdict === "revise") {
    if (output.notes === null || output.notes.trim().length === 0) {
      issues.push({
        path: "notes",
        message:
          "A revise verdict needs notes: what the Designer should change, concrete enough to act on.",
      });
    }
    if (output.issues.every((issue) => issue.trim().length === 0)) {
      issues.push({
        path: "issues",
        message: "Say what is wrong with the design: a revise verdict needs at least one issue.",
      });
    }
  } else if (output.notes !== null) {
    issues.push({
      path: "notes",
      message: "An accept verdict asks for no change; set notes to null.",
    });
  }
  const matcher = designBannedWords(input.brand);
  issues.push(
    ...bannedWordIssues(output.notes, matcher, "notes"),
    ...bannedWordIssues(output.issues, matcher, "issues"),
  );
  return issues;
}
