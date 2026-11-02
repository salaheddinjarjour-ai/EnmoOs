import { describe, expect, it } from "vitest";
import {
  FRAME_TEMPLATES,
  applyFrameTemplate,
  fitCardsToScene,
  moveFrame,
  moveScene,
  moveSlide,
  newCardFor,
  retimeScene,
  sceneMaxSec,
  specTimeline,
  syncSceneText,
  templateOf,
  validateCompositionSpec,
  type AdapterFrame,
  type CompositionSpec,
  type CopywriterOutput,
  type DesignScene,
  type Scene,
  type Script,
} from "../src";

/* The Studio editor's helpers over a script and its composition spec (design-edit.ts). */

function scene(index: number, startSec: number, durationSec: number, overlayText: string): Scene {
  return { index, startSec, durationSec, voiceover: "", overlayText, visualNote: "" };
}

const SCRIPT: Script = {
  totalDurationSec: 6,
  hookTimestampSec: 1,
  hookText: "Fresh every morning",
  scenes: [scene(0, 0, 3, "Fresh every morning"), scene(1, 3, 3, "Baked before you wake")],
};

function entry(sceneIndex: number, cards: DesignScene["cards"]): DesignScene {
  return {
    sceneIndex,
    treatment: "push",
    cutIn: sceneIndex === 0 ? "cut" : "fade",
    cards,
    cutaway: { kind: "none", title: "", items: [] },
  };
}

const CARD = {
  anim: "type",
  placement: "lower",
  stroke: "none",
  strokeTone: "text",
  punch: "none",
  plate: false,
} as const;

const SPEC: CompositionSpec = {
  scenes: [
    entry(0, [
      {
        ...CARD,
        startSec: 0.2,
        endSec: 2.0,
        lines: [{ text: "Fresh every morning", size: "large", emphasis: [] }],
      },
    ]),
    entry(1, [
      {
        ...CARD,
        startSec: 0.3,
        endSec: 1.55,
        lines: [{ text: "Baked before", size: "large", emphasis: [] }],
      },
      {
        ...CARD,
        startSec: 1.7,
        endSec: 2.85,
        lines: [{ text: "you wake", size: "large", emphasis: [] }],
      },
    ]),
  ],
  music: { bed: "pulse" },
  endCard: { headline: "Come by", line: "Noor", contact: "", theme: "dark" },
  notes: "",
};

const COPY: CopywriterOutput = {
  caption: "Fresh every morning.",
  hashtags: [],
  cta: "Come by",
  altText: "",
  platformCaptions: [],
  script: SCRIPT,
  slides: null,
  onScreenText: null,
};

describe("retimeScene", () => {
  it("sets the scene's length, moves the scenes after it and keeps the script contiguous", () => {
    const script = retimeScene(SCRIPT, 0, 4.5);
    expect(script.scenes.map((s) => [s.startSec, s.durationSec])).toEqual([
      [0, 4.5],
      [4.5, 3],
    ]);
    expect(script.totalDurationSec).toBe(7.5);
    expect(script.hookTimestampSec).toBe(1);
  });

  it("clamps to half a second and to what the script's cap leaves the scene", () => {
    expect(retimeScene(SCRIPT, 1, 0.1).scenes[1]!.durationSec).toBe(0.5);
    expect(sceneMaxSec(SCRIPT, 1)).toBe(87);
    expect(retimeScene(SCRIPT, 1, 500).scenes[1]!.durationSec).toBe(87);
    expect(retimeScene(SCRIPT, 5, 2)).toBe(SCRIPT);
  });

  it("keeps the hook inside a first scene that got shorter", () => {
    expect(retimeScene(SCRIPT, 0, 0.6).hookTimestampSec).toBe(0.6);
  });
});

describe("fitCardsToScene", () => {
  it("leaves cards that fit alone", () => {
    expect(fitCardsToScene(SPEC.scenes[1]!, 3, 1)).toEqual(SPEC.scenes[1]);
  });

  it("cuts a card back to the tail and drops one that has no time left", () => {
    // 1.6 s leaves 1.5 s before the tail: the first card ("Baked before", 1.2 s at least) is cut
    // back to it, the second has no time at all.
    const fitted = fitCardsToScene(SPEC.scenes[1]!, 1.6, 1);
    expect(fitted.cards).toHaveLength(1);
    expect(fitted.cards[0]).toMatchObject({ startSec: 0.3, endSec: 1.5 });
    // 1.2 s leaves 0.8 s: too short for the first card's letters, so it goes too.
    expect(fitCardsToScene(SPEC.scenes[1]!, 1.2, 1).cards).toEqual([]);
  });

  it("never starts a card before the cut's lead", () => {
    const early = { ...SPEC.scenes[1]!, cards: [{ ...SPEC.scenes[1]!.cards[0]!, startSec: 0 }] };
    expect(fitCardsToScene(early, 3, 1).cards[0]!.startSec).toBe(0.15);
  });
});

