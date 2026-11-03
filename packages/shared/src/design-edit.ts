import type { AdapterFrame, FrameOverlay } from "./contracts/adapter";
import {
  COPY_LIMITS,
  type CopywriterOutput,
  type Scene,
  type Script,
} from "./contracts/copywriter";
import {
  DESIGN_LIMITS,
  type CaptionCard,
  type CaptionLine,
  type CompositionSpec,
  type DesignScene,
  type SceneCutaway,
} from "./contracts/designer";
import { cardMinSec, isFromCopy, normalizeForCopy } from "./design-rules";

/*
 * What the Studio's editor does to a reel's script and composition spec, and to a photo post's
 * frame plan, as pure functions (docs/ROADMAP_2026-10.md item 1): retime a scene and keep its cards
 * inside it, move a scene, carry a card's words into the scene's on-screen text so the validator's
 * "runs of the copy" rule holds, add a card that fits, lay the timeline strip out, and apply a
 * layout template to a photo post's frames. Every value stays one of the enums the engine
 * implements; nothing here invents a field.
 */

/** A scene is never shorter than this; the Copywriter's rules bound the whole script. */
export const SCENE_MIN_SEC = 0.5;
/** One nudge of a scene's length on the timeline. */
export const SCENE_STEP_SEC = 0.1;
/** The end card after the last scene, in seconds (DESIGNED_END_CARD_FRAMES at 30 fps). */
export const END_CARD_SEC = 3;
/** Room between a card and the next one the editor adds. */
const CARD_GAP_SEC = 0.1;
/** What a new card gets beyond the least it needs, so it can be read. */
const CARD_READ_SEC = 0.6;

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function words(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** The scenes laid back to back from 0, their indexes their positions, the total their sum. */
function laidOut(script: Script, scenes: readonly Scene[]): Script {
  let start = 0;
  const timed = scenes.map((scene, position): Scene => {
    const next = { ...scene, index: position, startSec: round2(start) };
    start += scene.durationSec;
    return next;
  });
  const first = timed[0];
  return {
    ...script,
    scenes: timed,
    totalDurationSec: round2(start),
    // The hook lands inside the first scene (the Copywriter's rule), wherever that now ends.
    hookTimestampSec: first
      ? round2(Math.min(script.hookTimestampSec, first.durationSec, COPY_LIMITS.hookMaxSec))
      : script.hookTimestampSec,
  };
}

/** The most a scene at `position` may last: the script's cap less the other scenes. */
export function sceneMaxSec(script: Script, position: number): number {
  const others = script.scenes.reduce(
    (sum, scene, index) => (index === position ? sum : sum + scene.durationSec),
    0,
  );
  return Math.max(SCENE_MIN_SEC, round2(COPY_LIMITS.scriptMaxSec - others));
}

/**
 * The script with the scene at `position` lasting `durationSec` (clamped to what the script
 * allows): the scenes after it move along, the total follows.
 */
export function retimeScene(script: Script, position: number, durationSec: number): Script {
  const scene = script.scenes[position];
  if (!scene) return script;
  const clamped = Math.min(sceneMaxSec(script, position), Math.max(SCENE_MIN_SEC, durationSec));
  const scenes = script.scenes.map((candidate, index) =>
    index === position ? { ...candidate, durationSec: round2(clamped) } : candidate,
  );
  return laidOut(script, scenes);
}

/**
 * The spec's scene fitted to a length of `durationSec`: each card keeps its length where it can,
 * one that would run past the tail is cut back to it, and one that no longer has the time its
 * letters need is dropped. Cards never move earlier than the cut's lead.
 */
export function fitCardsToScene(
  entry: DesignScene,
  durationSec: number,
  position: number,
): DesignScene {
  const lead = position === 0 ? 0 : DESIGN_LIMITS.cardLeadMinSec;
  const latest = round2(durationSec - DESIGN_LIMITS.cardTailMinSec);
  const cards: CaptionCard[] = [];
  let previousEnd = lead;
  for (const card of entry.cards) {
    const length = card.endSec - card.startSec;
    const startSec = round2(Math.max(card.startSec, lead, previousEnd));
    const endSec = round2(Math.min(startSec + length, latest));
    if (endSec - startSec + 1e-6 < cardMinSec(card)) continue;
    cards.push({ ...card, startSec, endSec });
    previousEnd = endSec;
  }
  return { ...entry, cards };
}

/** The spec with every scene's cards fitted to the script's scene lengths. */
export function fitSpecToScript(spec: CompositionSpec, script: Script): CompositionSpec {
  return {
    ...spec,
    scenes: spec.scenes.map((entry, position) => {
      const scene = script.scenes[position];
      return scene ? fitCardsToScene(entry, scene.durationSec, position) : entry;
    }),
  };
}

function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item === undefined) return [...list];
  next.splice(to, 0, item);
  return next;
}

export interface MovedScene {
  copy: CopywriterOutput;
  spec: CompositionSpec;
  /** At each new position, the scene's index before the move (what the takes are re-indexed by). */
  order: number[];
}

