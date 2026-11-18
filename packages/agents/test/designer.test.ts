import { describe, expect, it } from "vitest";
import {
  DESIGN_LIMITS,
  MAX_DESIGN_ITERATIONS,
  MUSIC_BED_IDS,
  hasArabic,
  startsRightToLeft,
  type CompositionSpec,
  type DesignCopy,
  type DesignInput,
  type DesignReviewInput,
  type DesignReviewOutput,
  type DesignTake,
  type PostType,
  type Script,
} from "@enmo/shared";
import {
  AgentEscalation,
  MockLlm,
  VISUAL_DIRECTOR_DESIGN_PROMPT_VERSION,
  VISUAL_DIRECTOR_DESIGN_REVIEW_PROMPT_VERSION,
  designCopySources,
  designTimingIssues,
  isFromCopy,
  normalizeForCopy,
  renderSkills,
  runAgent,
  typingUnits,
  validateDesign,
  validateDesignReview,
  visualDirectorDesign,
  visualDirectorDesignReview,
  type LlmImageBlock,
} from "../src";
import { mockCopy } from "../src/llm/mock/copywriter";
import {
  designReviewSubject,
  designSubject,
  mockDesign,
  mockDesignReview,
  mockDesignWithBannedWord,
  mockWeakDesignReview,
} from "../src/llm/mock/designer";
import { skillsFor } from "@enmo/shared";
import { brand, copyInput, post, recordingHooks } from "./fixtures";

const MAX_ATTEMPTS = 1 + MAX_DESIGN_ITERATIONS;

const paths = (issues: { path: string }[]) => issues.map((issue) => issue.path);

function takesFor(script: Script): DesignTake[] {
  return script.scenes.map((scene, index) => ({
    assetId: `asset_${index + 1}`,
    shotId: `s${index + 1}`,
    sceneIndex: scene.index,
    kind: "IMAGE" as const,
    durationSec: null,
    prompt: `Scene ${scene.index}: ${scene.visualNote}`,
    reviewScore: 8,
  }));
}

function inputFor(copy: DesignCopy, overrides: Partial<DesignInput> = {}): DesignInput {
  const words = copy.script.scenes.map((scene) => scene.voiceover).join(" ");
  return {
    brand: brand(),
    post: { ref: "p3", type: "REEL", platforms: ["INSTAGRAM"] },
    copy,
    takes: takesFor(copy.script),
    language: { arabic: hasArabic(words), rtl: startsRightToLeft(words) },
    feedback: null,
    previousSpec: null,
    reviewNotes: null,
    attempt: 1,
    maxAttempts: MAX_ATTEMPTS,
    ...overrides,
  };
}

/** The Designer's input for the copy MockLlm's Copywriter writes for a `type` post. */
function englishInput(type: PostType, ref = "p3", overrides: Partial<DesignInput> = {}) {
  const copy = mockCopy(copyInput(type, { post: post(type, { ref }) }));
  const context = post(type, { ref });
  return inputFor(
    { script: copy.script!, cta: copy.cta, caption: copy.caption },
    {
      post: { ref: context.ref, type, platforms: context.platforms },
      ...overrides,
    },
  );
}

/** An Arabic script: a kashida-able word, a negation and two numbers for a stats cutaway. */
const ARABIC_SCRIPT: Script = {
  totalDurationSec: 12,
  hookTimestampSec: 1,
  hookText: "القهوة المثلجة وصلت.",
  scenes: [
    {
      index: 0,
      startSec: 0,
      durationSec: 4,
      voiceover: "القهوة المثلجة وصلت.",
      overlayText: "القهوة المثلجة وصلت",
      visualNote: "كوب مثلج",
    },
    {
      index: 1,
      startSec: 4,
      durationSec: 4,
      voiceover: "لا سكر مضاف، ولا منكهات صناعية.",
      overlayText: "",
      visualNote: "تفاصيل",
    },
    {
      index: 2,
      startSec: 8,
      durationSec: 4,
      voiceover: "٩٠ طلب في يوم واحد و ٧ فروع.",
      overlayText: "٩٠ طلب في يوم واحد و ٧ فروع",
      visualNote: "فروع",
    },
  ],
};

const ARABIC_COPY: DesignCopy = {
  script: ARABIC_SCRIPT,
  cta: "اطلب الآن من التطبيق @qahwa",
  caption: "القهوة المثلجة وصلت. اطلب الآن من التطبيق @qahwa",
};

function pngHeader(width: number, height: number): string {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8);
  head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return head.toString("base64");
}

const SHEET: LlmImageBlock = { type: "image", mediaType: "image/png", data: pngHeader(1080, 1440) };

function reviewInput(
  spec: CompositionSpec,
  copy: DesignCopy,
  overrides: Partial<DesignReviewInput> = {},
): DesignReviewInput {
  return {
    spec,
    sheet: {
      tiles: [
        { index: 0, frame: 20, sec: 0.67, sceneIndex: 0, label: "scene 1, card 1: words" },
        { index: 1, frame: 200, sec: 6.67, sceneIndex: -1, label: "end card" },
      ],
      columns: 2,
      rows: 1,
      width: 1080,
      height: 960,
      placeholder: true,
    },
    copy,
    attempt: 1,
    maxAttempts: MAX_ATTEMPTS,
    brand: brand(),
    ...overrides,
  };
}

