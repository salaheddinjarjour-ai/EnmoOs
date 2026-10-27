"use client";

import { PLATFORM_LABEL, type ClientDto, type Platform, type PostDto } from "@enmo/shared";
import { useState } from "react";
import { PLATFORM_DOT } from "@/components/clients/platforms";
import { PostPreview } from "@/components/post/PostPreview";
import { VariantPreview } from "@/components/post/VariantPreview";
import { aspectOf, variantTabs } from "@/components/post/variants";
import { cx } from "@/components/ui/cx";
import { stillUrlOf } from "@/components/vault/media";
import { TakeImage } from "@/components/vault/TakeFrame";
import { placeKey, placeLabel, takeAt, type StudioPlace } from "./studio-model";

/*
 * The Studio's canvas: the deliverable as one platform gets it, at that platform's native ratio
 * and as large as the window allows (VariantPreview: the assembled video, or the reel played live,
 * or the frames). Platform pills switch the cut. Under it, the places: one card per scene, slide
 * or image, with its current take and its words, plus the caption; the picked one is what notes
 * pin to and what the Shot panel shows.
 */

/** As tall as the window allows, minus the header, and never taller than a laptop screen. */
const STAGE_HEIGHT = "min(70vh, 46rem)";

export function StudioCanvas({
  post,
  client,
  places,
  selected,
  onSelect,
}: {
  post: PostDto;
  client: ClientDto | undefined;
  places: readonly StudioPlace[];
  selected: StudioPlace;
  onSelect: (place: StudioPlace) => void;
}) {
  const tabs = variantTabs(post);
  const [platform, setPlatform] = useState<Platform | null>(tabs[0]?.platform ?? null);
  const tab = tabs.find((candidate) => candidate.platform === platform) ?? tabs[0];

  return (
    <section aria-label="Canvas" className="flex min-w-0 flex-col gap-4">
      {tabs.length > 1 ? (
        <div role="tablist" aria-label="Platforms" className="flex flex-wrap gap-2">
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
                  "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors duration-200 ease-enmo",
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

      <div className="flex min-h-[28rem] items-center justify-center rounded-2xl border border-line bg-void/60 p-4">
        {tab ? (
          <VariantPreview
            tab={tab}
            post={post}
            visualStyle={client?.visualStyle}
            clientName={client?.name}
            stageHeight={STAGE_HEIGHT}
          />
        ) : (
          <PostPreview post={post} palette={client?.visualStyle.palette} />
        )}
      </div>

      <PlacesRail post={post} places={places} selected={selected} onSelect={onSelect} />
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
    <ol aria-label="Places" className="flex gap-2 overflow-x-auto pb-1">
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
        return (
          <li key={placeKey(place)} className="shrink-0">
            <button
              type="button"
              aria-pressed={active}
              aria-label={placeLabel(place)}
              onClick={() => onSelect(place)}
              className={cx(
                "flex w-32 flex-col gap-1.5 rounded-xl border p-2 text-left transition-colors duration-200 ease-enmo",
                active ? "border-enmo/70 bg-raised" : "border-line hover:border-paper/20",
              )}
            >
              <div className="relative aspect-[9/16] w-full overflow-hidden rounded-md bg-void">
                {still ? (
                  <TakeImage src={still} alt="" />
                ) : place.kind === "caption" ? (
                  <span
                    aria-hidden
                    className="absolute inset-0 grid place-items-center font-display text-2xl text-steel"
                  >
                    Aa
                  </span>
                ) : (
                  <div aria-hidden className="shimmer absolute inset-0" />
                )}
              </div>
              <span className="text-xs font-medium text-paper">
                {placeLabel(place)}
                {seconds !== null ? (
                  <span className="ml-1 tabular-nums text-steel">{seconds}s</span>
                ) : null}
              </span>
              {words ? (
                <span className="line-clamp-2 text-xs leading-snug text-steel">{words}</span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
