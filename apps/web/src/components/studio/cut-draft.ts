import { t } from "@/i18n";
import {
  COPY_SHAPE_BY_POST_TYPE,
  EMPTY_CUTAWAY,
  applyFrameTemplate,
  designBannedMatcher,
  designCopyOf,
  fitCardsToScene,
  frameTextOf,
  moveFrame,
  moveScene,
  moveSlide,
  newCardFor,
  retimeScene,
  syncSceneText,
  type AdapterFrame,
  type CaptionCard,
  type CaptionLine,
  type ClientDto,
  type CompositionSpec,
  type CopywriterOutput,
  type CutFramesRequest,
  type DesignEndCard,
  type DesignScene,
  type FrameOverlay,
  type FrameTemplate,
  type Issue,
  type MusicBedId,
  type Platform,
  type PostDto,
  type PostVariantDto,
  type SaveCutRequest,
  type Scene,
  type SceneCutaway,
  type Slide,
} from "@enmo/shared";
import { validateCompositionSpec } from "@/i18n/shared";
import { API_URL } from "@/lib/api";

/*
 * The Studio editor's draft (docs/ROADMAP_2026-10.md item 1): the words, a reel's composition spec
 * and a photo post's frame plan as the person has them now, every change a reducer action, the
 * live preview built from it (draftPostOf) and the request that saves it (cutRequestOf). Pure, so
 * it is unit-tested; the rules it checks as the person types are the API's own (@enmo/shared
 * design-rules), so what passes here is what the API stores.
 */

export const CENTRE_CROP = { focusX: 0.5, focusY: 0.5, zoom: 1 } as const;

export interface CutDraft {
  copy: CopywriterOutput;
  /** The reel's composition; null for a photo post. */
  spec: CompositionSpec | null;
  /** A photo post's frames per platform; null for a reel (its frames follow the design). */
  frames: Partial<Record<Platform, AdapterFrame[]>> | null;
  /** At each position, the scene's (or slide's) index in the saved post; null while nothing moved. */
  order: number[] | null;
  /** What the person calls this version; "" lets the API describe it. */
  note: string;
}

/** Why a post can't be edited in the Studio yet, or null when its draft can be made. */
export function whyNoDraft(post: Pick<PostDto, "type" | "copy" | "variants">): string | null {
  if (!post.copy) return t("The Copywriter hasn't drafted the words yet.");
  const video = COPY_SHAPE_BY_POST_TYPE[post.type] === "script";
  if (video && !post.copy.script) return t("The words have no script to design.");
  if (video && !post.variants.some((variant) => variant.design)) {
    return t("The Visual Director hasn't composed this reel yet; the editor opens once it has.");
  }
  if (!video && !post.variants.some((variant) => variant.frames.length > 0)) {
    return t("The Adapter hasn't cut this post yet; the editor opens once it has.");
  }
  return null;
}

function framesOf(variant: PostVariantDto): AdapterFrame[] | null {
  if (variant.frames.length === 0) return null;
  const frames: AdapterFrame[] = [];
  for (const frame of variant.frames) {
    if (!frame.sourceAssetId) return null;
    frames.push({
      position: frame.position,
      sourceAssetId: frame.sourceAssetId,
      crop: frame.crop ?? { ...CENTRE_CROP },
      overlay: frame.overlay,
    });
  }
  return frames.sort((a, b) => a.position - b.position);
}

/** The draft of the post as saved; null when whyNoDraft says why there is none. */
export function draftOf(post: PostDto): CutDraft | null {
  if (whyNoDraft(post) || !post.copy) return null;
  const video = COPY_SHAPE_BY_POST_TYPE[post.type] === "script";
  if (video) {
    const design = post.variants.find((variant) => variant.design)?.design ?? null;
    return { copy: post.copy, spec: design?.spec ?? null, frames: null, order: null, note: "" };
  }
  const frames: Partial<Record<Platform, AdapterFrame[]>> = {};
  for (const variant of post.variants) {
    const planned = framesOf(variant);
    if (planned) frames[variant.platform] = planned;
  }
  return { copy: post.copy, spec: null, frames, order: null, note: "" };
}

/* ─── Changes ───────────────────────────────────────────────────────────────────────────────── */

