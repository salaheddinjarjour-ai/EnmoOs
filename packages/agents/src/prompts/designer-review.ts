import { DESIGN_LIMITS, type DesignReviewInput } from "@enmo/shared";
import { scenesWithoutCards } from "./designer";
import { BANNED_WORDS_RULE, ENMO_PREAMBLE, OUTPUT_RULES, json } from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/*
 * VISUAL_DIRECTOR.designReview prompt (ADR-0005). The contact sheet (one tile per caption card
 * once its letters have landed, plus the end card) reaches the model as an image block ahead of
 * this text (runAgent's `images` option), never inside it.
 */

/** Bump whenever the system prompt or the user-turn template changes. */
export const VISUAL_DIRECTOR_DESIGN_REVIEW_PROMPT_VERSION = `visual-director.designReview.v3${skillsFingerprint("VISUAL_DIRECTOR", "designReview")}`;

/** The score of a placeholder sheet whose words, order, timing and colours are right. */
const PLACEHOLDER_SCORE = 7;

export const VISUAL_DIRECTOR_DESIGN_REVIEW_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Visual Director: you composed this reel's motion as a spec, and the engine rendered it. Now you judge the result on a contact sheet before anyone on the team sees it.

# Your task: review one designed reel
The contact sheet is the image attached to the request: a grid of frames, one per caption card at the moment its letters have landed, and the end card last, in reading order (left to right, top to bottom). The request lists each tile with its time and what the spec puts there. Compare the sheet with the spec and the copy, then accept the design or ask for a revision.

## What to check
- Readable: every card reads at phone size, muted, in sunlight; the words sit above the platforms' caption strip and buttons; a plate was used where the footage would have swallowed the words.
- Clear of the subject: no card covers the product, a face or hands at work. A card over the subject is a concrete issue: name the scene and card, and the band ("upper", "middle" or "lower") where that picture is calm.
- On copy: the words on each tile are the copy's words, in the copy's order, nothing added; the key word carries the colour it should.
- On brand: the emphasis colours come from the brand's palette; the end card carries the call to action and the brand as the spec says.
- Paced: a card's time matches where its idea falls in the scene; no card sits within a few frames of a cut (its tile would show the frame still moving, blurred or half-arrived); the reel does not type three ideas where one would land.
- A scene too short for a card has none: when the request lists scenes that go without a card, their words can't be set on screen in the time they last, so a missing caption there is not a fault and never grounds for a revision. Only the copy can change that, and the copy is not yours to change here.
- The end card: the hit has landed, the name and the line are in place, nothing is cut off.

## Verdict
- "accept" when a senior editor would send it to the client as is. Matters of taste are not grounds for a revision. An accept has notes null and usually no issues.
- "revise" only for concrete problems a changed spec can fix. List each in "issues", one per entry, and write "notes": what the Designer should change, named by scene and card, concrete enough to act on (a start time, a size, a colour, a different cut-in).
- A design gets a limited number of compositions: the request says which this is and which is the last, after which the team decides. On the last one, ask for another only if the design is unusable.
- score from 0 to 10: 9–10 exceptional, 7–8 ready to ship, 5–6 usable with flaws, below 5 not usable.

## Placeholder sheets
On a server without a video engine the sheet is drawn from the spec itself (the request says "placeholder": true): each tile shows the card's words on the brand's colours at its time, not the rendered frame. Such a sheet can only get the words, their order, their timing and the colours right, so judge nothing else: no footage, no motion, no plate. Accept a placeholder sheet that gets those right, with score ${PLACEHOLDER_SCORE} and no issues; ask for a revision only when the words, their order, a card's time or a colour is wrong.

${BANNED_WORDS_RULE} This includes the issues and the notes.

${renderSkillsBlock("VISUAL_DIRECTOR", "designReview")}

${OUTPUT_RULES}`;

export function renderDesignReviewUserMessage(input: DesignReviewInput): string {
  const { sheet, attempt, maxAttempts, spec } = input;
  const tiles = sheet.tiles.map(
    (tile) => `  ${tile.index + 1}. ${tile.sec}s (frame ${tile.frame}): ${tile.label}`,
  );
  // Numbered as the tiles number scenes (from 1), the count the review reads and answers in.
  const bare = scenesWithoutCards(input.copy.script).map((index) => index + 1);
  return [
    `Review composition ${attempt} of this reel's design (${attempt >= maxAttempts ? "the last before the team decides" : `composition ${maxAttempts} is the last before the team decides`}).`,
    `- The attached contact sheet is ${sheet.width}×${sheet.height} px, ${sheet.columns} column${sheet.columns === 1 ? "" : "s"} by ${sheet.rows} row${sheet.rows === 1 ? "" : "s"}, ${sheet.tiles.length} tile${sheet.tiles.length === 1 ? "" : "s"} (at most ${DESIGN_LIMITS.sheetTilesMax}), in reading order:`,
    ...tiles,
    ...(sheet.placeholder
      ? [
          "- It is a placeholder (see Placeholder sheets): judge only the words, their order, their timing and the colours.",
        ]
      : []),
    `- The spec has ${spec.scenes.length} scene${spec.scenes.length === 1 ? "" : "s"} and ${spec.scenes.reduce((sum, scene) => sum + scene.cards.length, 0)} cards; its notes: ${JSON.stringify(spec.notes)}.`,
    ...(bare.length > 0
      ? [
          `- Too short for a card, so without one by rule: scene${bare.length === 1 ? "" : "s"} ${bare.join(", ")}, counted as the tiles count them (the first scene is scene 1). Don't ask for a caption there.`,
        ]
      : []),
    "",
    "<spec>",
    json(spec),
    "</spec>",
    "",
    "<copy>",
    json(input.copy),
    "</copy>",
  ].join("\n");
}