/* ─── the mock through the runner ────────────────────────────────────────────────────────────── */

describe("VISUAL_DIRECTOR.design: MockLlm through the runner", () => {
  it.each(["REEL", "TIKTOK"] as const)("composes a valid %s design", async (type) => {
    const input = englishInput(type);
    const hooks = recordingHooks();
    const { output } = await runAgent(visualDirectorDesign, input, {
      llm: new MockLlm(),
      ...hooks,
    });
    expect(validateDesign(output, input)).toEqual([]);
    expect(hooks.runs[0]!.promptVersion).toBe(VISUAL_DIRECTOR_DESIGN_PROMPT_VERSION);
    expect(output.scenes.map((scene) => scene.sceneIndex)).toEqual(
      input.copy.script.scenes.map((scene) => scene.index),
    );
    expect(output.scenes[0]!.cutIn).toBe("cut");
    // Every scene of the mock copy has words, so every scene gets its idea on screen.
    for (const scene of output.scenes) expect(scene.cards.length).toBeGreaterThan(0);
    expect(MUSIC_BED_IDS).toContain(output.music.bed);
    expect(output.endCard.headline).toBe(input.copy.cta);
    expect(output.endCard.contact).toBe("");
    // The key word of each idea takes the accent.
    const marks = output.scenes.flatMap((scene) =>
      scene.cards.flatMap((card) => card.lines.flatMap((line) => line.emphasis)),
    );
    expect(marks.some((mark) => mark.kind === "key" && mark.tone === "accent")).toBe(true);
    // Latin copy: nothing stretches.
    expect(marks.every((mark) => mark.kind !== "stretch" && mark.kind !== "icon")).toBe(true);
  });

  it("stretches an Arabic word with a kashida, pops the negation and counts the copy's numbers", async () => {
    const input = inputFor(ARABIC_COPY);
    expect(input.language).toEqual({ arabic: true, rtl: true });
    const { output } = await runAgent(visualDirectorDesign, input, {
      llm: new MockLlm(),
      ...recordingHooks(),
    });
    expect(validateDesign(output, input)).toEqual([]);
    const marks = output.scenes.flatMap((scene) =>
      scene.cards.flatMap((card) => card.lines.flatMap((line) => line.emphasis)),
    );
    const stretch = marks.find((mark) => mark.kind === "stretch");
    expect(stretch).toBeDefined();
    expect(stretch!.kashidaSplit).toBeGreaterThan(0);
    expect(marks.some((mark) => mark.kind === "pop" && mark.tone === "alert")).toBe(true);
    const stats = output.scenes[2]!.cutaway;
    expect(stats.kind).toBe("stats");
    expect(stats.items.map((item) => item.value)).toEqual(["٩٠", "٧"]);
    expect(stats.items.map((item) => item.label)).toEqual(["طلب", "فروع"]);
    expect(output.endCard.contact).toBe("@qahwa");
    // The card's words are the copy's: every line is a run of its scene's words.
    for (const [position, scene] of output.scenes.entries()) {
      const sources = designCopySources(ARABIC_COPY, ARABIC_SCRIPT.scenes[position]!);
      for (const card of scene.cards) {
        for (const line of card.lines) expect(isFromCopy(line.text, sources)).toBe(true);
      }
    }
  });

  it("is deterministic per post and differs between posts", () => {
    const a = mockDesign(englishInput("REEL", "p3"), { images: [] });
    const b = mockDesign(englishInput("REEL", "p3"), { images: [] });
    const other = mockDesign(englishInput("REEL", "p4"), { images: [] });
    expect(a).toEqual(b);
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(a));
    expect(designSubject(englishInput("REEL", "p3"))).toEqual(
      designSubject(englishInput("REEL", "p3", { attempt: 2, reviewNotes: "later" })),
    );
  });

  it("applies feedback: quotes it byte-for-byte in the user turn and changes the design", async () => {
    const base = englishInput("REEL");
    const previous = mockDesign(base, { images: [] });
    const verbatim = "  Type the HOOK, don't rise it.\n\n\tNo whip pans — ever.  \n";
    const input: DesignInput = {
      ...base,
      feedback: { verbatim, source: "HUMAN", decisionId: "dec_1" },
      previousSpec: previous,
    };
    const message = visualDirectorDesign.userMessage(input) as string;
    expect(message).toContain(`<feedback>\n${verbatim}\n</feedback>`);
    expect(message).toContain("<previous_spec>");
    expect(message).toMatch(/Revise the motion design for post p3 \(feedback source: HUMAN\)/);
    const { output } = await runAgent(visualDirectorDesign, input, {
      llm: new MockLlm(),
      ...recordingHooks(),
    });
    expect(validateDesign(output, input)).toEqual([]);
    expect(JSON.stringify(output)).not.toBe(JSON.stringify(previous));
    expect(output.notes).toContain("Revision:");
  });

  it("applies review notes on a later iteration: another bed, other treatments", () => {
    const base = englishInput("REEL");
    const first = mockDesign(base, { images: [] });
    const second = mockDesign(
      {
        ...base,
        previousSpec: first,
        reviewNotes: "Scene 2, card 1 lands on the cut.",
        attempt: 2,
      },
      { images: [] },
    );
    expect(second.music.bed).not.toBe(first.music.bed);
    expect(second.scenes.map((scene) => scene.treatment)).not.toEqual(
      first.scenes.map((scene) => scene.treatment),
    );
    expect(second.notes).toContain("Reworked on the review");
    const message = visualDirectorDesign.userMessage({
      ...base,
      previousSpec: first,
      reviewNotes: "Scene 2, card 1 lands on the cut.",
      attempt: 2,
    }) as string;
    expect(message).toContain("iteration 2 of 3");
    expect(message).toContain("<review_notes>\nScene 2, card 1 lands on the cut.\n</review_notes>");
  });

  it("puts a banned word in the notes for the banned fault, which the validator catches", () => {
    const input = englishInput("REEL");
    const faulty = mockDesignWithBannedWord(input)!;
    expect(faulty.notes).toMatch(/cheap$/);
    expect(paths(validateDesign(faulty, input))).toEqual(["notes"]);
    expect(mockDesignWithBannedWord({ ...input, brand: brand({ bannedWords: [] }) })).toBeNull();
  });

  it("keeps a client's banned word out of the design even when the copy carries it", () => {
    const input = englishInput("REEL", "p3", { brand: brand({ bannedWords: ["considered"] }) });
    const output = mockDesign(input, { images: [] });
    const text = JSON.stringify(output).toLowerCase();
    expect(text).not.toContain("considered");
  });
});

