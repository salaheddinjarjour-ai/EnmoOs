"use client";

import { t } from "@/i18n";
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
const EAGER_TILES = 16;

/*
 * Dense on purpose: the cells are tall (portrait takes), so eight across on a wide screen puts a
 * page of sixteen in two rows, which fits a laptop window under the toolbar without scrolling.
 */
export const GRID_CLASS = "grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8";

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
        <ul aria-label={t("Takes")} className={GRID_CLASS}>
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
            {t("Show more")}
          </Button>
        ) : assets.length > 0 ? (
          <p className="text-xs text-steel font-medium">
            {frames ? t("Every frame is here") : t("Every take is here")}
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
