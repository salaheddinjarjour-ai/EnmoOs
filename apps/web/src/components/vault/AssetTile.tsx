import { t } from "@/i18n";
import { MASTER_ASPECT_RATIO, aspectRatioFor, type AssetDto } from "@enmo/shared";
import { tileLine } from "@/components/lab/lab-model";
import { frameSizeOf, isStandInReady, takeMark } from "./media";
import { StandInChip, TakeStatusPill, VideoBadge } from "./TakeBadges";
import { TakeFrame } from "./TakeFrame";
import { shotLabel, takeLabel } from "./vault-model";

/*
 * One take in the Lab grid, kept to the picture, one line (the shot and the campaign it is for)
 * and one status chip. The prompt, provider, version and dates are in the drawer the tile opens.
 * Every cell is the same 4:5 stage, and the take sits in it at its own aspect ratio (a 9:16 master
 * reads tall; later adapted frames may be 4:5 or 1:1), so the grid stays even while the shapes
 * stay true. The whole tile opens the drawer. A take the test server drew says so on the tile: its
 * chip reads "Stand-in ready" (or, until it is ready, it wears "Stand-in" under its status), and it
 * never wears the play badge, which is for a clip that plays. "Placeholder", the longer word, is in
 * the drawer: it doesn't fit a tile this small.
 */

export function AssetTile({
  asset,
  label = takeLabel(asset),
  heading = shotLabel(asset),
  hideCampaign = false,
  onOpen,
  eager = false,
}: {
  asset: AssetDto;
  /** The tile's name; a take's "p3 · s2 · v2" unless the caller knows better (a frame's place). */
  label?: string;
  /** The line under the image: the take's shot, or where a frame goes. */
  heading?: string;
  /** A campaign is already picked, so the line need not name it. */
  hideCampaign?: boolean;
  onOpen: (asset: AssetDto) => void;
  eager?: boolean;
}) {
  const size = frameSizeOf(
    asset,
    asset.post ? aspectRatioFor(asset.post.type) : MASTER_ASPECT_RATIO,
  );
  const dimmed = asset.status === "REJECTED" || asset.status === "FAILED";
  const standIn = asset.provider === "mock";
  const mark = takeMark(asset, standIn);
  // "Stand-in ready" already says it; any other status needs the chip to.
  const unmarked = standIn && !isStandInReady(asset.status, standIn);

  return (
    <article
      aria-label={label}
      className="group relative flex flex-col gap-2 rounded-2xl border border-line bg-panel p-2 transition duration-250 ease-enmo hover:border-line-strong"
    >
      <TakeFrame
        take={asset}
        size={size}
        alt={asset.prompt}
        dimmed={dimmed}
        eager={eager}
        className="aspect-[4/5] w-full overflow-hidden rounded-xl bg-[radial-gradient(closest-side,var(--color-enmo-soft),transparent)]"
        frameClassName="rounded-lg"
      >
        <div className="pointer-events-none absolute inset-x-1.5 top-1.5 flex items-start justify-between gap-1.5">
          <TakeStatusPill status={asset.status} standIn={standIn} onMedia />
        </div>
        {mark === "video" || unmarked ? (
          <div className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-end">
            {mark === "video" ? (
              <VideoBadge durationSec={asset.durationSec} onMedia />
            ) : (
              <StandInChip onMedia />
            )}
          </div>
        ) : null}
      </TakeFrame>

      <p
        dir="auto"
        className="truncate px-1 pb-0.5 text-xs text-paper text-app-start"
        title={asset.prompt}
      >
        {tileLine(heading, asset.campaign?.name ?? asset.client.name, hideCampaign)}
      </p>

      {/* Stretched over the tile, so the whole tile opens the drawer without nesting controls. */}
      <button
        type="button"
        onClick={() => onOpen(asset)}
        aria-label={t("Open {label}", { label })}
        className="absolute inset-0 rounded-2xl focus-visible:outline-offset-2"
      />
    </article>
  );
}
