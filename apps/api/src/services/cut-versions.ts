import type { Prisma } from "@enmo/db";
import {
  PostVariantOverlay,
  VariantFrameParams,
  type AdapterFrame,
  type CompositionSpec,
  type CopywriterOutput,
  type CutVersionDto,
  type CutVersionText,
  type StoredCutVersion,
} from "@enmo/shared";
import { canonicalJson } from "../orchestrator/approval-round";

/*
 * The cut versions a variant keeps (PostVariantOverlay.history, docs/ROADMAP_2026-10.md item 1):
 * what a variant shows as a comparable state, how a version is listed for the Studio, and how a
 * save is described when the person wrote no note. Pure, so it is unit-tested.
 */

/** The part of a variant's state a version records and a restore puts back. */
export interface CutState {
  spec: CompositionSpec | null;
  frames: AdapterFrame[];
}

/** A frame row's plan as an AdapterFrame; null for a row whose params don't parse. */
export function frameOfRow(
  row: { position: number | null; params: Prisma.JsonValue },
  index: number,
): AdapterFrame | null {
  const parsed = VariantFrameParams.safeParse(row.params);
  if (!parsed.success) return null;
  const { sourceAssetId, crop, overlay } = parsed.data;
  return { position: row.position ?? index, sourceAssetId, crop, overlay };
}

/** The frames' plans in reading order, rows that don't parse left out. */
export function framesPlanOf(
  rows: readonly { position: number | null; params: Prisma.JsonValue }[],
): AdapterFrame[] {
  return rows.flatMap((row, index) => {
    const frame = frameOfRow(row, index);
    return frame ? [frame] : [];
  });
}

function sameJson(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** Whether two cuts are the same design and the same frames. */
export function sameCut(a: CutState, b: CutState): boolean {
  return sameJson(a.spec, b.spec) && sameJson(a.frames, b.frames);
}

/** The words a version keeps of a copy. */
export function cutTextOf(copy: CopywriterOutput): CutVersionText {
  return { script: copy.script, slides: copy.slides, onScreenText: copy.onScreenText };
}

/** The variant's recorded versions, newest first; the newest is `current` while the variant still shows it. */
export function cutVersionDtos(overlay: Prisma.JsonValue | null, shown: CutState): CutVersionDto[] {
  const parsed = PostVariantOverlay.safeParse(overlay ?? {});
  const history: StoredCutVersion[] = parsed.success ? parsed.data.history : [];
  return [...history].reverse().map((entry, index) => ({
    id: entry.id,
    version: entry.version,
    at: entry.at,
    by: entry.by,
    label: entry.label,
    source: entry.source,
    current: index === 0 && sameCut({ spec: entry.spec, frames: entry.frames }, shown),
  }));
}

interface Described {
  copy: CopywriterOutput;
  spec: CompositionSpec | null;
  frames: AdapterFrame[];
}

function sceneTimings(copy: CopywriterOutput): number[][] {
  return copy.script?.scenes.map((scene) => [scene.startSec, scene.durationSec]) ?? [];
}

function sceneWords(copy: CopywriterOutput): string[] {
  return copy.script?.scenes.map((scene) => `${scene.voiceover}\n${scene.overlayText}`) ?? [];
}

function cardTexts(spec: CompositionSpec | null): string[] {
  return (
    spec?.scenes.flatMap((scene) =>
      scene.cards.map((card) => card.lines.map((line) => line.text).join("\n")),
    ) ?? []
  );
}

function specWithoutCards(spec: CompositionSpec | null): unknown {
  return spec
    ? {
        ...spec,
        scenes: spec.scenes.map((scene) => ({
          ...scene,
          cards: scene.cards.map(({ lines, ...card }) => ({
            ...card,
            lines: lines.map(({ text: _text, ...line }) => line),
          })),
        })),
      }
    : null;
}

/**
 * What a save changed, in a few words for the Versions panel when the person wrote no note:
 * "Timing, captions", "Layout", "Words"; "Saved from the Studio" when nothing comparable moved.
 */
export function describeCutChange(before: Described, after: Described): string {
  const parts: string[] = [];
  if (!sameJson(sceneTimings(before.copy), sceneTimings(after.copy))) parts.push("timing");
  if (!sameJson(cardTexts(before.spec), cardTexts(after.spec))) parts.push("captions");
  if (!sameJson(specWithoutCards(before.spec), specWithoutCards(after.spec))) {
    parts.push("design");
  }
  if (!sameJson(before.frames, after.frames)) parts.push("layout");
  if (
    !sameJson(sceneWords(before.copy), sceneWords(after.copy)) ||
    !sameJson(before.copy.slides, after.copy.slides) ||
    before.copy.onScreenText !== after.copy.onScreenText ||
    before.copy.caption !== after.copy.caption ||
    before.copy.cta !== after.copy.cta
  ) {
    parts.push("words");
  }
  if (parts.length === 0) return "Saved from the Studio";
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
