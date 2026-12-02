"use client";

import { t, tMessage } from "@/i18n";
import { PROVIDER_USAGE_DEFAULT_DAYS } from "@enmo/shared";
import { PROVIDER_AREA_LABEL } from "@/i18n/shared";
import { SkeletonText } from "@/components/ui/Skeleton";
import { useProviderUsage } from "@/hooks/useProviderUsage";
import { costLabel, countsLine, usageNote } from "./usage-model";

/*
 * Usage over the last 30 days (Phase 2, unit I): what each provider was used for, and a
 * list-price estimate where the system knows a price. It is ENMO OS's own count, not the
 * provider's bill, and says so; work done by a stand-in is marked as a test and billed nothing.
 */

export function ProviderUsageCard() {
  const usage = useProviderUsage();

  return (
    <section
      aria-labelledby="provider-usage"
      className="card-shadow flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h2
          id="provider-usage"
          className="font-display text-[15px] font-semibold tracking-tight text-paper"
        >
          {t("Usage")}
        </h2>
        <span className="text-xs text-steel">
          {t("Last {count} days", { count: PROVIDER_USAGE_DEFAULT_DAYS })}
        </span>
      </header>
      {usage.isPending ? (
        <SkeletonText lines={3} />
      ) : usage.isError ? (
        <p className="text-sm text-steel">{t("Usage couldn't be read. Refresh to try again.")}</p>
      ) : usage.data.lines.length === 0 ? (
        <p className="text-sm leading-relaxed text-steel">
          {t(
            "Nothing has run in this period. Agent runs, renders, transcripts and published posts are counted here as they happen.",
          )}
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {usage.data.lines.map((line) => {
              const cost = costLabel(line);
              return (
                <li key={`${line.area}-${line.provider}`} className="flex items-start gap-3">
                  <span
                    aria-hidden
                    className="grid size-8 flex-none place-items-center rounded-lg bg-raised text-xs font-semibold text-steel"
                  >
                    {/* The first letter says which is which; in Arabic, the one after "ال". */}
                    {PROVIDER_AREA_LABEL[line.area].replace(/^ال/, "").charAt(0)}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-paper">
                      {PROVIDER_AREA_LABEL[line.area]}
                      <span className="font-normal text-steel">{tMessage(line.provider)}</span>
                      {line.simulated ? (
                        <span className="rounded-full bg-amber-400/12 px-2 py-px text-[11px] font-medium text-amber-200">
                          {t("Test")}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-xs leading-snug text-steel">
                      {countsLine(line.counts)}
                    </span>
                  </span>
                  {cost ? (
                    <span
                      className="shrink-0 text-[13px] tabular-nums text-paper"
                      title={
                        line.simulated
                          ? t("What this would cost at list prices; a test run bills nothing")
                          : t("Estimate at list prices")
                      }
                    >
                      {line.simulated ? `(${cost})` : cost}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="border-t border-line pt-3 text-xs leading-snug text-steel">
            {usageNote(usage.data.lines)}
          </p>
        </>
      )}
    </section>
  );
}
