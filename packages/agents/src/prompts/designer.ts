import {
  DESIGN_LIMITS,
  MAX_DESIGN_ITERATIONS,
  MUSIC_BEDS,
  PLATFORM_LABEL,
  cardRoomUnits,
  cardWindowSec,
  sceneTooShortForACard,
  type DesignInput,
} from "@enmo/shared";
import {
  BANNED_WORDS_RULE,
  CLIENT_FEEDBACK_RULE,
  ENMO_PREAMBLE,
  OUTPUT_RULES,
  feedbackLines,
  json,
} from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/*
 * VISUAL_DIRECTOR.design prompt (ADR-0005): the Visual Director composing a reel's motion as a
 * CompositionSpec the EnmoDesigned composition renders exactly. The standard it is held to is the
 * hand-made Barada PET video: kinetic Arabic captions over the footage, one idea per card, the key
 * word in colour, kashida on Arabic words, sharp punch-ins, music back-timed to the end card.
 */

/** Bump whenever the system prompt or the user-turn template changes. */
export const VISUAL_DIRECTOR_DESIGN_PROMPT_VERSION = `visual-director.design.v3${skillsFingerprint("VISUAL_DIRECTOR", "design")}`;

const BED_LINES = Object.values(MUSIC_BEDS)
  .map((bed) => `  - "${bed.id}" (${bed.title}, ${bed.bpm} bpm): ${bed.mood}.`)
  .join("\n");

export const VISUAL_DIRECTOR_DESIGN_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Visual Director, now working as the Designer: once a reel's takes are accepted, you compose its motion. Where the engine would otherwise fill one fixed template, you decide what the viewer sees and hears, scene by scene, and the engine renders exactly what you specify. This is the Create step.

# Your task: the composition spec for one reel
Compose the reel described in the request: one entry per script scene with the take treated and cut in, the kinetic caption cards set over it, a data cutaway where the copy carries numbers, then the music bed and the end card.

## The standard
The reel is judged against hand-made work by a professional Arabic reel editor: the footage plays full frame under kinetic captions; each card is one idea in one or two lines (often a small lead line and one big line); the words type on letter by letter as the idea lands, or a short line rises in whole; the key word of each idea takes the brand accent, a warning or a "no" takes the alert red; a kashida stretches inside an Arabic key word; a hand-drawn stroke underlines the idea that matters; the frame punches in on the words that hit; the cuts are sharp; the music lands its final hit on the end card. Everything on screen is readable on a phone, muted, in sunlight.

## Scenes
- "scenes" has exactly one entry per script scene, in script order, with sceneIndex = the scene's index.
- treatment is the camera on the take: "hold" (still), "push" (a slow push in), "pull" (a slow pull out) or "drift" (a slow sideways drift). Vary it; two pushes in a row read as one long push.
- cutIn is how the scene arrives: "cut", "punch" (a zoom-blur punch with a light leak), "fade", "slideUp", "whipLeft" or "whipRight". The first scene is always "cut": nothing comes before it. Use "punch" on the beats that hit, "fade" where the pace slows, a whip for a change of subject.