export type CutAction =
  | { type: "reset"; draft: CutDraft }
  | { type: "note"; note: string }
  | { type: "sceneLength"; position: number; durationSec: number }
  | { type: "moveScene"; from: number; to: number }
  | { type: "scene"; position: number; patch: Partial<Pick<DesignScene, "treatment" | "cutIn">> }
  | {
      type: "sceneText";
      position: number;
      patch: Partial<Pick<Scene, "voiceover" | "overlayText">>;
    }
  | {
      type: "card";
      position: number;
      cardIndex: number;
      patch: Partial<Omit<CaptionCard, "lines">>;
    }
  | {
      type: "cardLine";
      position: number;
      cardIndex: number;
      lineIndex: number;
      patch: Partial<CaptionLine>;
    }
  | { type: "addCard"; position: number }
  | { type: "removeCard"; position: number; cardIndex: number }
  | { type: "addLine"; position: number; cardIndex: number }
  | { type: "removeLine"; position: number; cardIndex: number; lineIndex: number }
  | { type: "cutaway"; position: number; cutaway: SceneCutaway }
  | { type: "music"; bed: MusicBedId }
  | { type: "endCard"; patch: Partial<DesignEndCard> }
  | { type: "notes"; notes: string }
  | {
      type: "frame";
      platform: Platform;
      position: number;
      patch: Partial<Omit<AdapterFrame, "position">>;
    }
  | {
      type: "frameOverlay";
      platform: Platform;
      position: number;
      patch: Partial<FrameOverlay> | null;
    }
  | { type: "template"; template: FrameTemplate }
  | { type: "moveSlide"; from: number; to: number }
  | { type: "slideText"; index: number; patch: Partial<Pick<Slide, "headline" | "body">> }
  | { type: "onScreenText"; text: string };

function withScene(
  spec: CompositionSpec,
  position: number,
  change: (entry: DesignScene) => DesignScene,
) {
  return {
    ...spec,
    scenes: spec.scenes.map((entry, index) => (index === position ? change(entry) : entry)),
  };
}

function withCard(
  spec: CompositionSpec,
  position: number,
  cardIndex: number,
  change: (card: CaptionCard) => CaptionCard,
) {
  return withScene(spec, position, (entry) => ({
    ...entry,
    cards: entry.cards.map((card, index) => (index === cardIndex ? change(card) : card)),
  }));
}

function withScriptScene(
  copy: CopywriterOutput,
  position: number,
  change: (scene: Scene) => Scene,
) {
  if (!copy.script) return copy;
  return {
    ...copy,
    script: {
      ...copy.script,
      scenes: copy.script.scenes.map((scene, index) =>
        index === position ? change(scene) : scene,
      ),
    },
  };
}

/** The copy with the scene's on-screen text carrying its cards' words (syncSceneText). */
function synced(copy: CopywriterOutput, spec: CompositionSpec, position: number): CopywriterOutput {
  const entry = spec.scenes[position];
  if (!copy.script || !entry) return copy;
  const context = { cta: copy.cta, hookText: copy.script.hookText };
  return withScriptScene(copy, position, (scene) => syncSceneText(scene, entry, context));
}

function composedOrder(previous: number[] | null, moved: readonly number[]): number[] {
  return moved.map((index) => previous?.[index] ?? index);
}

function eachPlatform(
  frames: Partial<Record<Platform, AdapterFrame[]>>,
  change: (list: AdapterFrame[], platform: Platform) => AdapterFrame[],
): Partial<Record<Platform, AdapterFrame[]>> {
  const next: Partial<Record<Platform, AdapterFrame[]>> = {};
  for (const [platform, list] of Object.entries(frames) as [Platform, AdapterFrame[]][]) {
    next[platform] = change(list, platform);
  }
  return next;
}