/* ─── the review ─────────────────────────────────────────────────────────────────────────────── */

describe("VISUAL_DIRECTOR.designReview: MockLlm through the runner", () => {
  it("accepts a design whose contact sheet it was shown", async () => {
    const copy = englishInput("REEL").copy;
    const spec = mockDesign(englishInput("REEL"), { images: [] });
    const input = reviewInput(spec, copy);
    const hooks = recordingHooks();
    const { output } = await runAgent(visualDirectorDesignReview, input, {
      llm: new MockLlm(),
      ...hooks,
      images: [SHEET],
    });
    expect(output).toEqual({
      verdict: "accept",
      score: expect.any(Number) as number,
      issues: [],
      notes: null,
    });
    expect(output.score).toBeGreaterThanOrEqual(7.6);
    expect(validateDesignReview(output, input)).toEqual([]);
    expect(hooks.runs[0]!.promptVersion).toBe(VISUAL_DIRECTOR_DESIGN_REVIEW_PROMPT_VERSION);
    const message = visualDirectorDesignReview.userMessage(input) as string;
    expect(message).toContain("1. 0.67s (frame 20): scene 1, card 1: words");
    expect(message).toContain("It is a placeholder");
  });

  it("refuses to review without the contact sheet", () => {
    const copy = englishInput("REEL").copy;
    const spec = mockDesign(englishInput("REEL"), { images: [] });
    expect(() => mockDesignReview(reviewInput(spec, copy), { images: [] })).toThrow(/no image/);
  });

  it("asks for a revision with notes under the weak fault, and escalates after the iterations", async () => {
    const copy = englishInput("REEL").copy;
    const spec = mockDesign(englishInput("REEL"), { images: [] });
    const input = reviewInput(spec, copy);
    const weak = mockWeakDesignReview(input, { images: [SHEET] });
    expect(weak.verdict).toBe("revise");
    expect(weak.issues).toHaveLength(2);
    expect(weak.notes).toMatch(/Start the first card of scene \d/);
    expect(validateDesignReview(weak, input)).toEqual([]);
    expect(designReviewSubject(input)).toEqual(designReviewSubject({ ...input, attempt: 3 }));

    const llm = new MockLlm({ faults: "VISUAL_DIRECTOR.designReview:weak*2" });
    const first = await runAgent(visualDirectorDesignReview, input, {
      llm,
      ...recordingHooks(),
      images: [SHEET],
    });
    expect(first.output.verdict).toBe("revise");
    const second = await runAgent(
      visualDirectorDesignReview,
      { ...input, attempt: 2 },
      { llm, ...recordingHooks(), images: [SHEET] },
    );
    expect(second.output.verdict).toBe("revise");
    const third = await runAgent(
      visualDirectorDesignReview,
      { ...input, attempt: 3 },
      { llm, ...recordingHooks(), images: [SHEET] },
    );
    expect(third.output.verdict).toBe("accept");
  });

  it("escalates a design the mock keeps breaking", async () => {
    const input = englishInput("REEL");
    const llm = new MockLlm({ faults: "VISUAL_DIRECTOR.design:invalid*3" });
    await expect(
      runAgent(visualDirectorDesign, input, { llm, ...recordingHooks() }),
    ).rejects.toBeInstanceOf(AgentEscalation);
  });
});