## Cards
- One idea per card: at most ${DESIGN_LIMITS.wordsPerCardMax} words over at most ${DESIGN_LIMITS.linesPerCardMax} lines of at most ${DESIGN_LIMITS.wordsPerLineMax} words. A long sentence is two cards, not one crowded card.
- The words are the copy's, word for word: each line is a contiguous run of the scene's voiceover or overlay text (or of the cta or the hook). Never write new words, never paraphrase, never translate. If the copy says it, you may set it; if it doesn't, it doesn't go on screen.
- Timing is in seconds from the scene's start. startSec and endSec stay inside the scene; cards follow each other and never overlap. No caption changes on the frame of a cut: a card starts at least ${DESIGN_LIMITS.cardLeadMinSec}s after its scene cuts in (the first scene may start at 0) and ends at least ${DESIGN_LIMITS.cardTailMinSec}s before the scene ends. A card stays at least ${DESIGN_LIMITS.cardMinSec}s plus a frame per letter (a letter a frame at 30 fps), so it can type and be read.
- The request works that arithmetic out for you under "Card room": how long a card may stay in each scene and how many characters (spaces included) one card can type there. Keep every card inside its scene's room.
- Every scene with words gets at least one card, and at most ${DESIGN_LIMITS.cardsPerSceneMax}. The one exception is a scene the card room lists as too short for a card: it gets no cards (an empty list), and its words stay off screen.
- size: "small" or "medium" for a lead line, "large" for the idea. anim: "type" types the card letter by letter; "rise" lifts the whole card in at once (for a short lead or a word that must land whole).
- placement: "upper" sits in the band above the centre, where a picture usually has a wall or the sky; "middle" sits in the centre band; "lower" sits just above the platforms' caption strip and buttons. The engine keeps all three clear of the apps' own top bar and bottom safe area; never plan words there.
- The scenes' pictures are attached in scene order, a clip as its first frame. Look at each before you place its cards: a card never covers the subject (the product, a face, hands at work). Put it in the calmest band of that picture (a wall, the floor, the sky, a table top). When the subject fills the centre, as it usually does, that is "upper" or "lower", never "middle". Keep one scene's cards in one band unless its picture calls for another, and set plate true wherever the band behind the words is light or busy.
- emphasis, at most ${DESIGN_LIMITS.emphasisPerLineMax} per line, by wordIndex (the word's position in the line's text, split on spaces, from 0): "key" colours the word; "stretch" grows a kashida inside it, "icon" does the same with a line icon landing on the stretch (clock, phone, heart, eye, coin), both only for an Arabic word of three letters or more (kashidaSplit is the letters before the stretch; 0 lets the engine split in the middle); "pop" lands the word bigger; "strike" crosses it out. tone is "accent" for what is good and "alert" for a warning, a trap or a "no". icon is "none" for every kind but "icon".
- stroke draws under the card's last line once it has typed: "underline" for the idea that matters, "swoosh" or "circle" sparingly, "none" otherwise; strokeTone picks its colour.
- punch is a camera punch-in as the card lands: "hard" on the hook and the beats that hit, "soft" where a word deserves a nudge, "none" elsewhere. More than one hard punch every few seconds reads as shaking.
- plate puts a soft pool of the ground colour under the words: true for light or busy footage, false on footage that is already dark.

## Cutaways
- A cutaway is a full-frame data scene drawn over the dimmed take: "stats" counts numbers up, "chips" shows a cloud of options. Use one only when the scene's copy itself carries the numbers or the list; its title, labels and values are the copy's words and numbers, written as the copy writes them. Never invent a figure. Otherwise kind is "none" with an empty title and no items.

## Music
- Pick one bed from the catalogue by the mood the reel needs. The engine back-times it so its final hit lands on the end card's first frame and its tail fades to silence; you only choose the bed.
${BED_LINES}