/**
 * The scene at `from` moved to `to`, in the script and the spec alike: scenes are re-indexed to
 * their positions, timed back to back, and the scene that comes first now cuts (nothing precedes
 * it). `order` says where each take goes.
 */
export function moveScene(
  copy: CopywriterOutput,
  spec: CompositionSpec,
  from: number,
  to: number,
): MovedScene {
  const script = copy.script;
  if (!script || from === to || !script.scenes[from] || !script.scenes[to]) {
    return { copy, spec, order: script ? script.scenes.map((scene) => scene.index) : [] };
  }
  const scenes = moved(script.scenes, from, to);
  const order = scenes.map((scene) => scene.index);
  const entries = moved(spec.scenes, from, to).map((entry, position): DesignScene => ({
    ...entry,
    sceneIndex: position,
    cutIn: position === 0 ? "cut" : entry.cutIn,
  }));
  return {
    copy: { ...copy, script: laidOut(script, scenes) },
    spec: { ...spec, scenes: entries },
    order,
  };
}

/** The lines of every card of a scene, in order. */
export function sceneCardLines(entry: Pick<DesignScene, "cards">): string[] {
  return entry.cards.flatMap((card) => card.lines.map((line) => line.text));
}

/**
 * The scene with its on-screen text carrying the cards' words: when every line is already a run
 * of the voiceover, the cta or the hook, the text stays; otherwise it becomes the cards' lines, so
 * the validator's rule (a caption is a run of the copy) holds for words a person typed.
 */
export function syncSceneText(
  scene: Scene,
  entry: Pick<DesignScene, "cards">,
  copy: { cta: string; hookText: string },
): Scene {
  const lines = sceneCardLines(entry).filter((line) => line.trim().length > 0);
  const sources = [scene.voiceover, copy.cta, copy.hookText]
    .map(normalizeForCopy)
    .filter((text) => text.length > 0);
  const overlaySource = normalizeForCopy(scene.overlayText);
  const covered = lines.every(
    (line) => isFromCopy(line, sources) || (overlaySource && isFromCopy(line, [overlaySource])),
  );
  if (covered) return scene;
  return { ...scene, overlayText: lines.join(" ") };
}

/** The copy with every scene's on-screen text carrying its cards' words (syncSceneText). */
export function syncScriptText(copy: CopywriterOutput, spec: CompositionSpec): CopywriterOutput {
  if (!copy.script) return copy;
  const context = { cta: copy.cta, hookText: copy.script.hookText };
  return {
    ...copy,
    script: {
      ...copy.script,
      scenes: copy.script.scenes.map((scene, position) => {
        const entry = spec.scenes[position];
        return entry ? syncSceneText(scene, entry, context) : scene;
      }),
    },
  };
}

export const EMPTY_CUTAWAY: SceneCutaway = { kind: "none", title: "", items: [] };

/** A card's default look: the idea in one large line, rising in, lower on the frame. */
export function defaultCard(text: string, startSec: number, endSec: number): CaptionCard {
  return {
    startSec,
    endSec,
    lines: [{ text, size: "large", emphasis: [] }],
    anim: "rise",
    placement: "lower",
    stroke: "none",
    strokeTone: "text",
    punch: "none",
    plate: false,
  };
}

/**
 * A card added after the scene's last one: the scene's first words it has room for (up to a
 * line's worth), timed to fit. Null when the scene has no time left for one.
 */
export function newCardFor(scene: Scene, entry: DesignScene, position: number): CaptionCard | null {
  if (entry.cards.length >= DESIGN_LIMITS.cardsPerSceneMax) return null;
  const lead = position === 0 ? 0 : DESIGN_LIMITS.cardLeadMinSec;
  const latest = scene.durationSec - DESIGN_LIMITS.cardTailMinSec;
  const last = entry.cards.at(-1);
  const startSec = round2(last ? last.endSec + CARD_GAP_SEC : lead);
  const source = words(scene.overlayText.trim() || scene.voiceover.trim());
  let run = source.slice(0, DESIGN_LIMITS.wordsPerLineMax);
  if (run.length === 0) run = ["…"];
  let card = defaultCard(run.join(" "), startSec, startSec);
  while (run.length > 0) {
    card = { ...card, lines: [{ text: run.join(" "), size: "large", emphasis: [] }] };
    const endSec = round2(Math.min(latest, startSec + cardMinSec(card) + CARD_READ_SEC));
    if (endSec - startSec + 1e-6 >= cardMinSec(card)) return { ...card, endSec };
    run = run.slice(0, -1);
  }
  return null;
}

/** The words of a line, for the emphasis picker (wordIndex names one of them). */
export function lineWords(line: Pick<CaptionLine, "text">): string[] {
  return words(line.text);
}

/* ─── The timeline strip ──────────────────────────────────────────────────────────────────────── */

