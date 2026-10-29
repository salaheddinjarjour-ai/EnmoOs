import {
  DEFAULT_VISUAL_STYLE,
  DESIGN_LIMITS,
  MUSIC_BEDS,
  type CaptionCard,
  type CompositionSpec,
  type DesignScene,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  DESIGNED_CARD_BOTTOM,
  DESIGNED_END_CARD_FRAMES,
  DESIGNED_END_CARD_SETTLED_FRAMES,
  DESIGNED_MUSIC_FADE_OUT_FRAMES,
  DESIGNED_RISE_FRAMES,
  DESIGNED_TRANSITION_FRAMES,
  DESIGNED_TYPE_LEAD_FRAMES,
  REEL_FPS,
  REEL_HEIGHT,
  REEL_SAFE_ZONE,
  ReelPropsError,
  SAMPLE_DESIGNED_PROPS,
  SAMPLE_DESIGNED_SPEC,
  designedCaptions,
  designedMetadata,
  designedMusic,
  designedMusicVolume,
  designedPosterFrame,
  designedSheetFrames,
  designedTimeline,
  parseDesignedProps,
  toDesignedProps,
  type DesignedRequest,
  type ReelClipInput,
} from "../src";
import { calculateDesignedMetadata } from "../src/designed/metadata";
import { units } from "../src/talking-head/typing";

function clip(sceneIndex: number, overrides: Partial<ReelClipInput> = {}): ReelClipInput {
  return {
    sceneIndex,
    kind: "IMAGE",
    mimeType: "image/png",
    src: `http://127.0.0.1:9000/clip-${sceneIndex}.png`,
    durationSec: 2,
    renderedSec: null,
    ...overrides,
  };
}

function card(overrides: Partial<CaptionCard> = {}): CaptionCard {
  return {
    startSec: 0.5,
    endSec: 1.8,
    lines: [{ text: "ab cde", size: "large", emphasis: [] }],
    anim: "type",
    placement: "lower",
    stroke: "none",
    strokeTone: "text",
    punch: "none",
    plate: false,
    ...overrides,
  };
}

function scene(sceneIndex: number, overrides: Partial<DesignScene> = {}): DesignScene {
  return {
    sceneIndex,
    treatment: "hold",
    cutIn: sceneIndex === 0 ? "cut" : "fade",
    cards: [card()],
    cutaway: { kind: "none", title: "", items: [] },
    ...overrides,
  };
}

function spec(scenes: DesignScene[], overrides: Partial<CompositionSpec> = {}): CompositionSpec {
  return {
    scenes,
    music: { bed: "pulse" },
    endCard: { headline: "Try it", line: "ENMO", contact: "", theme: "dark" },
    notes: "",
    ...overrides,
  };
}

function request(overrides: Partial<DesignedRequest> = {}): DesignedRequest {
  return {
    clips: [clip(0), clip(1, { durationSec: 3 })],
    spec: spec([scene(0), scene(1)]),
    fonts: DEFAULT_VISUAL_STYLE.typography,
    palette: DEFAULT_VISUAL_STYLE.palette,
    brandName: "Qahwa Co",
    musicSrc: null,
    ...overrides,
  };
}

describe("toDesignedProps", () => {
  it("maps each clip onto a scene timed in frames, stills and footage told apart", () => {
    const props = toDesignedProps(
      request({
        clips: [
          clip(0),
          clip(1, { kind: "VIDEO", mimeType: "video/mp4", durationSec: 3, renderedSec: 2.5 }),
        ],
      }),
    );
    expect(
      props.scenes.map((s) => [s.sceneIndex, s.kind, s.durationInFrames, s.clipFrames]),
    ).toEqual([
      [0, "IMAGE", 60, null],
      [1, "VIDEO", 90, 75],
    ]);
    expect(props.brandName).toBe("Qahwa Co");
    expect(props.musicSrc).toBeNull();
    expect(props.captionFontUrl).toBeNull();
  });

  it("refuses a design made for other scenes than the reel has", () => {
    expect(() => toDesignedProps(request({ clips: [clip(0)] }))).toThrow(ReelPropsError);
    expect(() =>
      toDesignedProps(request({ clips: [clip(1), clip(0, { durationSec: 3 })] })),
    ).toThrow(/design is for scenes 0, 1 but the reel has scenes 1, 0/);
  });

  it("refuses a clip without a length and a reel without clips", () => {
    expect(() => toDesignedProps(request({ clips: [] }))).toThrow(ReelPropsError);
    expect(() =>
      toDesignedProps(request({ clips: [clip(0, { durationSec: 0 }), clip(1)] })),
    ).toThrow(/scene 0 has no length/);
  });

  it("closes on ENMO when the brand has no name", () => {
    expect(toDesignedProps(request({ brandName: "  " })).brandName).toBe("ENMO");
  });

  it("keeps the sample valid", () => {
    expect(() => parseDesignedProps(SAMPLE_DESIGNED_PROPS)).not.toThrow();
    expect(SAMPLE_DESIGNED_PROPS.spec).toEqual(SAMPLE_DESIGNED_SPEC);
    const metadata = calculateDesignedMetadata({
      props: SAMPLE_DESIGNED_PROPS,
      defaultProps: SAMPLE_DESIGNED_PROPS,
      abortSignal: new AbortController().signal,
      compositionId: "EnmoDesigned",
      isRendering: false,
    });
    expect(metadata).toMatchObject({ width: 1080, height: 1920, fps: 30, defaultCodec: "h264" });
  });
});

