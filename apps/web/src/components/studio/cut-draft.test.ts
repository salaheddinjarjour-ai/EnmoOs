import type {
  CompositionSpec,
  CopywriterOutput,
  DesignScene,
  PostDto,
  PostVariantDto,
  Scene,
  Script,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  cutReducer,
  cutRequestOf,
  draftIssues,
  draftOf,
  draftPostOf,
  isDirty,
  issueAt,
  issuesByPath,
  musicUrlFor,
  whyNoDraft,
} from "./cut-draft";

/* The Studio editor's draft: what each change does, what saves, what the preview plays. */

function scene(index: number, startSec: number, durationSec: number, overlayText: string): Scene {
  return { index, startSec, durationSec, voiceover: "", overlayText, visualNote: "" };
}

const SCRIPT: Script = {
  totalDurationSec: 6,
  hookTimestampSec: 1,
  hookText: "Fresh every morning",
  scenes: [scene(0, 0, 3, "Fresh every morning"), scene(1, 3, 3, "Baked before you wake")],
};

const CARD = {
  anim: "type",
  placement: "lower",
  stroke: "none",
  strokeTone: "text",
  punch: "none",
  plate: false,
} as const;

function entry(sceneIndex: number, cards: DesignScene["cards"]): DesignScene {
  return {
    sceneIndex,
    treatment: "push",
    cutIn: sceneIndex === 0 ? "cut" : "fade",
    cards,
    cutaway: { kind: "none", title: "", items: [] },
  };
}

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
        endSec: 2.5,
        lines: [{ text: "Baked before you wake", size: "large", emphasis: [] }],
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
  platformCaptions: [{ platform: "INSTAGRAM", caption: "Fresh every morning." }],
  script: SCRIPT,
  slides: null,
  onScreenText: null,
};

function variant(overrides: Partial<PostVariantDto> = {}): PostVariantDto {
  return {
    id: "v1",
    platform: "INSTAGRAM",
    format: "VERTICAL_9_16",
    caption: "Fresh every morning.",
    hashtags: [],
    videoFailed: false,
    frames: [
      {
        assetId: "f0",
        position: 0,
        status: "READY",
        sourceAssetId: "m0",
        url: "https://files.test/f0.jpg",
        width: 1080,
        height: 1920,
        mimeType: "image/jpeg",
        overlay: null,
        crop: { focusX: 0.5, focusY: 0.5, zoom: 1 },
      },
      {
        assetId: "f1",
        position: 1,
        status: "READY",
        sourceAssetId: "m1",
        url: "https://files.test/f1.jpg",
        width: 1080,
        height: 1920,
        mimeType: "image/jpeg",
        overlay: null,
        crop: { focusX: 0.5, focusY: 0.5, zoom: 1 },
      },
    ],
    video: null,
    design: { spec: SPEC, musicUrl: "https://files.test/pulse.m4a", review: null, iterations: 1 },
    history: [],
    publishStatus: null,
    ...overrides,
  };
}

function post(overrides: Partial<PostDto> = {}): PostDto {
  return {
    id: "p1",
    campaignId: "c1",
    clientId: "k1",
    ref: "p1",
    type: "REEL",
    platforms: ["INSTAGRAM"],
    status: "PENDING_APPROVAL",
    column: "REVIEW",
    pill: "PENDING_APPROVAL",
    approved: false,
    failed: false,
    targetDate: null,
    pillar: null,
    angle: null,
    hook: null,
    copy: COPY,
    currentAssets: [],
    humanEditCount: 0,
    editable: true,
    revision: 0,
    needsAttention: false,
    attentionReason: null,
    qaNotes: null,
    approvedAt: null,
    liveAt: null,
    publishing: [],
    variants: [variant()],
    currentApproval: null,
    createdAt: "2027-02-01T10:00:00.000Z",
    updatedAt: "2027-02-01T10:00:00.000Z",
    ...overrides,
  } as PostDto;
}

describe("draftOf", () => {
  it("starts a reel's draft from its copy and its design", () => {
    const draft = draftOf(post())!;
    expect(draft).toMatchObject({ copy: COPY, spec: SPEC, frames: null, order: null, note: "" });
    expect(isDirty(draft, draft)).toBe(false);
  });

  it("starts a photo post's draft from each platform's frames", () => {
    const carousel = post({
      type: "CAROUSEL",
      copy: {
        ...COPY,
        script: null,
        slides: [
          { index: 0, headline: "One", body: "" },
          { index: 1, headline: "Two", body: "" },
        ],
      },
      variants: [variant({ design: null, format: "PORTRAIT_4_5" })],
    });
    const draft = draftOf(carousel)!;
    expect(draft.spec).toBeNull();
    expect(draft.frames!.INSTAGRAM!.map((frame) => frame.sourceAssetId)).toEqual(["m0", "m1"]);
  });

  it("says why there is no draft yet", () => {
    expect(whyNoDraft(post({ copy: null }))).toMatch(/Copywriter/);
    expect(whyNoDraft(post({ variants: [variant({ design: null })] }))).toMatch(/Visual Director/);
    expect(
      whyNoDraft(post({ type: "STATIC", variants: [variant({ frames: [], design: null })] })),
    ).toMatch(/Adapter/);
    expect(draftOf(post({ copy: null }))).toBeNull();
  });
});

