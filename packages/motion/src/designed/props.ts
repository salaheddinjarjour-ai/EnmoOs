import {
  CompositionSpec,
  DESIGN_LIMITS,
  MUSIC_BEDS,
  type CaptionCard,
  type CardAnim,
  type CardPlacement,
  type CardPunch,
  type CaptionIcon,
  type EmphasisKind,
  type EmphasisTone,
  type LineSize,
  type MusicBed,
  type SceneCutIn,
  type StrokeTone,
} from "@enmo/shared";
import { z } from "zod";
import { REEL_FPS, REEL_HEIGHT, REEL_WIDTH } from "../constants";
import {
  MediaSrc,
  REEL_END_CARD_NAME_MAX,
  REEL_SCENES_MAX,
  ReelFonts,
  ReelPalette,
  ReelPropsError,
  ReelSceneKind,
  sceneFrames,
  type ReelClipInput,
} from "../props";
import { units } from "../talking-head/typing";

/*
 * The EnmoDesigned composition's input props (ADR-0005): the scenes' footage (as EnmoReel has it),
 * the Designer's CompositionSpec, the brand, the music bed's URL and the caption face's URL; and the
 * pure arithmetic the composition, the API's contact sheet and the web Player share: where each
 * scene, card, word and the end card sits in frames (designedTimeline, designedCaptions), which
 * frames make the review's contact sheet (designedSheetFrames) and how the music bed is back-timed
 * so its hit lands on the end card (designedMusic). No React here: `@enmo/motion/props` exports it
 * for the API's RemotionAssembler and the web's reel request.
 */

/** The composition's id in the Remotion bundle (Root.tsx registers it under this name). */
export const DESIGNED_COMPOSITION_ID = "EnmoDesigned";

/** The end card after the last scene: the hit, the name, the line, and the music's tail (3 s). */
export const DESIGNED_END_CARD_FRAMES = 90;
/** The music comes up over the first 0.8 s… */
export const DESIGNED_MUSIC_FADE_IN_FRAMES = 24;
/** …and whatever the tail has left fades to silence over the reel's last 0.7 s. */
export const DESIGNED_MUSIC_FADE_OUT_FRAMES = 20;
/** The poster frame when a reel has no card (0.5 s in, as EnmoReel's). */
export const DESIGNED_DEFAULT_POSTER_FRAME = 15;
/** A card's letters start this many frames after the card does (the card is sliding in). */
export const DESIGNED_TYPE_LEAD_FRAMES = 2;
/** A line that rises in whole does so over this many frames. */
export const DESIGNED_RISE_FRAMES = 6;
/** The end card is settled this many frames after the hit (name, lines and contact in place). */
export const DESIGNED_END_CARD_SETTLED_FRAMES = 36;

/**
 * Where a card's bottom edge sits, in pixels from the bottom of the 1920-tall frame. The platforms
 * cover the bottom 20% (REEL_SAFE_ZONE.bottom, 384 px): "lower" clears it by 136 px, so the words
 * end well above the caption strip; "middle" puts the card in the centre band; "upper" in the band
 * above the subject, where image models leave a wall or the sky. Its tallest card (two large lines
 * on a plate, about 270 px) still starts below the apps' top 12% (230 px).
 */
export const DESIGNED_CARD_BOTTOM: Readonly<Record<CardPlacement, number>> = {
  upper: 1360,
  middle: 840,
  lower: 520,
};

/** Caption type sizes on the 1080-wide reel. */
export const DESIGNED_LINE_SIZE: Readonly<Record<LineSize, number>> = {
  small: 56,
  medium: 76,
  large: 100,
};

/** How long each cut-in overlaps the scene before it (0: a hard cut, or a punch over the cut). */
export const DESIGNED_TRANSITION_FRAMES: Readonly<Record<SceneCutIn, number>> = {
  cut: 0,
  punch: 0,
  fade: 9,
  slideUp: 10,
  whipLeft: 8,
  whipRight: 8,
};

/* ─── Props ───────────────────────────────────────────────────────────────────────────────────── */

export const DesignedScene = z.object({
  /** The script scene it plays (Scene.index); scenes play in array order. */
  sceneIndex: z.int().nonnegative(),
  kind: ReelSceneKind,
  src: MediaSrc,
  durationInFrames: z.int().positive(),
  /** How many frames of footage a VIDEO has, when known: a shorter clip holds its last frame. */
  clipFrames: z.int().positive().nullable(),
});
export type DesignedScene = z.infer<typeof DesignedScene>;