export interface TimelineCard {
  cardIndex: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface TimelineScene {
  position: number;
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  cards: TimelineCard[];
}

export interface Timeline {
  scenes: TimelineScene[];
  endCard: { startSec: number; endSec: number };
  totalSec: number;
}

/** Where every scene, card and the end card sits on the reel, in seconds from its start. */
export function specTimeline(
  script: Script,
  spec: CompositionSpec,
  endCardSec: number = END_CARD_SEC,
): Timeline {
  let start = 0;
  const scenes = script.scenes.map((scene, position): TimelineScene => {
    const entry = spec.scenes[position];
    const startSec = round2(start);
    const endSec = round2(start + scene.durationSec);
    start += scene.durationSec;
    return {
      position,
      index: scene.index,
      startSec,
      endSec,
      durationSec: scene.durationSec,
      cards: (entry?.cards ?? []).map((card, cardIndex) => ({
        cardIndex,
        startSec: round2(startSec + card.startSec),
        endSec: round2(startSec + card.endSec),
        text: card.lines.map((line) => line.text).join(" / "),
      })),
    };
  });
  const endCard = { startSec: round2(start), endSec: round2(start + endCardSec) };
  return { scenes, endCard, totalSec: endCard.endSec };
}

/** The scene playing at `seconds` (its position), or null on the end card. */
export function scenePositionAt(timeline: Timeline, seconds: number): number | null {
  const scene = timeline.scenes.find(
    (candidate) => seconds >= candidate.startSec && seconds < candidate.endSec,
  );
  return scene?.position ?? null;
}

/* ─── Photo posts: the frame plan ─────────────────────────────────────────────────────────────── */

/** A layout every frame of a photo post can take: where and how its words sit. */
export interface FrameTemplate {
  id: string;
  label: string;
  /** The overlay's layout, with the text left to the frame; null for a clean image. */
  overlay: Omit<FrameOverlay, "text"> | null;
}

export const FRAME_TEMPLATES: readonly FrameTemplate[] = [
  {
    id: "headline-bottom",
    label: "Headline at the bottom",
    overlay: { position: "bottom", align: "left", style: "headline", scrim: "soft" },
  },
  {
    id: "statement-centre",
    label: "Statement in the centre",
    overlay: { position: "center", align: "center", style: "headline", scrim: "strong" },
  },
  {
    id: "note-top",
    label: "A line at the top",
    overlay: { position: "top", align: "left", style: "body", scrim: "soft" },
  },
  { id: "clean", label: "Clean image", overlay: null },
];

function sameLayout(a: Omit<FrameOverlay, "text">, b: Omit<FrameOverlay, "text">): boolean {
  return (
    a.position === b.position && a.align === b.align && a.style === b.style && a.scrim === b.scrim
  );
}

/** The template every frame follows, or null when they differ (a custom layout). */
export function templateOf(frames: readonly AdapterFrame[]): FrameTemplate | null {
  if (frames.length === 0) return null;
  return (
    FRAME_TEMPLATES.find((template) =>
      frames.every((frame) =>
        template.overlay === null
          ? frame.overlay === null
          : frame.overlay !== null && sameLayout(frame.overlay, template.overlay),
      ),
    ) ?? null
  );
}

/**
 * The frames laid out by `template`: each keeps its words (or takes `textAt(position)` when it
 * had none), a clean template drops them.
 */
export function applyFrameTemplate(
  frames: readonly AdapterFrame[],
  template: FrameTemplate,
  textAt: (position: number) => string,
): AdapterFrame[] {
  return frames.map((frame) => {
    if (template.overlay === null) return { ...frame, overlay: null };
    const text = frame.overlay?.text || textAt(frame.position);
    return text
      ? { ...frame, overlay: { ...template.overlay, text } }
      : { ...frame, overlay: null };
  });
}

/** The frames with the one at `from` moved to `to`, positions renumbered in order. */
export function moveFrame(
  frames: readonly AdapterFrame[],
  from: number,
  to: number,
): AdapterFrame[] {
  return moved(frames, from, to).map((frame, position) => ({ ...frame, position }));
}

export interface MovedSlide {
  copy: CopywriterOutput;
  /** At each new position, the slide's index before the move (what the takes are re-indexed by). */
  order: number[];
}

/** The slide at `from` moved to `to`, slides re-indexed to their positions. */
export function moveSlide(copy: CopywriterOutput, from: number, to: number): MovedSlide {
  const { slides } = copy;
  if (!slides || from === to || !slides[from] || !slides[to]) {
    return { copy, order: slides ? slides.map((slide) => slide.index) : [] };
  }
  const next = moved(slides, from, to);
  return {
    copy: { ...copy, slides: next.map((slide, position) => ({ ...slide, index: position })) },
    order: next.map((slide) => slide.index),
  };
}

/** The words a photo post's frame at `position` would carry by default: the slide's headline, or the on-screen text. */
export function frameTextOf(
  copy: Pick<CopywriterOutput, "slides" | "onScreenText">,
  position: number,
): string {
  if (copy.slides) return copy.slides[position]?.headline ?? "";
  return copy.onScreenText ?? "";
}