describe("designedTimeline", () => {
  it("puts the scenes back to back and the end card on the hit", () => {
    const props = toDesignedProps(request());
    const timeline = designedTimeline(props);
    expect(timeline.scenes.map((s) => [s.from, s.durationInFrames, s.to])).toEqual([
      [0, 60, 60],
      [60, 90, 150],
    ]);
    expect(timeline.hitFrame).toBe(150);
    expect(timeline.endCard).toEqual({ from: 150, durationInFrames: DESIGNED_END_CARD_FRAMES });
    expect(timeline.durationInFrames).toBe(150 + DESIGNED_END_CARD_FRAMES);
    expect(designedMetadata(props)).toEqual({
      durationInFrames: 150 + DESIGNED_END_CARD_FRAMES,
      fps: REEL_FPS,
      width: 1080,
      height: REEL_HEIGHT,
    });
  });

  it("gives each cut-in its overlap, capped at half the shorter neighbour, and the first scene none", () => {
    const props = toDesignedProps(
      request({
        clips: [
          clip(0, { durationSec: 2 }),
          clip(1, { durationSec: 0.2 }),
          clip(2, { durationSec: 2 }),
        ],
        spec: spec([
          scene(0, { cutIn: "punch" }),
          scene(1, { cutIn: "fade" }),
          scene(2, { cutIn: "whipLeft" }),
        ]),
      }),
    );
    const timeline = designedTimeline(props);
    expect(timeline.scenes.map((s) => [s.cutIn, s.transitionInFrames])).toEqual([
      ["cut", 0],
      ["fade", Math.min(DESIGNED_TRANSITION_FRAMES.fade, 3)],
      ["whipLeft", Math.min(DESIGNED_TRANSITION_FRAMES.whipLeft, 3)],
    ]);
    expect(DESIGNED_TRANSITION_FRAMES.cut).toBe(0);
    expect(DESIGNED_TRANSITION_FRAMES.punch).toBe(0);
  });
});