export const DesignedProps = z.object({
  scenes: z.array(DesignedScene).min(1).max(REEL_SCENES_MAX),
  /** The Designer's composition: one entry per scene above, in the same order. */
  spec: CompositionSpec,
  palette: ReelPalette,
  fonts: ReelFonts,
  /** The client's name, for the end card's wordmark. */
  brandName: z.string().trim().min(1).max(REEL_END_CARD_NAME_MAX),
  /** Where the browser loads the music bed from; null renders silence. */
  musicSrc: MediaSrc.nullable(),
  /** The client's logo, for the end card (on a light plate); null sets the name as a wordmark. */
  logoSrc: MediaSrc.nullable().default(null),
  /**
   * Where the browser loads the caption face (Tajawal Black) from, when the composition has to
   * register it itself (the web Player); null when the bundle already carries it (a render).
   */
  captionFontUrl: MediaSrc.nullable(),
});
export type DesignedProps = z.infer<typeof DesignedProps>;

/** `props` as DesignedProps, or a ReelPropsError naming what is wrong. */
export function parseDesignedProps(props: unknown): DesignedProps {
  const parsed = DesignedProps.safeParse(props);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "props"}: ${issue.message}`);
  throw new ReelPropsError(`Invalid designed reel props: ${issues.join("; ")}`);
}

/** What toDesignedProps reads: the clips a reel request has, plus the spec and the sound. */
export interface DesignedRequest {
  /** In scene order; at least one, one per spec scene. */
  clips: readonly ReelClipInput[];
  spec: CompositionSpec;
  fonts: ReelFonts;
  palette: ReelPalette;
  brandName: string;
  musicSrc: string | null;
  captionFontUrl?: string | null;
  /** The client's logo (an https URL); absent or null sets the brand's name as the wordmark. */
  logoSrc?: string | null;
}

function isStill(clip: ReelClipInput): boolean {
  return clip.kind === "IMAGE" || (clip.mimeType?.startsWith("image/") ?? false);
}

function footageFrames(renderedSec: number | null | undefined, fps: number): number | null {
  if (renderedSec === null || renderedSec === undefined) return null;
  if (!Number.isFinite(renderedSec) || renderedSec <= 0) return null;
  return Math.max(1, Math.floor(renderedSec * fps + 1e-6));
}

/**
 * The EnmoDesigned props for `request`: one scene per clip in order, timed in frames (sceneFrames,
 * as EnmoReel times them), and the spec, which must have exactly one entry per clip's scene in the
 * same order (the Designer composed for these scenes; a reel re-cut to other scenes is designed
 * again first). Throws ReelPropsError for input that can't make a reel.
 */
export function toDesignedProps(request: DesignedRequest): DesignedProps {
  if (request.clips.length === 0) throw new ReelPropsError("A reel needs at least one clip");
  for (const clip of request.clips) {
    if (!Number.isFinite(clip.durationSec) || clip.durationSec <= 0) {
      throw new ReelPropsError(
        `The clip of scene ${clip.sceneIndex} has no length (${clip.durationSec}s)`,
      );
    }
  }
  const clipScenes = request.clips.map((clip) => clip.sceneIndex);
  const specScenes = request.spec.scenes.map((scene) => scene.sceneIndex);
  if (
    clipScenes.length !== specScenes.length ||
    clipScenes.some((index, position) => index !== specScenes[position])
  ) {
    throw new ReelPropsError(
      `The design is for scenes ${specScenes.join(", ")} but the reel has scenes ${clipScenes.join(", ")}`,
    );
  }
  const frames = sceneFrames(request.clips.map((clip) => clip.durationSec));
  const scenes = request.clips.map((clip, position) => {
    const still = isStill(clip);
    return {
      sceneIndex: clip.sceneIndex,
      kind: still ? ("IMAGE" as const) : ("VIDEO" as const),
      src: clip.src,
      durationInFrames: frames[position]!,
      clipFrames: still ? null : footageFrames(clip.renderedSec, REEL_FPS),
    };
  });
  const name = request.brandName.trim().slice(0, REEL_END_CARD_NAME_MAX).trim();
  return parseDesignedProps({
    scenes,
    spec: request.spec,
    palette: { ...request.palette },
    fonts: { display: request.fonts.display, body: request.fonts.body },
    brandName: name || "ENMO",
    musicSrc: request.musicSrc,
    captionFontUrl: request.captionFontUrl ?? null,
    logoSrc: request.logoSrc ?? null,
  });
}

/* ─── Timeline ────────────────────────────────────────────────────────────────────────────────── */

export interface DesignedSceneTiming {
  /** The scene's first frame on the reel. */
  from: number;
  durationInFrames: number;
  /** The scene's last frame plus one. */
  to: number;
  cutIn: SceneCutIn;
  /** How long it overlaps the scene before it while cutting in (0 for a cut or a punch). */
  transitionInFrames: number;
}

export interface DesignedTimeline {
  scenes: DesignedSceneTiming[];
  /** The end card: from the frame the music's hit lands on. */
  endCard: { from: number; durationInFrames: number };
  /** Where the music's final hit lands: the end card's first frame. */
  hitFrame: number;
  durationInFrames: number;
}

/**
 * Where everything sits: scenes start where the script starts them, back to back; a cut-in with
 * a transition overlaps the previous scene's tail (the incoming scene is drawn over it, so no
 * scene is shortened); the end card follows the last scene and the reel ends with it.
 */
export function designedTimeline(props: Pick<DesignedProps, "scenes" | "spec">): DesignedTimeline {
  let from = 0;
  const scenes = props.scenes.map((scene, position): DesignedSceneTiming => {
    const cutIn = position === 0 ? "cut" : (props.spec.scenes[position]?.cutIn ?? "cut");
    const timing: DesignedSceneTiming = {
      from,
      durationInFrames: scene.durationInFrames,
      to: from + scene.durationInFrames,
      cutIn,
      // Never longer than half the shorter neighbour, so a scene is never still coming in while
      // it is already going out.
      transitionInFrames:
        position === 0
          ? 0
          : Math.min(
              DESIGNED_TRANSITION_FRAMES[cutIn],
              Math.floor(scene.durationInFrames / 2),
              Math.floor(props.scenes[position - 1]!.durationInFrames / 2),
            ),
    };
    from += scene.durationInFrames;
    return timing;
  });
  return {
    scenes,
    endCard: { from, durationInFrames: DESIGNED_END_CARD_FRAMES },
    hitFrame: from,
    durationInFrames: from + DESIGNED_END_CARD_FRAMES,
  };
}

/* ─── Captions ────────────────────────────────────────────────────────────────────────────────── */

/** A caption word with the frames it is spoken over (the kinetic engine types it from `from`). */
export interface DesignedWord {
  text: string;
  from: number;
  to: number;
}

export interface DesignedLine {
  /** Indexes into DesignedCaptions.words, in reading order. */
  words: number[];
  size: number;
  anim: CardAnim;
}

export interface DesignedEmphasis {
  /** Index into DesignedCaptions.words. */
  word: number;
  kind: EmphasisKind;
  /** Letters before the kashida (stretch, icon). */
  split: number;
  icon: Exclude<CaptionIcon, "none"> | null;
  tone: EmphasisTone;
}

export interface DesignedStroke {
  kind: Exclude<CaptionCard["stroke"], "none">;
  /** The card line it is drawn around. */
  line: number;
  delay: number;
  tone: StrokeTone;
}

export interface DesignedCard {
  sceneIndex: number;
  /** The card's position among its scene's cards. */
  cardIndex: number;
  /** Absolute frames on the reel. */
  from: number;
  to: number;
  /** The frame the card's last letter has landed (its "settled" look). */
  typedAt: number;
  /** Distance of the card's bottom edge from the bottom of the frame, in pixels. */
  bottom: number;
  lines: DesignedLine[];
  deco: DesignedStroke[];
  plate: boolean;
  punch: CardPunch;
}

export interface DesignedCaptions {
  /** Every caption word of the reel, card after card. */
  words: DesignedWord[];
  cards: DesignedCard[];
  emphasis: DesignedEmphasis[];
}

function secondsToFrames(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}

/** The card's bounds on the reel: inside its scene, at least one frame long. */
function cardFrames(
  card: CaptionCard,
  scene: DesignedSceneTiming,
  fps: number,
): { from: number; to: number } {
  const from = Math.min(scene.to - 1, scene.from + secondsToFrames(card.startSec, fps));
  const to = Math.max(from + 1, Math.min(scene.to, scene.from + secondsToFrames(card.endSec, fps)));
  return { from, to };
}

/**
 * The spec's cards resolved to frames, as the kinetic captions draw them: each card's words typed
 * in order from its start (a letter a frame, a frame between words), a line that rises in whole
 * having every word start together, and the emphasis and strokes by word and line.
 */
export function designedCaptions(props: Pick<DesignedProps, "scenes" | "spec">): DesignedCaptions {
  const timeline = designedTimeline(props);
  const fps = REEL_FPS;
  const words: DesignedWord[] = [];
  const cards: DesignedCard[] = [];
  const emphasis: DesignedEmphasis[] = [];

  props.spec.scenes.forEach((scene, position) => {
    const timing = timeline.scenes[position];
    if (!timing) return;
    scene.cards.forEach((card, cardIndex) => {
      const { from, to } = cardFrames(card, timing, fps);
      let cursor = from + DESIGNED_TYPE_LEAD_FRAMES;
      let typedAt = cursor;
      const lines = card.lines.map((line): DesignedLine => {
        const texts = line.text.split(/\s+/).filter(Boolean);
        const base = words.length;
        if (card.anim === "rise") {
          const at = cursor;
          for (const text of texts) words.push({ text, from: at, to: at + DESIGNED_RISE_FRAMES });
          cursor = at + DESIGNED_RISE_FRAMES;
          typedAt = Math.max(typedAt, cursor);
        } else {
          for (const text of texts) {
            const length = units(text).length;
            words.push({ text, from: cursor, to: cursor + length + 1 });
            cursor += length + 1;
          }
          typedAt = Math.max(typedAt, cursor);
        }
        for (const mark of line.emphasis) {
          const text = texts[mark.wordIndex];
          if (text === undefined) continue;
          const length = [...text].length;
          emphasis.push({
            word: base + mark.wordIndex,
            kind: mark.kind,
            split:
              mark.kashidaSplit > 0 && mark.kashidaSplit < length
                ? mark.kashidaSplit
                : Math.max(1, Math.floor(length / 2)),
            icon: mark.kind === "icon" && mark.icon !== "none" ? mark.icon : null,
            tone: mark.tone,
          });
        }
        return {
          words: texts.map((_, index) => base + index),
          size: DESIGNED_LINE_SIZE[line.size],
          anim: card.anim,
        };
      });
      cards.push({
        sceneIndex: scene.sceneIndex,
        cardIndex,
        from,
        to,
        typedAt: Math.min(to - 1, typedAt),
        bottom: DESIGNED_CARD_BOTTOM[card.placement],
        lines,
        deco:
          card.stroke === "none"
            ? []
            : [{ kind: card.stroke, line: lines.length - 1, delay: 0, tone: card.strokeTone }],
        plate: card.plate,
        punch: card.punch,
      });
    });
  });
  return { words, cards, emphasis };
}

/* ─── Contact sheet ───────────────────────────────────────────────────────────────────────────── */

export interface DesignedSheetFrame {
  frame: number;
  sec: number;
  /** The script scene on screen; -1 on the end card. */
  sceneIndex: number;
  label: string;
}

/**
 * The frames the design review looks at: each card once its letters have landed, and the end card
 * once it has settled. More cards than `max` tiles are sampled evenly, the first card and the end
 * card always kept.
 */
export function designedSheetFrames(
  props: Pick<DesignedProps, "scenes" | "spec">,
  max: number = DESIGN_LIMITS.sheetTilesMax,
): DesignedSheetFrame[] {
  const timeline = designedTimeline(props);
  const captions = designedCaptions(props);
  const fps = REEL_FPS;
  const cardFramesList = captions.cards.map((card): DesignedSheetFrame => {
    const frame = Math.min(card.to - 1, card.typedAt + 2);
    const text = card.lines
      .map((line) => line.words.map((index) => captions.words[index]!.text).join(" "))
      .join(" / ");
    return {
      frame,
      sec: Math.round((frame / fps) * 100) / 100,
      sceneIndex: card.sceneIndex,
      label: `scene ${card.sceneIndex + 1}, card ${card.cardIndex + 1}: ${text}`,
    };
  });
  const endFrame = Math.min(
    timeline.durationInFrames - 1,
    timeline.hitFrame + DESIGNED_END_CARD_SETTLED_FRAMES,
  );
  const end: DesignedSheetFrame = {
    frame: endFrame,
    sec: Math.round((endFrame / fps) * 100) / 100,
    sceneIndex: -1,
    label: "end card",
  };
  const room = Math.max(1, max - 1);
  if (cardFramesList.length <= room) return [...cardFramesList, end];
  const picked: DesignedSheetFrame[] = [];
  for (let slot = 0; slot < room; slot += 1) {
    const index = Math.round((slot * (cardFramesList.length - 1)) / (room - 1));
    const candidate = cardFramesList[index]!;
    if (picked.at(-1) !== candidate) picked.push(candidate);
  }
  return [...picked, end];
}

/** The poster: the first card settled, or half a second in when the reel has no card. */
export function designedPosterFrame(props: Pick<DesignedProps, "scenes" | "spec">): number {
  const [first] = designedCaptions(props).cards;
  const timeline = designedTimeline(props);
  const frame = first ? Math.min(first.to - 1, first.typedAt + 2) : DESIGNED_DEFAULT_POSTER_FRAME;
  return Math.min(frame, timeline.durationInFrames - 1);
}

/* ─── Music ───────────────────────────────────────────────────────────────────────────────────── */

/** One stretch of the bed file playing on the reel. */
export interface MusicSegment {
  /** The reel frame it starts on. */
  from: number;
  durationInFrames: number;
  /** The frame of the file it starts from. */
  startFromFrames: number;
}

export interface MusicSchedule {
  bed: MusicBed;
  /** Where the bed's hit lands: the end card's first frame. */
  hitFrame: number;
  segments: MusicSegment[];
  /** The reel frame the fade to silence starts on. */
  fadeOutFrom: number;
}

/**
 * The bed back-timed to the reel: its riser bar ends on the end card's first frame (the hit), its
 * body loops backward from there to frame 0 (the first copy starting part-way through when the
 * reel is not a whole number of loops long), and its tail runs out under the end card, faded to
 * silence over the reel's last frames. A reel shorter than the riser bar plays the end of the
 * riser only. Null when the props carry no music.
 */
export function designedMusic(
  props: Pick<DesignedProps, "scenes" | "spec" | "musicSrc">,
): MusicSchedule | null {
  if (props.musicSrc === null) return null;
  const bed = MUSIC_BEDS[props.spec.music.bed];
  const fps = REEL_FPS;
  const timeline = designedTimeline(props);
  const bodyFrames = Math.max(1, Math.round(bed.bodySec * fps));
  const barFrames = Math.max(1, Math.round(bed.barSec * fps));
  const fileFrames = Math.round(bed.durationSec * fps);
  const { hitFrame, durationInFrames } = timeline;
  const segments: MusicSegment[] = [];
  const outroStart = hitFrame - barFrames;
  if (outroStart < 0) {
    segments.push({
      from: 0,
      durationInFrames: Math.min(durationInFrames, fileFrames - (bodyFrames - outroStart)),
      startFromFrames: bodyFrames - outroStart,
    });
  } else {
    let end = outroStart;
    while (end > 0) {
      const start = Math.max(0, end - bodyFrames);
      segments.unshift({
        from: start,
        durationInFrames: end - start,
        startFromFrames: bodyFrames - (end - start),
      });
      end = start;
    }
    segments.push({
      from: outroStart,
      durationInFrames: Math.min(fileFrames - bodyFrames, durationInFrames - outroStart),
      startFromFrames: bodyFrames,
    });
  }
  return {
    bed,
    hitFrame,
    segments,
    fadeOutFrom: Math.max(0, durationInFrames - DESIGNED_MUSIC_FADE_OUT_FRAMES),
  };
}

/** The music's volume at `frame`: up over the first frames, down to silence over the last. */
export function designedMusicVolume(frame: number, schedule: Pick<MusicSchedule, "fadeOutFrom">) {
  const fadeIn = Math.min(1, Math.max(0, frame / DESIGNED_MUSIC_FADE_IN_FRAMES));
  const fadeOut = Math.min(
    1,
    Math.max(0, 1 - (frame - schedule.fadeOutFrom) / DESIGNED_MUSIC_FADE_OUT_FRAMES),
  );
  return Math.min(fadeIn, fadeOut);
}

/* ─── Metadata ────────────────────────────────────────────────────────────────────────────────── */

export interface DesignedMetadata {
  durationInFrames: number;
  fps: number;
  width: number;
  height: number;
}

/** The composition's size, frame rate and length for `props` (calculateMetadata and the Player). */
export function designedMetadata(props: Pick<DesignedProps, "scenes" | "spec">): DesignedMetadata {
  return {
    durationInFrames: designedTimeline(props).durationInFrames,
    fps: REEL_FPS,
    width: REEL_WIDTH,
    height: REEL_HEIGHT,
  };
}

/** How long the designed reel runs, in seconds. */
export function designedDurationSec(props: Pick<DesignedProps, "scenes" | "spec">): number {
  return designedTimeline(props).durationInFrames / REEL_FPS;
}