/* ─── validators ─────────────────────────────────────────────────────────────────────────────── */

describe("validateDesign", () => {
  const input = englishInput("REEL");
  const valid = mockDesign(input, { images: [] });

  function withScene(
    change: (scene: CompositionSpec["scenes"][number]) => CompositionSpec["scenes"][number],
    position = 1,
  ): CompositionSpec {
    return {
      ...valid,
      scenes: valid.scenes.map((scene, index) => (index === position ? change(scene) : scene)),
    };
  }

  function withCard(
    change: (
      card: CompositionSpec["scenes"][number]["cards"][number],
    ) => CompositionSpec["scenes"][number]["cards"][number],
    position = 1,
  ): CompositionSpec {
    return withScene(
      (scene) => ({
        ...scene,
        cards: scene.cards.map((card, index) => (index === 0 ? change(card) : card)),
      }),
      position,
    );
  }

  it("passes the mock's design", () => {
    expect(validateDesign(valid, input)).toEqual([]);
  });

  it("wants exactly one entry per script scene, in script order", () => {
    expect(paths(validateDesign({ ...valid, scenes: valid.scenes.slice(1) }, input))).toContain(
      "scenes",
    );
    const swapped = {
      ...valid,
      scenes: [valid.scenes[1]!, valid.scenes[0]!, ...valid.scenes.slice(2)],
    };
    expect(paths(validateDesign(swapped, input))).toEqual(
      expect.arrayContaining(["scenes[0].sceneIndex", "scenes[1].sceneIndex"]),
    );
  });

  it("cuts into the first scene", () => {
    const spec = withScene((scene) => ({ ...scene, cutIn: "fade" }), 0);
    expect(paths(validateDesign(spec, input))).toEqual(["scenes[0].cutIn"]);
  });

  it("keeps a card inside its scene and clear of its cut", () => {
    const duration = input.copy.script.scenes[1]!.durationSec;
    expect(
      paths(
        validateDesign(
          withCard((card) => ({ ...card, startSec: 0.05 })),
          input,
        ),
      ),
    ).toContain("scenes[1].cards[0].startSec");
    expect(
      paths(
        validateDesign(
          withCard((card) => ({ ...card, startSec: duration - 1.5, endSec: duration })),
          input,
        ),
      ),
    ).toContain("scenes[1].cards[0].endSec");
    // The first scene has no cut before it: a card may start at 0.
    const early = withCard((card) => ({ ...card, startSec: 0 }), 0);
    expect(paths(validateDesign(early, input)).filter((p) => p.endsWith("startSec"))).toEqual([]);
  });

  it("refuses cards that end before they start, overlap or run too short to type", () => {
    const scene = withScene((entry) => {
      const [first] = entry.cards;
      const second = { ...first!, startSec: first!.startSec + 0.3, endSec: first!.endSec + 0.3 };
      return { ...entry, cards: [first!, second] };
    });
    expect(paths(validateDesign(scene, input))).toContain("scenes[1].cards[1].startSec");
    const backwards = withCard((card) => ({ ...card, endSec: card.startSec }));
    expect(paths(validateDesign(backwards, input))).toContain("scenes[1].cards[0].endSec");
    const short = withCard((card) => ({ ...card, endSec: card.startSec + 0.5 }));
    const issues = validateDesign(short, input);
    expect(paths(issues)).toContain("scenes[1].cards[0].endSec");
    expect(issues.find((i) => i.path === "scenes[1].cards[0].endSec")!.message).toMatch(
      /needs at least/,
    );
  });

  it("wants the words to be the copy's, a few per card", () => {
    const invented = withCard((card) => ({
      ...card,
      lines: [{ text: "Buy now, pay later", size: "large", emphasis: [] }],
    }));
    expect(paths(validateDesign(invented, input))).toEqual(["scenes[1].cards[0].lines[0].text"]);
    const crowded = withCard((card) => ({
      ...card,
      endSec: input.copy.script.scenes[1]!.durationSec - 0.2,
      lines: [
        { text: input.copy.script.scenes[1]!.voiceover, size: "large", emphasis: [] },
        { text: input.copy.script.scenes[1]!.voiceover, size: "large", emphasis: [] },
      ],
    }));
    const issues = validateDesign(crowded, input);
    expect(issues.some((i) => /at most 8/.test(i.message) || /at most 6/.test(i.message))).toBe(
      true,
    );
    const empty = withScene((scene) => ({ ...scene, cards: [] }));
    expect(paths(validateDesign(empty, input))).toContain("scenes[1].cards");
  });

  it("checks emphasis: the word exists, kashida only on Arabic, icons only for icon", () => {
    const emphasis = (
      mark: Partial<
        CompositionSpec["scenes"][number]["cards"][number]["lines"][number]["emphasis"][number]
      >,
    ) =>
      withCard((card) => ({
        ...card,
        lines: card.lines.map((line, index) =>
          index === card.lines.length - 1
            ? {
                ...line,
                emphasis: [
                  {
                    wordIndex: 0,
                    kind: "key",
                    tone: "accent",
                    icon: "none",
                    kashidaSplit: 0,
                    ...mark,
                  },
                ],
              }
            : line,
        ),
      }));
    const lastLine = (spec: CompositionSpec) =>
      `scenes[1].cards[0].lines[${spec.scenes[1]!.cards[0]!.lines.length - 1}].emphasis[0]`;
    const missing = emphasis({ wordIndex: 40 });
    expect(paths(validateDesign(missing, input))).toEqual([`${lastLine(missing)}.wordIndex`]);
    const latinStretch = emphasis({ kind: "stretch" });
    expect(paths(validateDesign(latinStretch, input))).toEqual([`${lastLine(latinStretch)}.kind`]);
    const noIcon = emphasis({ kind: "icon" });
    expect(paths(validateDesign(noIcon, input))).toEqual(
      expect.arrayContaining([`${lastLine(noIcon)}.icon`]),
    );
    const strayIcon = emphasis({ kind: "key", icon: "clock" });
    expect(paths(validateDesign(strayIcon, input))).toEqual([`${lastLine(strayIcon)}.icon`]);
  });

  it("checks kashida split and length on Arabic words", () => {
    const arabic = inputFor(ARABIC_COPY);
    const spec = mockDesign(arabic, { images: [] });
    const stretchOn = (word: string, split: number): CompositionSpec => ({
      ...spec,
      scenes: spec.scenes.map((scene, index) =>
        index === 0
          ? {
              ...scene,
              cards: [
                {
                  ...scene.cards[0]!,
                  lines: [
                    {
                      text: word,
                      size: "large",
                      emphasis: [
                        {
                          wordIndex: 0,
                          kind: "stretch",
                          tone: "accent",
                          icon: "none",
                          kashidaSplit: split,
                        },
                      ],
                    },
                  ],
                },
              ],
            }
          : scene,
      ),
    });
    expect(paths(validateDesign(stretchOn("المثلجة", 9), arabic))).toEqual([
      "scenes[0].cards[0].lines[0].emphasis[0].kashidaSplit",
    ]);
    expect(validateDesign(stretchOn("المثلجة", 3), arabic)).toEqual([]);
  });

  it("only draws a cutaway from the copy's own numbers and words", () => {
    const none = withScene((scene) => ({
      ...scene,
      cutaway: { kind: "none", title: "", items: [{ label: "x", value: "1" }] },
    }));
    expect(paths(validateDesign(none, input))).toEqual(["scenes[1].cutaway"]);
    const invented = withScene((scene) => ({
      ...scene,
      cutaway: { kind: "stats", title: "", items: [{ label: "orders", value: "90+" }] },
    }));
    expect(paths(validateDesign(invented, input))).toEqual(
      expect.arrayContaining([
        "scenes[1].cutaway.items[0].label",
        "scenes[1].cutaway.items[0].value",
      ]),
    );
    const emptyStats = withScene((scene) => ({
      ...scene,
      cutaway: { kind: "chips", title: "", items: [] },
    }));
    expect(paths(validateDesign(emptyStats, input))).toEqual(["scenes[1].cutaway.items"]);
  });

  it("keeps the end card honest", () => {
    expect(
      paths(validateDesign({ ...valid, endCard: { ...valid.endCard, headline: " " } }, input)),
    ).toEqual(["endCard.headline"]);
    expect(
      paths(validateDesign({ ...valid, endCard: { ...valid.endCard, contact: "@qahwa" } }, input)),
    ).toEqual(["endCard.contact"]);
    const arabic = inputFor(ARABIC_COPY);
    const spec = mockDesign(arabic, { images: [] });
    expect(
      validateDesign({ ...spec, endCard: { ...spec.endCard, contact: "@qahwa" } }, arabic),
    ).toEqual([]);
  });

  it("refuses the previous design unchanged on a revision", () => {
    const revision: DesignInput = {
      ...input,
      feedback: { verbatim: "Type the hook.", source: "HUMAN", decisionId: null },
      previousSpec: valid,
    };
    expect(paths(validateDesign(valid, revision))).toEqual(["scenes"]);
  });

  it("scans every word for the brand's banned words and the modest-visuals terms", () => {
    const banned = { ...valid, notes: `${valid.notes} cheap` };
    expect(paths(validateDesign(banned, input))).toEqual(["notes"]);
    const immodest = withScene((scene) => ({
      ...scene,
      cutaway: { kind: "chips", title: "", items: [{ label: "bikini", value: "" }] },
    }));
    const issues = validateDesign(immodest, input);
    expect(paths(issues)).toContain("scenes[1].cutaway.items[0].label");
    expect(issues.some((i) => /banned word "bikini"/.test(i.message))).toBe(true);
    const avoided = englishInput("REEL", "p3", {
      brand: brand({ visualStyle: { ...brand().visualStyle, avoid: ["neon"] } }),
    });
    const spec = mockDesign(avoided, { images: [] });
    expect(paths(validateDesign({ ...spec, notes: "neon glow" }, avoided))).toEqual(["notes"]);
  });

  it("exposes the timing rules on their own, for a stored spec against a retimed script", () => {
    expect(designTimingIssues(valid, input.copy.script)).toEqual([]);
    const retimed: Script = {
      ...input.copy.script,
      scenes: input.copy.script.scenes.map((scene, index) =>
        index === 1 ? { ...scene, durationSec: 0.5 } : scene,
      ),
    };
    expect(paths(designTimingIssues(valid, retimed))).toContain("scenes[1].cards[0].endSec");
  });
});

