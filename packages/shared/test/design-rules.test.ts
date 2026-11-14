import { describe, expect, it } from "vitest";
import {
  DESIGN_LIMITS,
  cardRoomUnits,
  cardWindowSec,
  firstCardWord,
  sceneHoldsACard,
  sceneMinSecForCard,
  sceneTooShortForACard,
} from "../src";

/*
 * The card arithmetic the Copywriter's check, the Designer's prompt and the design rules share.
 * The case that matters: on 13 Nov 2026 a 5-second reel had two 1-second scenes with on-screen
 * text, and no card can stay its floor inside a 1-second scene.
 */

const scene = (durationSec: number, overlayText: string, voiceover = "") => ({
  durationSec,
  overlayText,
  voiceover,
});

describe("the room a scene has for a caption card", () => {
  it("leaves the first scene everything but the tail, and later scenes less the lead", () => {
    expect(cardWindowSec(0, 3)).toBeCloseTo(3 - DESIGN_LIMITS.cardTailMinSec, 6);
    expect(cardWindowSec(1, 3)).toBeCloseTo(
      3 - DESIGN_LIMITS.cardLeadMinSec - DESIGN_LIMITS.cardTailMinSec,
      6,
    );
  });

  it("has no room for any card in a one-second scene after the first", () => {
    // 1s less the 0.15s lead and the 0.1s tail is 0.75s, under the 0.8s every card stays.
    expect(cardWindowSec(1, 1)).toBeLessThan(DESIGN_LIMITS.cardMinSec);
    expect(cardRoomUnits(1, 1)).toBe(0);
    expect(cardRoomUnits(2, 1)).toBe(0);
  });

  it("counts a letter a frame once the floor is paid", () => {
    // First scene, 3s: 2.9s clear of the tail, less 0.8s, at 30 letters a second.
    expect(cardRoomUnits(0, 3)).toBe(63);
    // A later scene of 2s: 1.75s, less 0.8s.
    expect(cardRoomUnits(1, 2)).toBe(28);
    // Exactly enough for twelve letters.
    expect(cardRoomUnits(1, 1.45)).toBe(12);
    expect(cardRoomUnits(1, 0.2)).toBe(0);
  });

  it("gives the scene length a card of so many letters needs, the inverse of the room", () => {
    expect(sceneMinSecForCard(1, 24)).toBeCloseTo(1.85, 6);
    expect(sceneMinSecForCard(0, 27)).toBeCloseTo(1.8, 6);
    for (const units of [1, 8, 24, 40]) {
      const needed = sceneMinSecForCard(1, units);
      expect(cardRoomUnits(1, needed)).toBe(units);
      expect(cardRoomUnits(1, needed - 0.02)).toBeLessThan(units);
    }
  });

  it("never says no room where the per-card checks, with their slack, would pass a card", () => {
    // Those checks let the start, the end and the stay each be off by a millionth of a second.
    const needed = sceneMinSecForCard(1, 1);
    expect(cardRoomUnits(1, needed - 2e-6)).toBe(1);
    expect(cardRoomUnits(1, needed - 1e-4)).toBe(0);
  });
});

describe("the word a scene's first card opens with", () => {
  it("is the first of its on-screen text, else of what is spoken, as a card types it", () => {
    expect(firstCardWord(scene(2, "منذ 2005"))).toBe("منذ");
    expect(firstCardWord(scene(2, "", "Don't wait."))).toBe("Don't");
    expect(firstCardWord(scene(2, "“Fresh”, daily", "Something else"))).toBe("Fresh");
    // Punctuation alone is not a word: the spoken line is next.
    expect(firstCardWord(scene(2, " | ", "Now."))).toBe("Now");
    expect(firstCardWord(scene(2, "", ""))).toBeNull();
    expect(firstCardWord(scene(2, " — ", "…"))).toBeNull();
  });
});

describe("whether a scene owes a card", () => {
  it("owes none when one card can't type even its first word", () => {
    expect(sceneHoldsACard(scene(1, "منذ 2005"), 1)).toBe(false);
    expect(sceneTooShortForACard(scene(1, "منذ 2005"), 1)).toBe(true);
    // 1.2s after the first scene leaves 0.15s over the floor: four letters, and "منذ" is three.
    expect(sceneHoldsACard(scene(1.2, "منذ 2005"), 1)).toBe(true);
    expect(sceneTooShortForACard(scene(1.2, "منذ 2005"), 1)).toBe(false);
    expect(sceneHoldsACard(scene(1.2, "Thermoforming"), 1)).toBe(false);
  });

  it("measures the first word whole, so a contraction is not cut down to a letter", () => {
    // 1.15s leaves room for three letters. "Don't" is five: no card is owed, and none is asked
    // for that only "Don" or "t" could fill.
    expect(cardRoomUnits(1, 1.15)).toBe(3);
    expect(sceneHoldsACard(scene(1.15, "", "Don't wait"), 1)).toBe(false);
    expect(sceneTooShortForACard(scene(1.15, "", "Don't wait"), 1)).toBe(true);
    // A short later word doesn't bring the duty back: the card would open mid-sentence.
    expect(sceneHoldsACard(scene(1.15, "Thermoforming now"), 1)).toBe(false);
  });

  it("counts spoken words as much as shown ones", () => {
    expect(sceneHoldsACard(scene(1.2, "", "Now."), 1)).toBe(true);
  });

  it("owes nothing to a scene with no words, which is not a scene too short for a card", () => {
    expect(sceneHoldsACard(scene(5, "", ""), 1)).toBe(false);
    expect(sceneTooShortForACard(scene(5, "", ""), 1)).toBe(false);
    expect(sceneTooShortForACard(scene(0.3, " | ", ""), 1)).toBe(false);
  });
});
