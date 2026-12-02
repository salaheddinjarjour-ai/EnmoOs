"use client";

import { t } from "@/i18n";
import { REEL_FPS } from "@enmo/motion/props";
import type { ClientDto, Platform, PostDto } from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import type { PlayerRef } from "@remotion/player";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { PLATFORM_DOT } from "@/components/clients/platforms";
import { PostPreview } from "@/components/post/PostPreview";
import { VariantPreview } from "@/components/post/VariantPreview";
import { aspectOf, pixelsOf, variantTabs } from "@/components/post/variants";
import { cx } from "@/components/ui/cx";
import { stillUrlOf } from "@/components/vault/media";
import { TakeImage } from "@/components/vault/TakeFrame";
import { CaptionOverlay } from "./CaptionOverlay";
import { draftPostOf, type CutAction, type CutDraft } from "./cut-draft";
import { LayoutPreview } from "./LayoutPreview";
import { placeKey, placeLabel, takeAt, type StudioPlace } from "./studio-model";
import { Timeline, type TimelineSelection } from "./Timeline";

/*
 * The Studio's canvas: the deliverable as one platform gets it, at that platform's native ratio
 * and as large as the window allows. With a draft (the editor), a reel plays the draft's
 * composition live in the Player, the picked card's words are edited over it, and the timeline
 * under it shows every scene and card and follows the playhead; a photo post shows the draft's
 * frame laid out before any render. Platform pills switch the cut. Under it, the places: one card
 * per scene, slide or image, with its current take and its words, plus the caption; the picked
 * one is what notes pin to and what the Shot, Design and Layout panels show.
 */

/** As tall as the window allows, minus the header, and never taller than a laptop screen. */
const STAGE_HEIGHT = "min(62vh, 42rem)";