describe("cutReducer", () => {
  const saved = draftOf(post())!;

  it("retimes a scene, moves the next one along and keeps the cards inside", () => {
    const draft = cutReducer(saved, { type: "sceneLength", position: 0, durationSec: 2 });
    expect(draft.copy.script!.scenes.map((s) => [s.startSec, s.durationSec])).toEqual([
      [0, 2],
      [2, 3],
    ]);
    expect(draft.spec!.scenes[0]!.cards[0]).toMatchObject({ startSec: 0.2, endSec: 1.9 });
    expect(isDirty(draft, saved)).toBe(true);
    expect(draftIssues(draft, undefined)).toEqual([]);
  });

  it("changes a caption line and carries the words into the scene's on-screen text", () => {
    const draft = cutReducer(saved, {
      type: "cardLine",
      position: 1,
      cardIndex: 0,
      lineIndex: 0,
      patch: { text: "Still warm at seven" },
    });
    expect(draft.spec!.scenes[1]!.cards[0]!.lines[0]!.text).toBe("Still warm at seven");
    expect(draft.copy.script!.scenes[1]!.overlayText).toBe("Still warm at seven");
    expect(draftIssues(draft, undefined)).toEqual([]);
  });

  it("reports the validator's message by path for a card that runs past its scene", () => {
    const draft = cutReducer(saved, {
      type: "card",
      position: 1,
      cardIndex: 0,
      patch: { endSec: 3 },
    });
    const issues = issuesByPath(draftIssues(draft, undefined));
    expect(issueAt(issues, "scenes[1].cards[0].endSec")).toMatch(/clear of the next cut/);
    expect(issueAt(issues, "scenes[1]")).toMatch(/clear of the next cut/);
    expect(issueAt(issues, "scenes[0]")).toBeNull();
  });

  it("moves a scene and composes the order against the saved post", () => {
    const once = cutReducer(saved, { type: "moveScene", from: 1, to: 0 });
    expect(once.order).toEqual([1, 0]);
    expect(once.spec!.scenes[0]!.cutIn).toBe("cut");
    const back = cutReducer(once, { type: "moveScene", from: 0, to: 1 });
    expect(back.order).toEqual([0, 1]);
  });

  it("adds and removes cards and lines, picks the music and the end card", () => {
    // Scene 1's card already takes the time its letters need: no room for a second one.
    expect(cutReducer(saved, { type: "addCard", position: 0 })).toBe(saved);
    let draft = cutReducer(saved, { type: "removeCard", position: 0, cardIndex: 0 });
    expect(draft.spec!.scenes[0]!.cards).toHaveLength(0);
    draft = cutReducer(draft, { type: "addCard", position: 0 });
    expect(draft.spec!.scenes[0]!.cards[0]).toMatchObject({
      startSec: 0,
      lines: [{ text: "Fresh every morning" }],
    });
    draft = cutReducer(draft, { type: "addLine", position: 0, cardIndex: 0 });
    expect(draft.spec!.scenes[0]!.cards[0]!.lines).toHaveLength(2);
    draft = cutReducer(draft, { type: "music", bed: "warm" });
    draft = cutReducer(draft, { type: "endCard", patch: { theme: "light" } });
    expect(draft.spec!.music.bed).toBe("warm");
    expect(draft.spec!.endCard.theme).toBe("light");
    expect(cutReducer(draft, { type: "reset", draft: saved })).toBe(saved);
  });

  it("flags banned words as the API would", () => {
    const draft = cutReducer(saved, { type: "notes", notes: "a bikini shoot" });
    expect(draftIssues(draft, undefined).map((issue) => issue.path)).toEqual(["notes"]);
    const branded = draftIssues(cutReducer(saved, { type: "endCard", patch: { line: "cheap" } }), {
      bannedWords: ["cheap"],
      visualStyle: { avoid: [] } as never,
    });
    expect(branded.map((issue) => issue.path)).toEqual(["endCard.line"]);
  });
});

describe("saving and previewing", () => {
  const saved = draftOf(post())!;

  it("builds the cut request from the draft", () => {
    const draft = cutReducer(saved, { type: "note", note: "  Tighter hook " });
    expect(cutRequestOf(draft)).toEqual({
      copy: COPY,
      design: SPEC,
      frames: null,
      order: null,
      note: "Tighter hook",
    });
  });

  it("plays the draft's spec in the preview, with the saved bed or the API's copy of another", () => {
    const draft = cutReducer(saved, { type: "music", bed: "drive" });
    const shown = draftPostOf(post(), draft);
    expect(shown.variants[0]!.design!.spec.music.bed).toBe("drive");
    expect(shown.variants[0]!.design!.musicUrl).toMatch(/\/v1\/music-beds\/drive$/);
    expect(musicUrlFor(post().variants[0]!.design!, "pulse")).toBe("https://files.test/pulse.m4a");
  });
});