describe("validateDesignReview", () => {
  const copy = englishInput("REEL").copy;
  const spec = mockDesign(englishInput("REEL"), { images: [] });
  const input = reviewInput(spec, copy);
  const accept: DesignReviewOutput = { verdict: "accept", score: 8, issues: [], notes: null };

  it("wants notes and an issue on a revise, and no notes on an accept", () => {
    expect(validateDesignReview(accept, input)).toEqual([]);
    expect(paths(validateDesignReview({ ...accept, notes: "Tighter." }, input))).toEqual(["notes"]);
    expect(
      paths(validateDesignReview({ verdict: "revise", score: 4, issues: [], notes: null }, input)),
    ).toEqual(["notes", "issues"]);
    expect(
      validateDesignReview(
        { verdict: "revise", score: 4, issues: ["A card on the cut."], notes: "Start it later." },
        input,
      ),
    ).toEqual([]);
  });

  it("keeps banned words out of the notes and issues", () => {
    expect(
      paths(
        validateDesignReview(
          { verdict: "revise", score: 4, issues: ["Too cheap."], notes: "Drop the discount." },
          input,
        ),
      ),
    ).toEqual(["notes", "issues[0]"]);
  });
});

/* ─── helpers and prompts ────────────────────────────────────────────────────────────────────── */

