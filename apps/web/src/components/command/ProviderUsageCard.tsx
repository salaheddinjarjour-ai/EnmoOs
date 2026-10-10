"use client";

import { PROVIDER_AREA_LABEL, PROVIDER_USAGE_DEFAULT_DAYS } from "@enmo/shared";
import { SkeletonText } from "@/components/ui/Skeleton";
import { useProviderUsage } from "@/hooks/useProviderUsage";
import { billedEstimateUsd, costLabel, countsLine } from "./usage-model";

/*
 * Usage over the last 30 days (Phase 2, unit I): what each provider was used for, and a
 * list-price estimate where the system knows a price. It is ENMO OS's own count, not the
 * provider's bill, and says so; work done by a stand-in is marked as a test and billed nothing.
 */

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function ProviderUsageCard() {
  const usage = useProviderUsage();

  return (
    <section
      aria-labelledby="provider-usage"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h2
          id="provider-usage"
          className="font-display text-base font-medium tracking-tight text-paper"
        >
          Usage
        </h2>
        <span className="text-xs text-steel">Last {PROVIDER_USAGE_DEFAULT_DAYS} days</span>
      </header>
      {usage.isPending ? (
        <SkeletonText lines={3} />
      ) : usage.isError ? (
        <p className="text-sm text-steel">Usage couldn&apos;t be read. Refresh to try again.</p>
      ) : usage.data.lines.length === 0 ? (
        <p className="text-sm leading-relaxed text-steel">
          Nothing has run in this period. Agent runs, renders, transcripts and published posts are
          counted here as they happen.
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {usage.data.lines.map((line) => {
              const cost = costLabel(line);
              return (
                <li
                  key={`${line.area}-${line.provider}`}
                  className="flex items-start justify-between gap-3"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-paper">
                      {PROVIDER_AREA_LABEL[line.area]}
                      <span className="font-normal text-steel">{line.provider}</span>
                      {line.simulated ? (
                        <span className="rounded-full bg-amber-400/12 px-2 py-px text-[11px] font-medium text-amber-300">
                          Test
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
                          ? "What this would cost at list prices; a test run bills nothing"
                          : "Estimate at list prices"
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
            About {USD.format(billedEstimateUsd(usage.data.lines))} billed for agent runs at list
            prices. This is ENMO OS&apos;s own count: renders, transcripts and anything a provider
            prices its own way show on that provider&apos;s invoice.
          </p>
        </>
      )}
    </section>
  );
}