describe("designedCaptions", () => {
  it("types a card's words a unit a frame from just after the card starts", () => {
    const props = toDesignedProps(request());
    const { words, cards } = designedCaptions(props);
    const [first] = cards;
    expect(first).toMatchObject({ sceneIndex: 0, cardIndex: 0, from: 15, to: 54 });
    const lead = 15 + DESIGNED_TYPE_LEAD_FRAMES;
    expect(words[0]).toEqual({ text: "ab", from: lead, to: lead + units("ab").length + 1 });
    expect(words[1]).toEqual({
      text: "cde",
      from: lead + 3,
      to: lead + 3 + units("cde").length + 1,
    });
    expect(first!.typedAt).toBe(lead + 3 + 4);
    expect(first!.lines[0]).toEqual({ words: [0, 1], size: 100, anim: "type" });
    // The second scene's card is timed from its own scene's start.
    expect(cards[1]).toMatchObject({ sceneIndex: 1, from: 60 + 15 });
  });

  it("starts every word of a rising line together", () => {
    const props = toDesignedProps(
      request({
        spec: spec([
          scene(0, {
            cards: [
              card({
                anim: "rise",
                lines: [{ text: "one two three", size: "medium", emphasis: [] }],
              }),
            ],
          }),
          scene(1),
        ]),
      }),
    );
    const { words, cards } = designedCaptions(props);
    const at = cards[0]!.from + DESIGNED_TYPE_LEAD_FRAMES;
    expect(words.slice(0, 3).map((word) => [word.from, word.to])).toEqual([
      [at, at + DESIGNED_RISE_FRAMES],
      [at, at + DESIGNED_RISE_FRAMES],
      [at, at + DESIGNED_RISE_FRAMES],
    ]);
    expect(cards[0]!.lines[0]!.size).toBe(76);
  });

  it("maps the emphasis by word, splitting a kashida in the middle unless the spec says where", () => {
    const props = toDesignedProps(
      request({
        spec: spec([
          scene(0, {
            cards: [
              card({
                lines: [
                  {
                    text: "كل بطاقة",
                    size: "large",
                    emphasis: [
                      {
                        wordIndex: 1,
                        kind: "stretch",
                        tone: "accent",
                        icon: "none",
                        kashidaSplit: 0,
                      },
                    ],
                  },
                  {
                    text: "now",
                    size: "small",
                    emphasis: [
                      { wordIndex: 0, kind: "icon", tone: "alert", icon: "clock", kashidaSplit: 9 },
                    ],
                  },
                ],
                stroke: "underline",
                strokeTone: "accent",
                plate: true,
                punch: "hard",
              }),
            ],
          }),
          scene(1),
        ]),
      }),
    );
    const { emphasis, cards } = designedCaptions(props);
    expect(emphasis).toEqual([
      { word: 1, kind: "stretch", split: 2, icon: null, tone: "accent" },
      { word: 2, kind: "icon", split: 1, icon: "clock", tone: "alert" },
    ]);
    expect(cards[0]).toMatchObject({
      deco: [{ kind: "underline", line: 1, delay: 0, tone: "accent" }],
      plate: true,
      punch: "hard",
      bottom: DESIGNED_CARD_BOTTOM.lower,
    });
  });

  it("never lets a card start on the frame of its scene's cut when the spec keeps the lead", () => {
    const props = toDesignedProps(
      request({
        spec: spec([
          scene(0),
          scene(1, { cards: [card({ startSec: DESIGN_LIMITS.cardLeadMinSec, endSec: 2.5 })] }),
        ]),
      }),
    );
    const timeline = designedTimeline(props);
    const { cards } = designedCaptions(props);
    expect(cards[1]!.from).toBeGreaterThan(timeline.scenes[1]!.from);
    expect(cards[1]!.to).toBeLessThanOrEqual(timeline.scenes[1]!.to);
  });

  it("keeps the words well above the platforms' caption strip", () => {
    const strip = REEL_HEIGHT * REEL_SAFE_ZONE.bottom;
    expect(DESIGNED_CARD_BOTTOM.lower).toBeGreaterThan(strip + 100);
    expect(DESIGNED_CARD_BOTTOM.middle).toBeGreaterThan(DESIGNED_CARD_BOTTOM.lower);
  });
});

describe("designedSheetFrames", () => {
  it("takes one frame per card once it has typed, then the settled end card", () => {
    const props = toDesignedProps(request());
    const { cards } = designedCaptions(props);
    const timeline = designedTimeline(props);
    const frames = designedSheetFrames(props);
    expect(frames).toHaveLength(3);
    expect(frames[0]).toEqual({
      frame: cards[0]!.typedAt + 2,
      sec: Math.round(((cards[0]!.typedAt + 2) / REEL_FPS) * 100) / 100,
      sceneIndex: 0,
      label: "scene 1, card 1: ab cde",
    });
    expect(frames[1]!.sceneIndex).toBe(1);
    expect(frames[2]).toMatchObject({
      frame: timeline.hitFrame + DESIGNED_END_CARD_SETTLED_FRAMES,
      sceneIndex: -1,
      label: "end card",
    });
  });

  it("samples a long reel's cards evenly down to the sheet's size, first card and end card kept", () => {
    const scenes = Array.from({ length: 12 }, (_, index) =>
      scene(index, {
        cards: [card({ startSec: 0.3, endSec: 1.0 }), card({ startSec: 1.1, endSec: 1.8 })],
      }),
    );
    const props = toDesignedProps(
      request({ clips: scenes.map((s) => clip(s.sceneIndex)), spec: spec(scenes) }),
    );
    const frames = designedSheetFrames(props, DESIGN_LIMITS.sheetTilesMax);
    expect(frames).toHaveLength(DESIGN_LIMITS.sheetTilesMax);
    expect(frames[0]!.label).toBe("scene 1, card 1: ab cde");
    expect(frames.at(-2)!.label).toBe("scene 12, card 2: ab cde");
    expect(frames.at(-1)!.label).toBe("end card");
    for (let i = 1; i < frames.length; i += 1) {
      expect(frames[i]!.frame).toBeGreaterThan(frames[i - 1]!.frame);
    }
  });

  it("takes the poster from the first card, settled", () => {
    const props = toDesignedProps(request());
    expect(designedPosterFrame(props)).toBe(designedCaptions(props).cards[0]!.typedAt + 2);
    const bare = toDesignedProps(
      request({ spec: spec([scene(0, { cards: [] }), scene(1, { cards: [] })]) }),
    );
    expect(designedPosterFrame(bare)).toBe(15);
  });
});