describe("the copy helpers", () => {
  it("counts a letter with its marks as one typing unit", () => {
    expect(typingUnits("مَرْحَبًا")).toBe(5);
    expect(typingUnits("hello")).toBe(5);
  });

  it("compares words without case, punctuation, tatweel or harakat", () => {
    expect(normalizeForCopy("  Iftar's  done! ")).toBe("iftar s done");
    expect(normalizeForCopy("القَهْوَة المـثلجة")).toBe(normalizeForCopy("القهوة المثلجة"));
    const sources = designCopySources(ARABIC_COPY, ARABIC_SCRIPT.scenes[1]!);
    expect(isFromCopy("لا سكر مضاف", sources)).toBe(true);
    expect(isFromCopy("سكر مضاف ولا", sources)).toBe(true);
    expect(isFromCopy("سكر صناعية", sources)).toBe(false);
    expect(isFromCopy("اطلب الآن", sources)).toBe(true);
    expect(isFromCopy("", sources)).toBe(false);
  });
});

describe("the prompts", () => {
  it("teach the standard and carry the craft notes", () => {
    const { systemPrompt } = visualDirectorDesign;
    expect(systemPrompt).toContain("One idea per card");
    expect(systemPrompt).toContain("The words are the copy's, word for word");
    expect(systemPrompt).toContain("No caption changes on the frame of a cut");
    expect(systemPrompt).toContain("only for an Arabic word of three letters or more");
    expect(systemPrompt).toContain("back-times it so its final hit lands on the end card");
    expect(systemPrompt).toContain("modest-visuals rule");
    expect(systemPrompt).toContain(`${DESIGN_LIMITS.cardLeadMinSec}s after its scene cuts in`);
    for (const id of MUSIC_BED_IDS) expect(systemPrompt).toContain(`"${id}"`);
    expect(systemPrompt).toContain(renderSkills(skillsFor("VISUAL_DIRECTOR", "design")));
    expect(systemPrompt).toMatch(/complete corrected JSON/);
    expect(systemPrompt).not.toContain("Qahwa");

    const review = visualDirectorDesignReview.systemPrompt;
    expect(review).toContain("Placeholder sheets");
    expect(review).toContain("no card sits within a few frames of a cut");
    expect(review).toContain(renderSkills(skillsFor("VISUAL_DIRECTOR", "designReview")));
    expect(review).toMatch(/complete corrected JSON/);
  });

  it("tells the Designer the language and the iteration", () => {
    const english = visualDirectorDesign.userMessage(englishInput("REEL")) as string;
    expect(english).toContain("The copy is Latin only");
    expect(english).toContain("composition 1 of at most 3");
    const arabic = visualDirectorDesign.userMessage(inputFor(ARABIC_COPY)) as string;
    expect(arabic).toContain("reads right to left");
    expect(arabic).toContain("<takes>");
  });
});

/* ─── a scene too short for a card ───────────────────────────────────────────────────────────── */

/**
 * The script of the 5-second Barada reel that stopped on live on 13 Nov 2026: two one-second
 * scenes with on-screen text. Every scene with words had to have a card, and a card stays at least
 * 0.8s between a 0.15s lead and a 0.1s tail, so no design of this script could pass.
 */
