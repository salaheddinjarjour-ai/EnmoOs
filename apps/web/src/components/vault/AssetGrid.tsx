"use client";

import type { AssetDto } from "@enmo/shared";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { AssetTile } from "./AssetTile";
import { FrameGroups } from "./FrameGroups";

/*
 * The Lab grid: uniform 4:5 cells, newest first; the Adapter's frames ("Variants") are grouped
 * under the master each was cut from (FrameGroups). The page stays as long as you made it: "Show
 * more" brings the next page.
 */

/** The first rows are above the fold: load their images right away. */
const EAGER_TILES = 10;

export const GRID_CLASS = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";

export function AssetGrid({
  assets,
  frames = false,
  hideCampaign = false,
  onOpen,
  hasNextPage,
  fetchingNextPage,
  onLoadMore,
}: {
  assets: readonly AssetDto[];
  /** The assets are platform frames: group them under their masters. */
  frames?: boolean;
  /** A campaign is already picked, so the tiles need not name it. */
  hideCampaign?: boolean;
  onOpen: (assetId: string) => void;
  hasNextPage: boolean;
  fetchingNextPage: boolean;
  onLoadMore: () => void;
}) {
  return (
    <div className="flex flex-col gap-8">
      {frames ? (
        <FrameGroups frames={assets} onOpen={onOpen} gridClassName={GRID_CLASS} />
      ) : (
        <ul aria-label="Takes" className={GRID_CLASS}>
          {assets.map((asset, index) => (
            <li key={asset.id}>
              <AssetTile
                asset={asset}
                hideCampaign={hideCampaign}
                onOpen={(opened) => onOpen(opened.id)}
                eager={index < EAGER_TILES}
              />
            </li>
          ))}
          {fetchingNextPage ? <LoadingTiles /> : null}
        </ul>
      )}
      {frames && fetchingNextPage ? (
        <ul aria-hidden className={GRID_CLASS}>
          <LoadingTiles />
        </ul>
      ) : null}
      <div className="flex min-h-10 items-center justify-center">
        {hasNextPage ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onLoadMore}
            loading={fetchingNextPage}
            className="text-xs font-medium"
          >
            Show more
          </Button>
        ) : assets.length > 0 ? (
          <p className="text-xs text-steel font-medium">
            {frames ? "Every frame is here" : "Every take is here"}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function LoadingTiles() {
  return Array.from({ length: 5 }, (_, index) => (
    <li key={`loading-${index}`} aria-hidden>
      <Skeleton className="aspect-[4/5] w-full rounded-2xl" />
    </li>
  ));
}
