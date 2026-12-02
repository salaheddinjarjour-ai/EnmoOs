"use client";

import { rich, t } from "@/i18n";
import {
  SCENE_STEP_SEC,
  round2,
  sceneMaxSec,
  specTimeline,
  type CompositionSpec,
  type Script,
} from "@enmo/shared";
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { issueAt } from "./cut-draft";

/*
 * The strip under the canvas (docs/ROADMAP_2026-10.md item 1): one block per scene, as wide as
 * it is long, its caption cards inside it, the end card after the last, and a playhead that
 * follows the Player. A click seeks; the scene and card blocks pick what the Design panel and
 * the caption editor show; the cut point after a scene drags to make it longer or shorter (the
 * scenes after it move along), and the picked scene's length nudges by a tenth of a second.
 */

export interface TimelineSelection {
  /** The picked scene's position; null when none. */
  scene: number | null;
  /** The picked card within it; null when the scene as a whole. */
  card: number | null;
}

function seconds(value: number): string {
  return `${value.toFixed(1)} s`;
}

export function Timeline({
  script,
  spec,
  currentSec,
  selection,
  editable,
  issues,
  onSelect,
  onSeek,
  onSceneLength,
}: {
  script: Script;
  spec: CompositionSpec;
  currentSec: number;
  selection: TimelineSelection;
  editable: boolean;
  issues: ReadonlyMap<string, string>;
  onSelect: (selection: TimelineSelection) => void;
  onSeek: (seconds: number) => void;
  onSceneLength: (position: number, durationSec: number) => void;
}) {
  const timeline = specTimeline(script, spec);
  const total = Math.max(timeline.totalSec, 0.1);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ position: number; startX: number; startSec: number; width: number } | null>(
    null,
  );
  const pct = (value: number) => `${Math.max(0, Math.min(100, (value / total) * 100))}%`;
  const picked = selection.scene === null ? null : (script.scenes[selection.scene] ?? null);

  function seekAt(event: ReactPointerEvent<HTMLDivElement>) {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    onSeek(round2(((event.clientX - box.left) / box.width) * total));
  }

  function startDrag(position: number, event: ReactPointerEvent<HTMLButtonElement>) {
    const box = track.current?.getBoundingClientRect();
    const scene = script.scenes[position];
    if (!box || !scene) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      position,
      startX: event.clientX,
      startSec: scene.durationSec,
      width: box.width,
    };
  }

  function moveDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current) return;
    const deltaSec = ((event.clientX - current.startX) / current.width) * total;
    onSceneLength(current.position, round2(current.startSec + deltaSec));
  }

  function endDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (drag.current) event.currentTarget.releasePointerCapture(event.pointerId);
    drag.current = null;
  }

  return (
    <section aria-label={t("Timeline")} className="flex flex-col gap-2">
      <div
        ref={track}
        // A video's time runs left to right in Arabic too, as in every player.
        dir="ltr"
        className="relative h-20 w-full overflow-hidden rounded-xl border border-line bg-void/60"
        onPointerDown={seekAt}
      >
        {timeline.scenes.map((scene) => {
          const active = selection.scene === scene.position;
          const problem = issueAt(issues, `scenes[${scene.position}]`);
          const last = scene.position === timeline.scenes.length - 1;
          return (
            <div
              key={scene.position}
              className="absolute inset-y-0"
              style={{ left: pct(scene.startSec), width: pct(scene.durationSec) }}
            >
              <button
                type="button"
                aria-label={t("Scene {position}, {seconds}", {
                  position: scene.position + 1,
                  seconds: seconds(scene.durationSec),
                })}
                aria-pressed={active}
                title={problem ?? undefined}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => {
                  onSelect({ scene: scene.position, card: null });
                  onSeek(scene.startSec);
                }}
                className={cx(
                  "absolute inset-0 border-e border-line text-start transition-colors duration-200",
                  active ? "bg-enmo/15" : "hover:bg-paper/[0.04]",
                )}
              >
                <span
                  title={t("Scene {position}, {seconds}", {
                    position: scene.position + 1,
                    seconds: seconds(scene.durationSec),
                  })}
                  className="absolute top-1.5 end-2 start-2 flex items-center gap-1 overflow-hidden text-[11px] font-medium text-paper/85 whitespace-nowrap"
                >
                  <span className="truncate">
                    {scene.position + 1} · {seconds(scene.durationSec)}
                  </span>
                  {problem ? (
                    <span aria-hidden className="size-1.5 rounded-full bg-red-400" />
                  ) : null}
                </span>
              </button>
              {scene.cards.map((card) => {
                const cardActive = active && selection.card === card.cardIndex;
                const left = ((card.startSec - scene.startSec) / scene.durationSec) * 100;
                const width = ((card.endSec - card.startSec) / scene.durationSec) * 100;
                return (
                  <button
                    key={card.cardIndex}
                    type="button"
                    aria-label={t("Scene {position} card {cardIndex}: {card}", {
                      position: scene.position + 1,
                      cardIndex: card.cardIndex + 1,
                      card: card.text,
                    })}
                    aria-pressed={cardActive}
                    title={card.text}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => {
                      onSelect({ scene: scene.position, card: card.cardIndex });
                      onSeek(card.startSec);
                    }}
                    className={cx(
                      "absolute bottom-2 h-6 overflow-hidden rounded-md border px-1.5 text-start text-[11px] leading-6 text-ellipsis whitespace-nowrap transition-colors duration-200",
                      cardActive
                        ? "border-enmo bg-enmo text-on-enmo"
                        : "border-enmo/50 bg-enmo/20 text-paper/90 hover:bg-enmo/30",
                    )}
                    style={{ left: `${left}%`, width: `max(${width}%, 0.75rem)` }}
                  >
                    {card.text}
                  </button>
                );
              })}
              {editable && !last ? (
                <button
                  type="button"
                  aria-label={t("Drag to change the length of scene {position}", {
                    position: scene.position + 1,
                  })}
                  onPointerDown={(event) => startDrag(scene.position, event)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className="absolute inset-y-0 -end-1.5 z-10 w-3 cursor-col-resize touch-none hover:bg-enmo/40"
                />
              ) : null}
            </div>
          );
        })}
        <div
          aria-hidden
          className="absolute inset-y-0 bg-paper/[0.06]"
          style={{
            left: pct(timeline.endCard.startSec),
            width: pct(timeline.endCard.endSec - timeline.endCard.startSec),
          }}
        >
          <span
            title={t("End card")}
            className="absolute top-1.5 end-2 start-2 truncate text-[11px] font-medium text-steel"
          >
            {t("End card")}
          </span>
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-px bg-enmo shadow-[0_0_6px_rgb(0_0_0/0.6)]"
          style={{ left: pct(currentSec) }}
        />
      </div>

      {picked && selection.scene !== null ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-paper/90">
          <span className="font-medium">
            {rich("Scene {scene}", { scene: selection.scene + 1 })}
          </span>
          <span className="tabular-nums text-steel">{seconds(picked.durationSec)}</span>
          {editable ? (
            <>
              <Button
                size="sm"
                aria-label={t("Scene {scene} shorter", { scene: selection.scene + 1 })}
                onClick={() =>
                  onSceneLength(selection.scene!, round2(picked.durationSec - SCENE_STEP_SEC))
                }
              >
                −
              </Button>
              <Button
                size="sm"
                aria-label={t("Scene {scene} longer", { scene: selection.scene + 1 })}
                disabled={picked.durationSec >= sceneMaxSec(script, selection.scene)}
                onClick={() =>
                  onSceneLength(selection.scene!, round2(picked.durationSec + SCENE_STEP_SEC))
                }
              >
                +
              </Button>
              <label className="flex items-center gap-1.5 text-xs text-steel">
                <span>{t("Length")}</span>
                <input
                  type="number"
                  aria-label={t("Scene {scene} length in seconds", { scene: selection.scene + 1 })}
                  inputMode="decimal"
                  step={SCENE_STEP_SEC}
                  min={0.5}
                  max={sceneMaxSec(script, selection.scene)}
                  value={picked.durationSec}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value)) onSceneLength(selection.scene!, value);
                  }}
                  className="h-8 w-20 rounded-md border border-line bg-void px-2 text-sm tabular-nums text-paper"
                />
              </label>
            </>
          ) : null}
          {issueAt(issues, `scenes[${selection.scene}]`) ? (
            <span className="text-xs text-red-300">
              {issueAt(issues, `scenes[${selection.scene}]`)}
            </span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
