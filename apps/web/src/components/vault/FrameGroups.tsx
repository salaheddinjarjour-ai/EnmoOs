"use client";

import { richPlural, t } from "@/i18n";
import { ASPECT_RATIO_SIZE, MASTER_ASPECT_RATIO, type AssetDto } from "@enmo/shared";
import { Button } from "@/components/ui/Button";
import { usePostsById } from "@/hooks/usePosts";
import { AssetTile } from "./AssetTile";
import { TakeFrame } from "./TakeFrame";
import {
  frameLabel,
  framePlaceLabel,
  groupFramesByMaster,
  shotLabel,
  variantPlaces,
} from "./vault-model";

/*
 * The Vault's "Variants" view: the Adapter's platform frames, each group under the master take it
 * was cut from (the master's still, its shot, and a way to open it). A frame is named by where it
 * goes, "p2 · Instagram 4:5 · frame 2 · v1", read from its post's variants; until that post has
 * loaded, the frame's measured ratio stands in for the platform.
 */

/** The first frames are above the fold: load their images right away. */
const EAGER_FRAMES = 10;

export function FrameGroups({
  frames,
  onOpen,
  gridClassName,
}: {
  frames: readonly AssetDto[];
  onOpen: (assetId: string) => void;
  /** The Vault grid's columns, so frames line up with takes. */
  gridClassName: string;
}) {
  const posts = usePostsById(frames.flatMap((frame) => (frame.post ? [frame.post.id] : [])));
  const places = variantPlaces([...posts.values()]);
  // Newest first across the whole list, whichever group a frame lands in.
  const order = new Map(frames.map((frame, index) => [frame.id, index]));

  return (
    <div className="flex flex-col gap-10">
      {groupFramesByMaster(frames).map((group) => {
        const first = group.frames[0]!;
        const name = shotLabel(first);
        const post = first.post ? posts.get(first.post.id) : undefined;
        const master = post?.currentAssets.find((take) => take.id === group.masterId);
        return (
          <section
            key={group.masterId ?? "without-master"}
            aria-label={t("Cut from {name}", { name })}
            className="flex flex-col gap-4"
          >
            <header className="flex items-center gap-3 border-b border-line pb-3">
              {master ? (
                <TakeFrame
                  take={master}
                  size={ASPECT_RATIO_SIZE[MASTER_ASPECT_RATIO]}
                  alt=""
                  className="h-14 w-8 shrink-0"
                  frameClassName="rounded-sm"
                />
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate tabular-nums text-xs text-paper">
                  <bdi>{name}</bdi> <span className="text-steel">{t("· master")}</span>
                </span>
                <span className="truncate text-xs text-steel">
                  {richPlural(
                    group.frames.length,
                    { one: "{count} frame · {campaign}", other: "{count} frames · {campaign}" },
                    { campaign: first.campaign?.name ?? first.client.name },
                  )}
                </span>
              </div>
              {group.masterId ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("Open the master {name}", { name })}
                  onClick={() => onOpen(group.masterId!)}
                >
                  {t("Open master")}
                </Button>
              ) : null}
            </header>
            <ul aria-label={t("Frames cut from {name}", { name })} className={gridClassName}>
              {group.frames.map((frame) => {
                const place = frame.variantId ? (places.get(frame.variantId) ?? null) : null;
                return (
                  <li key={frame.id}>
                    <AssetTile
                      asset={frame}
                      label={frameLabel(frame, place)}
                      heading={framePlaceLabel(frame, place)}
                      onOpen={(asset) => onOpen(asset.id)}
                      eager={(order.get(frame.id) ?? EAGER_FRAMES) < EAGER_FRAMES}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