const FIVE_SECOND_SCRIPT: Script = {
  totalDurationSec: 5,
  hookTimestampSec: 0.5,
  hookText: "من الرول للصينية في 5 ثواني",
  scenes: [
    {
      index: 0,
      startSec: 0,
      durationSec: 3,
      voiceover: "",
      overlayText: "من الرول للصينية في 5 ثواني",
      visualNote: "رول PET شفاف",
    },
    {
      index: 1,
      startSec: 3,
      durationSec: 1,
      voiceover: "",
      overlayText: "من 35 لـ 150 سم | منذ 2005",
      visualNote: "صينية مشكلة",
    },
    {
      index: 2,
      startSec: 4,
      durationSec: 1,
      voiceover: "",
      overlayText: "واتساب: +20 111 173 3833",
      visualNote: "كارت النهاية",
    },
  ],
};

const FIVE_SECOND_COPY: DesignCopy = {
  script: FIVE_SECOND_SCRIPT,
  cta: "ابعتلنا على واتساب: +20 111 173 3833",
  caption: "من الرول للصينية في 5 ثواني. ابعتلنا على واتساب: +20 111 173 3833",
};

describe("a scene too short for a card", () => {
  it("lets the Designer finish a reel whose short scenes cannot hold one", async () => {
    const input = inputFor(FIVE_SECOND_COPY);
    const { output } = await runAgent(visualDirectorDesign, input, {
      llm: new MockLlm(),
      ...recordingHooks(),
    });
    expect(validateDesign(output, input)).toEqual([]);
    expect(output.scenes[0]!.cards.length).toBeGreaterThan(0);
    expect(output.scenes[1]!.cards).toEqual([]);
    expect(output.scenes[2]!.cards).toEqual([]);
  });

  it("answers a card in such a scene with one instruction that can be followed", () => {
    const input = inputFor(FIVE_SECOND_COPY);
    const valid = mockDesign(input, { images: [] });
    const card = valid.scenes[0]!.cards[0]!;
    const crowded: CompositionSpec = {
      ...valid,
      scenes: valid.scenes.map((scene, position) =>
        position === 1
          ? {
              ...scene,
              cards: [
                {
                  ...card,
                  startSec: 0.15,
                  endSec: 1.2,
                  lines: [{ ...card.lines[0]!, text: "منذ 2005", emphasis: [] }],
                },
              ],
            }
          : scene,
      ),
    };
    const issues = validateDesign(crowded, input);
    // One issue where two used to contradict each other (end before 0.9s; stay at least 1.07s).
    expect(paths(issues)).toEqual(["scenes[1].cards[0].endSec"]);
    expect(issues[0]!.message).toMatch(/Scene 1 lasts 1s, too short for a card/);
    expect(issues[0]!.message).toMatch(/Give this scene no cards/);
  });

  it("still asks for a card in a scene that has room for one", () => {
    const input = inputFor(FIVE_SECOND_COPY);
    const valid = mockDesign(input, { images: [] });
    const bare: CompositionSpec = {
      ...valid,
      scenes: valid.scenes.map((scene) => ({ ...scene, cards: [] })),
    };
    const issues = validateDesign(bare, input);
    expect(paths(issues)).toContain("scenes[0].cards");
    expect(paths(issues)).not.toContain("scenes[1].cards");
    expect(paths(issues)).not.toContain("scenes[2].cards");
    // Scene 0 has room, so a reel with no card at all is still refused.
    expect(issues.some((issue) => /no caption card at all/.test(issue.message))).toBe(true);
  });

  it("works the card room out for the Designer, scene by scene", () => {
    const message = visualDirectorDesign.userMessage(inputFor(FIVE_SECOND_COPY)) as string;
    expect(message).toContain("Card room (seconds from each scene's start):");
    expect(message).toContain(
      "- scene 0 (3s): cards between 0s and 2.9s, so one card stays at most 2.9s and types at most 63 characters.",
    );
    expect(message).toContain("- scene 1 (1s): too short for a card. No cards.");
    expect(message).toContain("- scene 2 (1s): too short for a card. No cards.");
    const roomy = visualDirectorDesign.userMessage(inputFor(ARABIC_COPY)) as string;
    expect(roomy).toContain(
      "- scene 1 (4s): cards between 0.15s and 3.9s, so one card stays at most 3.75s and types at most 88 characters.",
    );
    expect(visualDirectorDesign.systemPrompt).toContain(
      "a scene the card room lists as too short for a card: it gets no cards",
    );
  });

  /** FIVE_SECOND_COPY with its second scene's length and words to choose. */
  function withSecondScene(durationSec: number, overlayText: string, voiceover = ""): DesignCopy {
    const [first, second, third] = FIVE_SECOND_SCRIPT.scenes;
    return {
      ...FIVE_SECOND_COPY,
      script: {
        ...FIVE_SECOND_SCRIPT,
        totalDurationSec: 3 + durationSec + 1,
        scenes: [
          first!,
          { ...second!, durationSec, overlayText, voiceover },
          { ...third!, startSec: 3 + durationSec },
        ],
      },
    };
  }

  it("rounds the bounds it gives the Designer inwards, so a time copied from them still fits", () => {
    const message = visualDirectorDesign.userMessage(
      inputFor(withSecondScene(1.236, "منذ 2005")),
    ) as string;
    // The scene's last allowed moment is 1.136s and its window 0.986s: both to the hundredth below.
    expect(message).toContain(
      "- scene 1 (1.24s): cards between 0.15s and 1.13s, so one card stays at most 0.98s and types at most 5 characters.",
    );
  });

  it("asks for no card, in one issue, where a scene has room for a letter or two but not for its first word", () => {
    // 1.15s leaves room for three letters: not for "Thermoforming", so no card is owed.
    const input = inputFor(withSecondScene(1.15, "Thermoforming now"));
    const valid = mockDesign(input, { images: [] });
    expect(validateDesign(valid, input)).toEqual([]);
    expect(valid.scenes[1]!.cards).toEqual([]);
    const card = valid.scenes[0]!.cards[0]!;
    const withCard = (text: string): CompositionSpec => ({
      ...valid,
      scenes: valid.scenes.map((scene, position) =>
        position === 1
          ? {
              ...scene,
              cards: [
                {
                  ...card,
                  startSec: 0.15,
                  endSec: 1.05,
                  lines: [{ ...card.lines[0]!, text, emphasis: [] }],
                },
              ],
            }
          : scene,
      ),
    });
    const issues = validateDesign(withCard("Thermoforming"), input);
    expect(paths(issues)).toEqual(["scenes[1].cards[0].endSec"]);
    expect(issues[0]!.message).toMatch(/Scene 1 lasts 1\.15s, too short for a card of its words/);
    expect(issues[0]!.message).toMatch(/Give this scene no cards/);
    // A later word short enough to fit may go there; it is just not owed.
    expect(validateDesign(withCard("now"), input)).toEqual([]);
    // …and when such a card merely sits wrong, the message is about where it sits, so a person
    // nudging it in the Studio isn't told to delete it.
    const nudged = withCard("now");
    const late: CompositionSpec = {
      ...nudged,
      scenes: nudged.scenes.map((scene, position) =>
        position === 1
          ? { ...scene, cards: [{ ...scene.cards[0]!, startSec: 0.2, endSec: 1.1 }] }
          : scene,
      ),
    };
    const moved = validateDesign(late, input);
    expect(paths(moved)).toEqual(["scenes[1].cards[0].endSec"]);
    expect(moved[0]!.message).toMatch(/The card runs to 1\.1s but scene 1 lasts 1\.15s/);
  });

  it("keeps the usual messages for a scene with no words of its own", () => {
    // Nothing is said or shown in scene 1, so it is not "too short for its words": a card set
    // there from the call to action that runs past the cut gets the plain timing message.
    const input = inputFor(withSecondScene(1.5, "", ""));
    const valid = mockDesign(input, { images: [] });
    expect(valid.scenes[1]!.cards).toEqual([]);
    const card = valid.scenes[0]!.cards[0]!;
    const late: CompositionSpec = {
      ...valid,
      scenes: valid.scenes.map((scene, position) =>
        position === 1
          ? {
              ...scene,
              cards: [
                {
                  ...card,
                  startSec: 0.15,
                  endSec: 1.6,
                  lines: [{ ...card.lines[0]!, text: "واتساب", emphasis: [] }],
                },
              ],
            }
          : scene,
      ),
    };
    const issues = validateDesign(late, input);
    expect(paths(issues)).toEqual(["scenes[1].cards[0].endSec"]);
    expect(issues[0]!.message).toMatch(/The card runs to 1\.6s but scene 1 lasts 1\.5s/);
  });

  it("has MockLlm's Designer agree with the rules at every length around the limit", () => {
    const words = [
      ["منذ 2005", ""],
      ["", "Don't wait."],
      ["Thermoforming now", ""],
    ] as const;
    for (let hundredths = 100; hundredths <= 160; hundredths += 1) {
      for (const [overlay, voice] of words) {
        const input = inputFor(withSecondScene(hundredths / 100, overlay, voice));
        const issues = validateDesign(mockDesign(input, { images: [] }), input);
        expect(issues, `${hundredths / 100}s "${overlay || voice}"`).toEqual([]);
      }
    }
  });

  it("tells the design review which scenes go without a card, so it doesn't ask for one", () => {
    const spec = mockDesign(inputFor(FIVE_SECOND_COPY), { images: [] });
    const message = visualDirectorDesignReview.userMessage(
      reviewInput(spec, FIVE_SECOND_COPY),
    ) as string;
    // The tiles count scenes from 1 ("scene 1, card 1"), so the script's scenes 1 and 2 are the
    // review's scenes 2 and 3.
    expect(message).toContain(
      "- Too short for a card, so without one by rule: scenes 2, 3, counted as the tiles count them (the first scene is scene 1). Don't ask for a caption there.",
    );
    const roomy = visualDirectorDesignReview.userMessage(
      reviewInput(mockDesign(inputFor(ARABIC_COPY), { images: [] }), ARABIC_COPY),
    ) as string;
    expect(roomy).not.toContain("Too short for a card");
    expect(visualDirectorDesignReview.systemPrompt).toContain(
      "A scene too short for a card has none",
    );
  });
});
