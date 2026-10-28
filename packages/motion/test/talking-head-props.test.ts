import { describe, expect, it } from "vitest";
import { TalkingHeadProps } from "../src/talking-head/props";

/*
 * Remotion reads <Composition schema> only in the Studio, so Root.tsx parses the props itself in
 * calculateMetadata. These are the checks that stop a props file from reaching a frame it would
 * crash on (an index past the words, a Sequence of no length) or draw wrong (a 3-digit colour).
 */

const WORDS = [
  { text: "في", from: 0, to: 6 },
  { text: "بردى", from: 6, to: 14 },
  { text: "باك", from: 14, to: 22 },
];

const BASE = {
  video: "edit.mp4",
  durationInFrames: 120,
  cuts: [{ from: 0, zoom: 1 }],
  words: WORDS,
  lines: [{ start: 0, end: 3 }],
  endCard: { from: 100, cta: "", line: "", url: "" },
  palette: { accent: "#51D07D", text: "#FFFFFF", ink: "#060606" },
};

const CARD = { from: 0, to: 20, bottom: 300, lines: [{ words: [0], size: 70, anim: "type" }] };

describe("TalkingHeadProps", () => {
  it("fills in what a props file leaves out", () => {
    const parsed = TalkingHeadProps.parse(BASE);
    expect(parsed.palette.alert).toBe("#FF5A6E");
    expect(parsed.endCard.theme).toBe("dark");
    expect(parsed.cards).toEqual([]);
    expect(parsed.captionStyle).toBe("karaoke");
  });

  it("refuses a range that ends before it starts, before a frame is drawn", () => {
    expect(() =>
      TalkingHeadProps.parse({ ...BASE, broll: [{ from: 40, to: 40, src: "b.mp4" }] }),
    ).toThrow(/before it starts/);
    expect(() =>
      TalkingHeadProps.parse({ ...BASE, cards: [{ ...CARD, from: 10, to: 5 }] }),
    ).toThrow(/before it starts/);
    expect(() =>
      TalkingHeadProps.parse({
        ...BASE,
        cutaways: [{ from: 30, to: 30, kind: "likes", image: null, markAt: null }],
      }),
    ).toThrow(/before it starts/);
  });

  it("refuses a word index past the words", () => {
    expect(() => TalkingHeadProps.parse({ ...BASE, emphasis: [{ word: 3, kind: "key" }] })).toThrow(
      /past the 3 words/,
    );
    expect(() => TalkingHeadProps.parse({ ...BASE, lines: [{ start: 0, end: 4 }] })).toThrow(
      /3 words/,
    );
    expect(() =>
      TalkingHeadProps.parse({
        ...BASE,
        cards: [{ ...CARD, lines: [{ words: [0, 7], size: 70, anim: "type" }] }],
      }),
    ).toThrow(/past the 3 words/);
    expect(() =>
      TalkingHeadProps.parse({
        ...BASE,
        cards: [{ ...CARD, deco: [{ kind: "underline", line: 1 }] }],
      }),
    ).toThrow(/past the card's 1 line/);
  });

  it("refuses a stretch without a split point, and an icon without an icon", () => {
    expect(() =>
      TalkingHeadProps.parse({ ...BASE, emphasis: [{ word: 1, kind: "stretch" }] }),
    ).toThrow(/split/);
    expect(() =>
      TalkingHeadProps.parse({ ...BASE, emphasis: [{ word: 1, kind: "icon", split: 2 }] }),
    ).toThrow(/needs an icon/);
  });

  it("refuses an end card that starts after the reel ends, and a colour that is not #RRGGBB", () => {
    expect(() =>
      TalkingHeadProps.parse({ ...BASE, endCard: { ...BASE.endCard, from: 121 } }),
    ).toThrow(/after the reel ends/);
    expect(() =>
      TalkingHeadProps.parse({ ...BASE, palette: { ...BASE.palette, ink: "#fff" } }),
    ).toThrow(/#RRGGBB/);
  });
});