export function StudioCanvas({
  post,
  draft,
  client,
  places,
  selected,
  card,
  editable,
  issues,
  seek,
  dispatch,
  onSelect,
  onCard,
}: {
  post: PostDto;
  draft: CutDraft | null;
  client: ClientDto | undefined;
  places: readonly StudioPlace[];
  selected: StudioPlace;
  /** The picked caption card of the picked scene, when one is. */
  card: number | null;
  editable: boolean;
  issues: ReadonlyMap<string, string>;
  /** A request to move the playhead (the panel picked a card): seconds, with a key that changes. */
  seek: { sec: number; key: number } | null;
  dispatch: (action: CutAction) => void;
  onSelect: (place: StudioPlace) => void;
  onCard: (cardIndex: number | null) => void;
}) {
  const shown = draft ? draftPostOf(post, draft) : post;
  const tabs = variantTabs(shown);
  const [platform, setPlatform] = useState<Platform | null>(tabs[0]?.platform ?? null);
  const tab = tabs.find((candidate) => candidate.platform === platform) ?? tabs[0];
  const player = useRef<PlayerRef | null>(null);
  const [frame, setFrame] = useState(0);
  const onPlayer = useCallback((handle: PlayerRef | null) => {
    player.current = handle;
  }, []);
  const onFrame = useCallback((at: number) => setFrame(at), []);
  const seekTo = useCallback((sec: number) => {
    player.current?.seekTo(Math.max(0, Math.round(sec * REEL_FPS)));
  }, []);
  useEffect(() => {
    if (seek) seekTo(seek.sec);
  }, [seek, seekTo]);

  const script = shown.copy?.script ?? null;
  const spec = draft?.spec ?? null;
  const reel = script !== null && spec !== null;
  const scene = selected.kind === "scene" ? selected.index : null;
  const selection: TimelineSelection = { scene, card: scene === null ? null : card };
  const pickedCard =
    scene !== null && card !== null ? (spec?.scenes[scene]?.cards[card] ?? null) : null;
  const pixels = tab?.format ? pixelsOf(tab.format) : null;
  const stage: CSSProperties | undefined = pixels
    ? {
        aspectRatio: `${pixels.width} / ${pixels.height}`,
        width: `min(100%, calc(${STAGE_HEIGHT} * ${pixels.width} / ${pixels.height}))`,
      }
    : undefined;
  const layoutFrame =
    draft?.frames && tab
      ? (draft.frames[tab.platform]?.find(
          (candidate) =>
            candidate.position ===
            (selected.kind === "slide" ? selected.index : selected.kind === "image" ? 0 : -1),
        ) ?? null)
      : null;

  return (
    <section aria-label={t("Canvas")} className="flex min-w-0 flex-col gap-4">
      {tabs.length > 1 ? (
        <div role="tablist" aria-label={t("Platforms")} className="flex flex-wrap gap-2">
          {tabs.map((candidate) => {
            const active = candidate.platform === tab?.platform;
            return (
              <button
                key={candidate.platform}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPlatform(candidate.platform)}
                className={cx(
                  "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-sm pointer-coarse:h-10 font-medium transition-colors duration-200 ease-enmo",
                  active
                    ? "border-line-strong bg-raised text-paper"
                    : "border-transparent text-steel hover:bg-raised hover:text-paper",
                )}
              >
                <span
                  aria-hidden
                  className={cx("size-1.5 rounded-full", PLATFORM_DOT[candidate.platform])}
                />
                {PLATFORM_LABEL[candidate.platform]}
                {candidate.format ? (
                  <span className="tabular-nums text-xs text-steel">
                    {aspectOf(candidate.format)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="flex min-h-[24rem] items-center justify-center rounded-2xl border border-line bg-void/60 p-4">
        {tab && layoutFrame && tab.format ? (
          <LayoutPreview
            frame={layoutFrame}
            format={tab.format}
            masters={post.currentAssets}
            visualStyle={client?.visualStyle}
            stageHeight={STAGE_HEIGHT}
            label={
              selected.kind === "slide"
                ? t("{platform} slide {index}, as laid out", {
                    platform: PLATFORM_LABEL[tab.platform],
                    index: selected.index + 1,
                  })
                : t("{platform} the image, as laid out", {
                    platform: PLATFORM_LABEL[tab.platform],
                  })
            }
          />
        ) : tab ? (
          <div className="relative shrink-0" style={stage}>
            <VariantPreview
              tab={tab}
              post={shown}
              visualStyle={client?.visualStyle}
              clientName={client?.name}
              stageHeight={STAGE_HEIGHT}
              live={reel}
              player={reel ? { onPlayer, onFrame } : undefined}
            />
            {editable && pickedCard && scene !== null && card !== null ? (
              <CaptionOverlay
                position={scene}
                cardIndex={card}
                card={pickedCard}
                issues={issues}
                dispatch={dispatch}
                onClose={() => onCard(null)}
              />
            ) : null}
          </div>
        ) : (
          <PostPreview post={shown} palette={client?.visualStyle.palette} />
        )}
      </div>

      {reel ? (
        <Timeline
          script={script}
          spec={spec}
          currentSec={frame / REEL_FPS}
          selection={selection}
          editable={editable}
          issues={issues}
          onSelect={(next) => {
            if (next.scene !== null) onSelect({ kind: "scene", index: next.scene });
            onCard(next.card);
          }}
          onSeek={seekTo}
          onSceneLength={(position, durationSec) =>
            dispatch({ type: "sceneLength", position, durationSec })
          }
        />
      ) : null}

      <PlacesRail post={shown} places={places} selected={selected} onSelect={onSelect} />
    </section>
  );
}

function PlacesRail({
  post,
  places,
  selected,
  onSelect,
}: {
  post: PostDto;
  places: readonly StudioPlace[];
  selected: StudioPlace;
  onSelect: (place: StudioPlace) => void;
}) {
  const scenes = post.copy?.script?.scenes ?? null;
  const slides = post.copy?.slides ?? null;
  return (
    <ol aria-label={t("Places")} className="flex gap-2 overflow-x-auto pb-1">
      {places.map((place) => {
        const take = takeAt(post.currentAssets, place);
        const still = take ? stillUrlOf(take) : null;
        const words =
          place.kind === "scene"
            ? scenes?.[place.index]?.overlayText || scenes?.[place.index]?.voiceover || null
            : place.kind === "slide"
              ? (slides?.[place.index]?.headline ?? null)
              : place.kind === "image"
                ? (post.copy?.onScreenText ?? null)
                : (post.copy?.caption ?? null);
        const seconds =
          place.kind === "scene" ? (scenes?.[place.index]?.durationSec ?? null) : null;
        const active = placeKey(place) === placeKey(selected);
        const wordsId = `studio-place-${placeKey(place)}-words`;
        return (
          <li key={placeKey(place)} className="flex w-32 shrink-0 flex-col gap-1">
            <button
              type="button"
              aria-pressed={active}
              aria-describedby={words ? wordsId : undefined}
              onClick={() => onSelect(place)}
              className={cx(
                "flex w-full flex-col gap-1.5 rounded-xl border p-2 text-start transition-colors duration-200 ease-enmo",
                active ? "border-enmo/70 bg-raised" : "border-line hover:border-paper/20",
              )}
            >
              <div className="relative aspect-[9/16] w-full overflow-hidden rounded-md bg-void">
                {still ? (
                  <TakeImage src={still} alt="" />
                ) : place.kind === "caption" ? (
                  // Drawn, not written: the button's text is its name.
                  <span
                    aria-hidden
                    className="absolute inset-0 grid place-items-center font-display text-2xl text-steel before:content-['Aa']"
                  />
                ) : (
                  <div aria-hidden className="shimmer absolute inset-0" />
                )}
              </div>
              <span className="text-xs font-medium text-paper">
                {placeLabel(place)}
                {seconds !== null ? (
                  <span className="tabular-nums text-steel">
                    {" · "}
                    {t("{seconds}s", { seconds })}
                  </span>
                ) : null}
              </span>
            </button>
            {words ? (
              <p
                id={wordsId}
                dir="auto"
                className="line-clamp-2 px-1 text-xs leading-snug text-steel"
              >
                {words}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
