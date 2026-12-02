import { intlLocale, t } from "@/i18n";
import type { ProviderUsageCount, ProviderUsageLine } from "@enmo/shared";

/*
 * Provider usage as Overview words it (Phase 2, unit I). Pure, so it is unit-tested.
 */

const COMPACT = new Intl.NumberFormat(intlLocale("en-US"), {
  notation: "compact",
  maximumFractionDigits: 1,
});
const USD = new Intl.NumberFormat(intlLocale("en-US"), {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** The plural nouns the API's count labels use, for the one place a count is exactly one. */
const SINGULAR: Readonly<Record<string, string>> = {
  runs: "run",
  tokens: "token",
  images: "image",
  videos: "video",
  seconds: "second",
  minutes: "minute",
  transcripts: "transcript",
  clips: "clip",
  posts: "post",
};

/** "1 transcript", not "1 transcripts". */
function labelFor(count: ProviderUsageCount): string {
  if (count.value !== 1) return count.label;
  return count.label
    .split(" ")
    .map((word) => SINGULAR[word] ?? word)
    .join(" ");
}

/** "412 runs · 1.2M output tokens": the counts that aren't zero, the first three. */
export function countsLine(counts: readonly ProviderUsageCount[]): string {
  const shown = counts.filter((count) => count.value > 0).slice(0, 3);
  if (shown.length === 0) return t("Nothing yet");
  return shown.map((count) => `${COMPACT.format(count.value)} ${labelFor(count)}`).join(" · ");
}

/** "$4.20", "under $0.01", or null where the system knows no price. */
export function costLabel(line: Pick<ProviderUsageLine, "estimatedUsd">): string | null {
  if (line.estimatedUsd === null) return null;
  if (line.estimatedUsd > 0 && line.estimatedUsd < 0.01) return t("under $0.01");
  return USD.format(line.estimatedUsd);
}

/** The estimate of everything that has a price and was really billed (stand-ins bill nothing). */
export function billedEstimateUsd(lines: readonly ProviderUsageLine[]): number {
  return lines.reduce(
    (sum, line) => (line.simulated || line.estimatedUsd === null ? sum : sum + line.estimatedUsd),
    0,
  );
}

/**
 * The note under the card. Lines marked Test show what they would have cost in brackets, so the
 * total says that test runs are left out; without it "$0.00" beside "($0.63)" reads as a mistake.
 */
export function usageNote(lines: readonly ProviderUsageLine[]): string {
  const tests = lines.some((line) => line.simulated && line.estimatedUsd !== null)
    ? t(" Test runs, in brackets, bill nothing and are left out.")
    : "";
  return t(
    "About {format} billed for agent runs at list prices.{tests} This is ENMO OS's own count: renders, transcripts and anything a provider prices its own way show on that provider's invoice.",
    { format: USD.format(billedEstimateUsd(lines)), tests },
  );
}