export function cutReducer(draft: CutDraft, action: CutAction): CutDraft {
  switch (action.type) {
    case "reset":
      return action.draft;
    case "note":
      return { ...draft, note: action.note };
    case "sceneLength": {
      if (!draft.copy.script || !draft.spec) return draft;
      const script = retimeScene(draft.copy.script, action.position, action.durationSec);
      const scene = script.scenes[action.position];
      if (!scene) return draft;
      return {
        ...draft,
        copy: { ...draft.copy, script },
        spec: withScene(draft.spec, action.position, (entry) =>
          fitCardsToScene(entry, scene.durationSec, action.position),
        ),
      };
    }
    case "moveScene": {
      if (!draft.spec) return draft;
      const moved = moveScene(draft.copy, draft.spec, action.from, action.to);
      if (moved.copy === draft.copy) return draft;
      return {
        ...draft,
        copy: moved.copy,
        spec: moved.spec,
        order: composedOrder(draft.order, moved.order),
      };
    }
    case "scene":
      if (!draft.spec) return draft;
      return {
        ...draft,
        spec: withScene(draft.spec, action.position, (entry) => ({ ...entry, ...action.patch })),
      };
    case "sceneText":
      return {
        ...draft,
        copy: withScriptScene(draft.copy, action.position, (scene) => ({
          ...scene,
          ...action.patch,
        })),
      };
    case "card":
      if (!draft.spec) return draft;
      return {
        ...draft,
        spec: withCard(draft.spec, action.position, action.cardIndex, (card) => ({
          ...card,
          ...action.patch,
        })),
      };
    case "cardLine": {
      if (!draft.spec) return draft;
      const spec = withCard(draft.spec, action.position, action.cardIndex, (card) => ({
        ...card,
        lines: card.lines.map((line, index) =>
          index === action.lineIndex ? { ...line, ...action.patch } : line,
        ),
      }));
      const copy =
        action.patch.text === undefined ? draft.copy : synced(draft.copy, spec, action.position);
      return { ...draft, spec, copy };
    }
    case "addCard": {
      if (!draft.spec) return draft;
      const scene = draft.copy.script?.scenes[action.position];
      const entry = draft.spec.scenes[action.position];
      if (!scene || !entry) return draft;
      const card = newCardFor(scene, entry, action.position);
      if (!card) return draft;
      return {
        ...draft,
        spec: withScene(draft.spec, action.position, (current) => ({
          ...current,
          cards: [...current.cards, card],
        })),
      };
    }
    case "removeCard":
      if (!draft.spec) return draft;
      return {
        ...draft,
        spec: withScene(draft.spec, action.position, (entry) => ({
          ...entry,
          cards: entry.cards.filter((_, index) => index !== action.cardIndex),
        })),
      };
    case "addLine":
      if (!draft.spec) return draft;
      return {
        ...draft,
        spec: withCard(draft.spec, action.position, action.cardIndex, (card) =>
          card.lines.length >= 2
            ? card
            : { ...card, lines: [...card.lines, { text: "", size: "large", emphasis: [] }] },
        ),
      };
    case "removeLine": {
      if (!draft.spec) return draft;
      const spec = withCard(draft.spec, action.position, action.cardIndex, (card) =>
        card.lines.length <= 1
          ? card
          : { ...card, lines: card.lines.filter((_, index) => index !== action.lineIndex) },
      );
      return { ...draft, spec, copy: synced(draft.copy, spec, action.position) };
    }
    case "cutaway":
      if (!draft.spec) return draft;
      return {
        ...draft,
        spec: withScene(draft.spec, action.position, (entry) => ({
          ...entry,
          cutaway: action.cutaway,
        })),
      };
    case "music":
      if (!draft.spec) return draft;
      return { ...draft, spec: { ...draft.spec, music: { bed: action.bed } } };
    case "endCard":
      if (!draft.spec) return draft;
      return {
        ...draft,
        spec: { ...draft.spec, endCard: { ...draft.spec.endCard, ...action.patch } },
      };
    case "notes":
      if (!draft.spec) return draft;
      return { ...draft, spec: { ...draft.spec, notes: action.notes } };
    case "frame": {
      const list = draft.frames?.[action.platform];
      if (!draft.frames || !list) return draft;
      return {
        ...draft,
        frames: {
          ...draft.frames,
          [action.platform]: list.map((frame) =>
            frame.position === action.position ? { ...frame, ...action.patch } : frame,
          ),
        },
      };
    }
    case "frameOverlay": {
      const list = draft.frames?.[action.platform];
      if (!draft.frames || !list) return draft;
      return {
        ...draft,
        frames: {
          ...draft.frames,
          [action.platform]: list.map((frame) => {
            if (frame.position !== action.position) return frame;
            if (action.patch === null) return { ...frame, overlay: null };
            const base: FrameOverlay = frame.overlay ?? {
              text: frameTextOf(draft.copy, frame.position),
              position: "bottom",
              align: "left",
              style: "headline",
              scrim: "soft",
            };
            return { ...frame, overlay: { ...base, ...action.patch } };
          }),
        },
      };
    }
    case "template":
      if (!draft.frames) return draft;
      return {
        ...draft,
        frames: eachPlatform(draft.frames, (list) =>
          applyFrameTemplate(list, action.template, (position) =>
            frameTextOf(draft.copy, position),
          ),
        ),
      };
    case "moveSlide": {
      if (!draft.frames) return draft;
      const moved = moveSlide(draft.copy, action.from, action.to);
      if (moved.copy === draft.copy) return draft;
      return {
        ...draft,
        copy: moved.copy,
        frames: eachPlatform(draft.frames, (list) => moveFrame(list, action.from, action.to)),
        order: composedOrder(draft.order, moved.order),
      };
    }
    case "slideText":
      if (!draft.copy.slides) return draft;
      return {
        ...draft,
        copy: {
          ...draft.copy,
          slides: draft.copy.slides.map((slide, index) =>
            index === action.index ? { ...slide, ...action.patch } : slide,
          ),
        },
      };
    case "onScreenText":
      return { ...draft, copy: { ...draft.copy, onScreenText: action.text } };
  }
}

