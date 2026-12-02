"use client";

import { rich, t, tPlural } from "@/i18n";
import type { AssetDto } from "@enmo/shared";
import { useEffect, useState } from "react";
import { cx } from "@/components/ui/cx";
import { useAssetList } from "@/hooks/useAssets";
import { shotLabel } from "@/components/vault/vault-model";
import { renderProgress } from "./lab-model";

/*
 * What is rendering right now for the picked client (UI revision R18): one row per take still
 * queued or rendering, with a progress bar and the time it probably has left. The list comes from
 * GET /assets?inFlight=true; realtime asset.updated refetches it, so a row leaves when its file
 * lands. The bar itself is an estimate from the typical render time for the kind.
 */

/** How often the bars and the "min left" labels move. */
const TICK_MS = 1000;

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

export function RenderingNow({
  clientId,
  onOpen,
}: {
  clientId: string | null;
  onOpen: (assetId: string) => void;
}) {
  const list = useAssetList({ inFlight: true, ...(clientId ? { clientId } : {}) });
  const takes: AssetDto[] = list.data?.pages.flatMap((page) => page.items) ?? [];
  const now = useNow(takes.length > 0);
  if (takes.length === 0) return null;

  return (
    <section
      aria-labelledby="lab-rendering"
      className="mb-8 rounded-2xl border border-line bg-panel"
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
        <h2 id="lab-rendering" className="text-sm font-medium text-paper">
          {t("Rendering now")}
        </h2>
        <span className="text-xs tabular-nums text-steel">
          {list.hasNextPage
            ? tPlural(takes.length, { one: "{count}+ take", other: "{count}+ takes" })
            : tPlural(takes.length, { one: "{count} take", other: "{count} takes" })}
        </span>
      </header>
      <ul className="divide-y divide-line">
        {takes.map((take) => {
          const progress = renderProgress(take, now);
          return (
            <li key={take.id}>
              <button
                type="button"
                onClick={() => onOpen(take.id)}
                className="flex w-full flex-col gap-2 px-4 py-3 text-start transition-colors hover:bg-paper/[0.03]"
              >
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 truncate text-[13px] text-paper">
                    <span className="tabular-nums">{shotLabel(take)}</span>
                    <span className="text-steel">
                      {" "}
                      {take.kind === "VIDEO"
                        ? rich("· v{version} · Video · {campaign}", {
                            version: take.version,
                            campaign: take.campaign?.name ?? take.client.name,
                          })
                        : rich("· v{version} · Image · {campaign}", {
                            version: take.version,
                            campaign: take.campaign?.name ?? take.client.name,
                          })}
                    </span>
                  </span>
                  <span
                    className={cx(
                      "text-xs tabular-nums",
                      progress.overdue ? "text-amber-400" : "text-steel",
                    )}
                  >
                    {progress.label}
                  </span>
                </span>
                <span
                  role="progressbar"
                  aria-label={t("{shot} v{version}", {
                    shot: shotLabel(take),
                    version: take.version,
                  })}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress.fraction * 100)}
                  aria-valuetext={`${progress.label}. ${progress.usual}.`}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-paper/[0.08]"
                >
                  <span
                    className={cx(
                      "block h-full rounded-full transition-[width] duration-1000 ease-linear",
                      progress.overdue ? "animate-pulse bg-amber-400" : "bg-enmo",
                    )}
                    style={{ width: `${progress.fraction * 100}%` }}
                  />
                </span>
                <span className="text-xs text-steel">{progress.usual}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