describe("moveScene", () => {
  it("moves the scene in the script and the spec, re-indexes both and reports the order", () => {
    const moved = moveScene(COPY, SPEC, 1, 0);
    expect(moved.order).toEqual([1, 0]);
    expect(moved.copy.script!.scenes.map((s) => [s.index, s.startSec, s.overlayText])).toEqual([
      [0, 0, "Baked before you wake"],
      [1, 3, "Fresh every morning"],
    ]);
    // The scene that comes first now cuts; the other keeps its own cut-in (a hard cut is one).
    expect(moved.spec.scenes.map((s) => [s.sceneIndex, s.cutIn, s.cards.length])).toEqual([
      [0, "cut", 2],
      [1, "cut", 1],
    ]);
    expect(
      validateCompositionSpec(
        moved.spec,
        { script: moved.copy.script!, cta: COPY.cta, caption: COPY.caption },
        { bannedWords: [], avoid: [] },
      ),
    ).toEqual([]);
  });

  it("is a no-op for the same position or one off the end", () => {
    expect(moveScene(COPY, SPEC, 0, 0).copy).toBe(COPY);
    expect(moveScene(COPY, SPEC, 0, 4).copy).toBe(COPY);
  });
});

describe("syncSceneText", () => {
  const context = { cta: COPY.cta, hookText: SCRIPT.hookText };

  it("leaves the scene alone while every card line is a run of the copy", () => {
    expect(syncSceneText(SCRIPT.scenes[1]!, SPEC.scenes[1]!, context)).toBe(SCRIPT.scenes[1]);
  });

  it("carries words a person typed into the scene's on-screen text", () => {
    const typed = {
      ...SPEC.scenes[1]!,
      cards: [
        {
          ...SPEC.scenes[1]!.cards[0]!,
          lines: [{ text: "Still warm", size: "large" as const, emphasis: [] }],
        },
        SPEC.scenes[1]!.cards[1]!,
      ],
    };
    const synced = syncSceneText(SCRIPT.scenes[1]!, typed, context);
    expect(synced.overlayText).toBe("Still warm you wake");
    expect(synced.voiceover).toBe("");
  });
});

describe("newCardFor", () => {
  it("adds a card with the scene's first words, timed to type and be read", () => {
    const card = newCardFor(SCRIPT.scenes[0]!, entry(0, []), 0);
    // 0.8 s plus a frame per letter (19 letters) plus the reading room, from the scene's start.
    expect(card).toMatchObject({
      startSec: 0,
      endSec: 2.03,
      lines: [{ text: "Fresh every morning" }],
    });
  });

  it("returns null when the scene has no room for another card", () => {
    expect(newCardFor(SCRIPT.scenes[0]!, SPEC.scenes[0]!, 0)).toBeNull();
    expect(newCardFor(SCRIPT.scenes[1]!, SPEC.scenes[1]!, 1)).toBeNull();
  });
});

describe("specTimeline", () => {
  it("lays scenes, cards and the end card out in seconds from the reel's start", () => {
    const timeline = specTimeline(SCRIPT, SPEC);
    expect(timeline.scenes.map((s) => [s.startSec, s.endSec])).toEqual([
      [0, 3],
      [3, 6],
    ]);
    expect(timeline.scenes[1]!.cards.map((c) => [c.startSec, c.endSec, c.text])).toEqual([
      [3.3, 4.55, "Baked before"],
      [4.7, 5.85, "you wake"],
    ]);
    expect(timeline.endCard).toEqual({ startSec: 6, endSec: 9 });
    expect(timeline.totalSec).toBe(9);
  });
});

describe("frame templates", () => {
  const frame = (position: number, overlay: AdapterFrame["overlay"]): AdapterFrame => ({
    position,
    sourceAssetId: `m${position}`,
    crop: { focusX: 0.5, focusY: 0.5, zoom: 1 },
    overlay,
  });
  const headline = FRAME_TEMPLATES[0]!;
  const clean = FRAME_TEMPLATES[3]!;

  it("names the template every frame follows, or none for a custom layout", () => {
    const frames = [
      frame(0, { text: "One", ...headline.overlay! }),
      frame(1, { text: "Two", ...headline.overlay! }),
    ];
    expect(templateOf(frames)?.id).toBe("headline-bottom");
    expect(templateOf([frames[0]!, frame(1, null)])).toBeNull();
    expect(templateOf([frame(0, null)])?.id).toBe("clean");
  });

  it("applies a template, keeping each frame's words and giving a clean frame the slide's", () => {
    const frames = [frame(0, { text: "One", ...headline.overlay! }), frame(1, null)];
    const applied = applyFrameTemplate(
      frames,
      FRAME_TEMPLATES[1]!,
      (position) => `Slide ${position + 1}`,
    );
    expect(applied.map((f) => f.overlay)).toEqual([
      { text: "One", position: "center", align: "center", style: "headline", scrim: "strong" },
      { text: "Slide 2", position: "center", align: "center", style: "headline", scrim: "strong" },
    ]);
    expect(applyFrameTemplate(frames, clean, () => "x").every((f) => f.overlay === null)).toBe(
      true,
    );
  });

  it("moves a frame and a slide, renumbering positions and indexes", () => {
    const frames = [frame(0, null), frame(1, null), frame(2, null)];
    expect(moveFrame(frames, 2, 0).map((f) => [f.position, f.sourceAssetId])).toEqual([
      [0, "m2"],
      [1, "m0"],
      [2, "m1"],
    ]);
    const copy: CopywriterOutput = {
      ...COPY,
      script: null,
      slides: [
        { index: 0, headline: "A", body: "" },
        { index: 1, headline: "B", body: "" },
        { index: 2, headline: "C", body: "" },
      ],
    };
    const moved = moveSlide(copy, 0, 2);
    expect(moved.order).toEqual([1, 2, 0]);
    expect(moved.copy.slides!.map((s) => [s.index, s.headline])).toEqual([
      [0, "B"],
      [1, "C"],
      [2, "A"],
    ]);
  });
});