/* ─── What the draft is ─────────────────────────────────────────────────────────────────────── */

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : item,
  );
}

/** Whether the draft differs from what the post shows. */
export function isDirty(draft: CutDraft, saved: CutDraft): boolean {
  return (
    canonical(draft.copy) !== canonical(saved.copy) ||
    canonical(draft.spec) !== canonical(saved.spec) ||
    canonical(draft.frames) !== canonical(saved.frames) ||
    draft.order !== null
  );
}

/** The rules the API will hold the draft to, as the person types: [] when it will save. */
export function draftIssues(
  draft: CutDraft,
  client: Pick<ClientDto, "bannedWords" | "visualStyle"> | undefined,
): Issue[] {
  if (!draft.spec) return [];
  const copy = designCopyOf(draft.copy);
  if (!copy) return [];
  const rules = designBannedMatcher({
    bannedWords: client?.bannedWords ?? [],
    avoid: client?.visualStyle.avoid ?? [],
  });
  return validateCompositionSpec(draft.spec, copy, rules);
}

/** The first message per path, so a control finds what is wrong with its own field. */
export function issuesByPath(issues: readonly Issue[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const issue of issues) if (!map.has(issue.path)) map.set(issue.path, issue.message);
  return map;
}

/** The message at `path`, or the first one under it (a card's lines, a cutaway's items). */
export function issueAt(map: ReadonlyMap<string, string>, path: string): string | null {
  const exact = map.get(path);
  if (exact) return exact;
  for (const [key, message] of map) {
    if (key.startsWith(`${path}.`) || key.startsWith(`${path}[`)) return message;
  }
  return null;
}

/** PUT /posts/:id/cut, from the draft. */
export function cutRequestOf(draft: CutDraft): SaveCutRequest {
  const frames: CutFramesRequest[] | null = draft.frames
    ? (Object.entries(draft.frames) as [Platform, AdapterFrame[]][]).map(([platform, list]) => ({
        platform,
        frames: list,
      }))
    : null;
  return {
    copy: draft.copy,
    design: draft.spec,
    frames,
    order: draft.order,
    note: draft.note.trim(),
  };
}

/** Where the Player loads a bed from: the saved design's copy when it is that bed, else the API. */
export function musicUrlFor(
  design: { spec: CompositionSpec; musicUrl: string | null },
  bed: MusicBedId,
): string | null {
  if (design.spec.music.bed === bed && design.musicUrl) return design.musicUrl;
  return `${API_URL}/v1/music-beds/${bed}`;
}

/**
 * The post as the draft would have it, for the live preview: the draft's words and timing, and
 * every designed variant playing the draft's spec with the bed it names.
 */
export function draftPostOf(post: PostDto, draft: CutDraft): PostDto {
  return {
    ...post,
    copy: draft.copy,
    variants: post.variants.map((variant) =>
      variant.design && draft.spec
        ? {
            ...variant,
            design: {
              ...variant.design,
              spec: draft.spec,
              musicUrl: musicUrlFor(variant.design, draft.spec.music.bed),
            },
          }
        : variant,
    ),
  };
}

/** The scene's cutaway with `kind`: items kept for a data scene, cleared for none. */
export function cutawayWithKind(cutaway: SceneCutaway, kind: SceneCutaway["kind"]): SceneCutaway {
  if (kind === "none") return { ...EMPTY_CUTAWAY };
  return {
    ...cutaway,
    kind,
    items: cutaway.items.length > 0 ? cutaway.items : [{ label: "", value: "" }],
  };
}