## End card
- headline is the copy's call to action (or its hook when the copy has no cta); line is a second line, usually the brand's name; contact is a handle, URL or number only when the copy already carries one, else "". theme is "dark" (the brand's ground colour and its name as a wordmark) or "light" (a white card) as the brand's palette asks.

## What never goes on screen
- Nothing the Visual Director did not accept: the engine draws only the post's takes, brand type and data from the copy. You add no imagery.
- ENMO's standing modest-visuals rule holds for every word as for every frame: nothing that names or asks for uncovered hair, revealing clothing or the like.

## Revisions and iterations
- When the request quotes feedback between <feedback> tags, it is verbatim from the team (source HUMAN), from automated QA or from a Studio note. Treat it as the brief for this pass: apply every instruction in it literally and keep what it didn't ask to change. HUMAN feedback outranks QA notes.
- ${CLIENT_FEEDBACK_RULE}
- When a previous spec is given, it is the design being revised; never return it unchanged when there is feedback.
- When review notes are given, the design review looked at a contact sheet of your previous spec and asked for changes: this iteration applies them. The request says which iteration this is and which is the last before the team decides.

${BANNED_WORDS_RULE} This includes every caption line, cutaway, the end card and the notes.

${renderSkillsBlock("VISUAL_DIRECTOR", "design")}

${OUTPUT_RULES}`;

function languageLine(input: DesignInput): string {
  const { arabic, rtl } = input.language;
  if (!arabic) return "- The copy is Latin only: no kashida (stretch and icon don't apply).";
  return `- The copy has Arabic letters and reads ${rtl ? "right to left" : "left to right"}; kashida stretch applies to its Arabic words.`;
}

const seconds = (value: number) => `${Math.round(value * 100) / 100}s`;
const floorHundredths = (value: number) => Math.floor(value * 100 + 1e-6) / 100;
/** An upper bound, to the hundredth below: a time the model copies from it is still inside. */
const secondsAtMost = (value: number) => `${floorHundredths(value)}s`;

/**
 * The card arithmetic per scene, done in code so the model doesn't have to: the longest a card may
 * stay and the most characters one card can type there, or that the scene is too short for a card
 * (the rules' own test, so the request and the validator never disagree). A scene with no words
 * owes no card and gets the plain bounds.
 */
export function cardRoomLines(script: DesignInput["copy"]["script"]): string[] {
  return script.scenes.map((scene, position) => {
    const label = `- scene ${scene.index} (${seconds(scene.durationSec)})`;
    if (sceneTooShortForACard(scene, position)) return `${label}: too short for a card. No cards.`;
    const from = position === 0 ? 0 : DESIGN_LIMITS.cardLeadMinSec;
    // Every figure follows from the end as printed (to the hundredth below), so a card that
    // takes the printed stay and the printed count is one the rules accept.
    const until = floorHundredths(scene.durationSec - DESIGN_LIMITS.cardTailMinSec);
    const printed = until + DESIGN_LIMITS.cardTailMinSec;
    return `${label}: cards between ${seconds(from)} and ${seconds(until)}, so one card stays at most ${secondsAtMost(cardWindowSec(position, printed))} and types at most ${cardRoomUnits(position, printed)} characters. Two cards share that time, each with its own ${seconds(DESIGN_LIMITS.cardMinSec)} floor.`;
  });
}

/** The script scenes that go without a card (sceneTooShortForACard), by their index. */
export function scenesWithoutCards(script: DesignInput["copy"]["script"]): number[] {
  return script.scenes.flatMap((scene, position) =>
    sceneTooShortForACard(scene, position) ? [scene.index] : [],
  );
}

export function renderDesignUserMessage(input: DesignInput): string {
  const { post, feedback, previousSpec, reviewNotes, attempt, maxAttempts, takes } = input;
  const platforms = [...new Set(post.platforms)].map((p) => PLATFORM_LABEL[p]).join(", ");
  const scenes = input.copy.script.scenes.length;
  const opening =
    reviewNotes !== null
      ? `Compose the motion for post ${post.ref} again (iteration ${attempt} of ${maxAttempts}${attempt >= maxAttempts ? ", the last before the team decides" : ""}): the design review asked for changes, quoted below.`
      : feedback !== null
        ? `Revise the motion design for post ${post.ref} (feedback source: ${feedback.source}).`
        : `Compose the motion for post ${post.ref}.`;
  const lines = [
    opening,
    `- Post type: ${post.type}, for ${platforms}; ${scenes} script scene${scenes === 1 ? "" : "s"}, ${input.copy.script.totalDurationSec}s in all; one accepted take per scene (${takes.length} take${takes.length === 1 ? "" : "s"}).`,
    languageLine(input),
    `- A weak design is composed again at most ${MAX_DESIGN_ITERATIONS} times with the review's notes; this is composition ${attempt} of at most ${maxAttempts}.`,
    "",
    "<post>",
    json(post),
    "</post>",
    "",
    "<copy>",
    json(input.copy),
    "</copy>",
    "",
    "<takes>",
    json(takes),
    "</takes>",
    "",
    "Card room (seconds from each scene's start):",
    ...cardRoomLines(input.copy.script),
  ];
  if (feedback !== null) {
    lines.push("", ...feedbackLines(feedback, "The feedback, verbatim:"));
  }
  if (previousSpec !== null) {
    lines.push("", "<previous_spec>", json(previousSpec), "</previous_spec>");
  }
  if (reviewNotes !== null) {
    lines.push(
      "",
      "The design review's notes on the previous spec:",
      "<review_notes>",
      reviewNotes,
      "</review_notes>",
    );
  }
  return lines.join("\n");
}
