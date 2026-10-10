import type { ProviderUsageCount, ProviderUsageLine } from "@enmo/shared";

/*
 * Provider usage as Command Center words it (Phase 2, unit I). Pure, so it is unit-tested.
 */

const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "412 runs · 1.2M output tokens": the counts that aren't zero, the first three. */
export function countsLine(counts: readonly ProviderUsageCount[]): string {
  const shown = counts.filter((count) => count.value > 0).slice(0, 3);
  if (shown.length === 0) return "Nothing yet";
  return shown.map((count) => `${COMPACT.format(count.value)} ${count.label}`).join(" · ");
}

/** "$4.20", "under $0.01", or null where the system knows no price. */
export function costLabel(line: Pick<ProviderUsageLine, "estimatedUsd">): string | null {
  if (line.estimatedUsd === null) return null;
  if (line.estimatedUsd > 0 && line.estimatedUsd < 0.01) return "under $0.01";
  return USD.format(line.estimatedUsd);
}

/** The estimate of everything that has a price and was really billed (stand-ins bill nothing). */
export function billedEstimateUsd(lines: readonly ProviderUsageLine[]): number {
  return lines.reduce(
    (sum, line) => (line.simulated || line.estimatedUsd === null ? sum : sum + line.estimatedUsd),
    0,
  );
}
