import { describe, expect, it } from "vitest";
import { TalkingHeadCard } from "../src/talking-head/props";
import { units, withKashida } from "../src/talking-head/typing";

describe("kinetic caption typing", () => {
  it("types a letter and its shadda together, so a mark never appears on its own", () => {
    expect(units("بيكبّر")).toEqual(["ب", "ي", "ك", "بّ", "ر"]);
    expect(units("تلقائياً")).toEqual(["ت", "ل", "ق", "ا", "ئ", "ي", "اً"]);
  });

  it("types every letter of a plain word one at a time", () => {
    expect(units("النتائج").join("")).toBe("النتائج");
    expect(units("النتائج")).toHaveLength(7);
  });

  it("puts the kashida after the split point, and leaves the word alone at count 0", () => {
    const tatweel = String.fromCharCode(0x0640);
    expect(withKashida("وقت", 2, 3)).toBe(`وق${tatweel.repeat(3)}ت`);
    expect(withKashida("وقت", 2, 0)).toBe("وقت");
    expect(withKashida("وقت", 0, 3)).toBe("وقت");
  });

  it("moves a split that lands on a mark past it, so the kashida never sits under a shadda", () => {
    const tatweel = String.fromCharCode(0x0640);
    // In بيكبّر the shadda is at index 4, on the second ب: a split of 4 falls between them.
    expect(withKashida("بيكبّر", 4, 2)).toBe(`بيكبّ${tatweel.repeat(2)}ر`);
  });

  it("keeps the Quranic annotation marks and the extended marks on their letter", () => {
    expect(units("\u0628\u0610\u064A")).toEqual(["\u0628\u0610", "\u064A"]);
    expect(units("\u0628\u08D3\u064A")).toEqual(["\u0628\u08D3", "\u064A"]);
  });

  it("accepts a two-line card with a stroke", () => {
    const card = TalkingHeadCard.parse({
      from: 2,
      to: 44,
      bottom: 330,
      lines: [
        { words: [0, 1, 2], size: 70, anim: "type" },
        { words: [3], size: 128, anim: "type" },
      ],
      deco: [{ kind: "underline", line: 1, tone: "alert" }],
    });
    expect(card.deco[0]).toEqual({ kind: "underline", line: 1, delay: 0, tone: "alert" });
  });
});
