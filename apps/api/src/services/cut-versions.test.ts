import type {
  AdapterFrame,
  CompositionSpec,
  CopywriterOutput,
  StoredCutVersion,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  cutTextOf,
  cutVersionDtos,
  describeCutChange,
  framesPlanOf,
  sameCut,
} from "./cut-versions";

/* The cut versions a variant keeps: comparable states, the DTO's `current`, the save's label. */

const FRAME: AdapterFrame = {
  position: 0,
  sourceAssetId: "m0",
  crop: { focusX: 0.5, focusY: 0.5, zoom: 1 },
  overlay: { text: "One", position: "bottom", align: "left", style: "headline", scrim: "soft" },
};

const SPEC: CompositionSpec = {
  scenes: [
    {
      sceneIndex: 0,
      treatment: "push",
      cutIn: "cut",
      cards: [
        {
          startSec: 0.2,
          endSec: 2,
          lines: [{ text: "One", size: "large", emphasis: [] }],
          anim: "type",
          placement: "lower",
          stroke: "none",
          strokeTone: "text",
          punch: "none",
          plate: false,
        },
      ],
      cutaway: { kind: "none", title: "", items: [] },
    },
  ],
  music: { bed: "pulse" },
  endCard: { headline: "Go", line: "", contact: "", theme: "dark" },
  notes: "",
};

const COPY: CopywriterOutput = {
  caption: "Hi",
  hashtags: [],
  cta: "Go",
  altText: "",
  platformCaptions: [],
  script: {
    totalDurationSec: 3,
    hookTimestampSec: 0.5,
    hookText: "One",
    scenes: [
      { index: 0, startSec: 0, durationSec: 3, voiceover: "", overlayText: "One", visualNote: "" },
    ],
  },
  slides: null,
  onScreenText: null,
};

function version(overrides: Partial<StoredCutVersion> = {}): StoredCutVersion {
  return {
    id: "ver-1",
    version: 1,
    at: "2027-02-01T10:00:00.000Z",
    by: null,
    label: "The team's cut",
    source: "agent",
    text: cutTextOf(COPY),
    spec: SPEC,
    frames: [FRAME],
    ...overrides,
  };
}

describe("framesPlanOf and sameCut", () => {
  it("reads each frame's plan from its row and compares cuts by design and frames", () => {
    const rows = [
      { position: 1, params: { sourceAssetId: "m1", crop: FRAME.crop, overlay: null } },
      { position: 0, params: { sourceAssetId: "m0", crop: FRAME.crop, overlay: FRAME.overlay } },
      { position: 2, params: { nonsense: true } },
    ];
    const frames = framesPlanOf(rows);
    expect(frames.map((frame) => frame.sourceAssetId)).toEqual(["m1", "m0"]);
    expect(
      sameCut({ spec: SPEC, frames: [FRAME] }, { spec: { ...SPEC }, frames: [{ ...FRAME }] }),
    ).toBe(true);
    expect(sameCut({ spec: SPEC, frames: [FRAME] }, { spec: null, frames: [FRAME] })).toBe(false);
  });
});

describe("cutVersionDtos", () => {
  it("lists versions newest first and marks the newest current while the variant shows it", () => {
    const overlay = {
      history: [version(), version({ id: "ver-2", version: 2, source: "human", label: "Timing" })],
    };
    const shown = { spec: SPEC, frames: [FRAME] };
    const listed = cutVersionDtos(overlay, shown);
    expect(listed.map((entry) => [entry.version, entry.current])).toEqual([
      [2, true],
      [1, false],
    ]);
    const moved = cutVersionDtos(overlay, { spec: SPEC, frames: [] });
    expect(moved.map((entry) => entry.current)).toEqual([false, false]);
    expect(cutVersionDtos(null, shown)).toEqual([]);
  });
});

describe("describeCutChange", () => {
  const before = { copy: COPY, spec: SPEC, frames: [FRAME] };

  it("names what moved: timing, captions, design, layout, words", () => {
    const retimed = {
      ...COPY,
      script: { ...COPY.script!, scenes: [{ ...COPY.script!.scenes[0]!, durationSec: 4 }] },
    };
    expect(describeCutChange(before, { ...before, copy: retimed })).toBe("Timing");
    const spoken = {
      ...SPEC,
      scenes: [
        {
          ...SPEC.scenes[0]!,
          cards: [
            {
              ...SPEC.scenes[0]!.cards[0]!,
              lines: [{ text: "Two", size: "large" as const, emphasis: [] }],
            },
          ],
        },
      ],
    };
    expect(describeCutChange(before, { ...before, spec: spoken })).toBe("Captions");
    expect(
      describeCutChange(before, { ...before, spec: { ...SPEC, music: { bed: "warm" } } }),
    ).toBe("Design");
    expect(describeCutChange(before, { ...before, frames: [{ ...FRAME, overlay: null }] })).toBe(
      "Layout",
    );
    expect(describeCutChange(before, { ...before, copy: { ...COPY, cta: "Call" } })).toBe("Words");
    expect(describeCutChange(before, before)).toBe("Saved from the Studio");
  });
});