describe("designedMusic", () => {
  const bed = MUSIC_BEDS.pulse;
  const bodyFrames = Math.round(bed.bodySec * REEL_FPS);
  const barFrames = Math.round(bed.barSec * REEL_FPS);
  const tailFrames = Math.round((bed.durationSec - bed.hitSec) * REEL_FPS);

  it("is silent without a file", () => {
    expect(designedMusic(toDesignedProps(request()))).toBeNull();
  });

  it("back-times the bed: the riser bar ends on the end card, the body loops behind it, no gaps", () => {
    const props = toDesignedProps(request({ musicSrc: "/music/pulse.m4a" }));
    const schedule = designedMusic(props)!;
    const timeline = designedTimeline(props);
    expect(schedule.bed).toBe(bed);
    expect(schedule.hitFrame).toBe(timeline.hitFrame);
    const outro = schedule.segments.at(-1)!;
    expect(outro.from).toBe(timeline.hitFrame - barFrames);
    expect(outro.startFromFrames).toBe(bodyFrames);
    // The body copy before it ends exactly where the riser starts, and starts at frame 0.
    expect(schedule.segments[0]!.from).toBe(0);
    for (let i = 1; i < schedule.segments.length; i += 1) {
      const previous = schedule.segments[i - 1]!;
      expect(schedule.segments[i]!.from).toBe(previous.from + previous.durationInFrames);
    }
    // The tail runs out under the end card, before the reel ends.
    expect(outro.from + outro.durationInFrames).toBe(
      Math.min(timeline.durationInFrames, timeline.hitFrame + tailFrames),
    );
  });

  it("loops the body as many times as a long reel needs, the first copy starting part-way", () => {
    const clips = Array.from({ length: 10 }, (_, index) => clip(index, { durationSec: 3 }));
    const props = toDesignedProps(
      request({
        clips,
        spec: spec(clips.map((c) => scene(c.sceneIndex))),
        musicSrc: "/music/pulse.m4a",
      }),
    );
    const schedule = designedMusic(props)!;
    const outroStart = 900 - barFrames;
    const bodies = schedule.segments.slice(0, -1);
    expect(bodies.length).toBe(Math.ceil(outroStart / bodyFrames));
    expect(bodies.reduce((sum, s) => sum + s.durationInFrames, 0)).toBe(outroStart);
    // Every body copy ends at the body's end in the file, so the loop seam is the file's own.
    for (const body of bodies)
      expect(body.startFromFrames + body.durationInFrames).toBe(bodyFrames);
    expect(bodies[0]!.startFromFrames).toBeGreaterThan(0);
    expect(bodies.at(-1)!.startFromFrames).toBe(0);
  });

  it("plays the end of the riser when the reel is shorter than a bar", () => {
    const props = toDesignedProps(
      request({
        clips: [clip(0, { durationSec: 1 })],
        spec: spec([scene(0, { cards: [card({ startSec: 0.1, endSec: 0.8 })] })]),
        musicSrc: "/music/pulse.m4a",
      }),
    );
    const schedule = designedMusic(props)!;
    expect(schedule.segments).toHaveLength(1);
    const [only] = schedule.segments;
    expect(only!.from).toBe(0);
    // The hit (bodySec + barSec into the file) lands on the end card's first frame.
    expect(only!.startFromFrames + schedule.hitFrame).toBe(bodyFrames + barFrames);
  });

  it("fades the music in at the start and out to silence at the end", () => {
    const props = toDesignedProps(request({ musicSrc: "/music/pulse.m4a" }));
    const schedule = designedMusic(props)!;
    const { durationInFrames } = designedTimeline(props);
    expect(designedMusicVolume(0, schedule)).toBe(0);
    expect(designedMusicVolume(Math.round(durationInFrames / 2), schedule)).toBe(1);
    expect(designedMusicVolume(durationInFrames - 1, schedule)).toBeLessThanOrEqual(
      1 / DESIGNED_MUSIC_FADE_OUT_FRAMES + 1e-9,
    );
    expect(designedMusicVolume(durationInFrames, schedule)).toBe(0);
  });
});
