import { intlLocale, t, tPlural } from "@/i18n";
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

/** Each thing the API counts, by its label there: "412 runs", "1 transcript". */
const COUNT_LINE: Readonly<Record<string, (count: number, number: string) => string>> = {
  runs: (count, number) =>
    tPlural(count, { one: "{number} run", other: "{number} runs" }, { number }),
  "input tokens": (count, number) =>
    tPlural(count, { one: "{number} input token", other: "{number} input tokens" }, { number }),
  "output tokens": (count, number) =>
    tPlural(count, { one: "{number} output token", other: "{number} output tokens" }, { number }),
  "cached tokens read": (count, number) =>
    tPlural(
      count,
      { one: "{number} cached token read", other: "{number} cached tokens read" },
      { number },
    ),
  images: (count, number) =>
    tPlural(count, { one: "{number} image", other: "{number} images" }, { number }),
  videos: (count, number) =>
    tPlural(count, { one: "{number} video", other: "{number} videos" }, { number }),
  "seconds of video": (count, number) =>
    tPlural(
      count,
      { one: "{number} second of video", other: "{number} seconds of video" },
      { number },
    ),
  transcripts: (count, number) =>
    tPlural(count, { one: "{number} transcript", other: "{number} transcripts" }, { number }),
  "minutes of audio": (count, number) =>
    tPlural(
      count,
      { one: "{number} minute of audio", other: "{number} minutes of audio" },
      { number },
    ),
  "clips rendered": (count, number) =>
    tPlural(count, { one: "{number} clip rendered", other: "{number} clips rendered" }, { number }),
  "posts published": (count, number) =>
    tPlural(
      count,
      { one: "{number} post published", other: "{number} posts published" },
      { number },
    ),
};

function countLine({ label, value }: ProviderUsageCount): string {
  const number = COMPACT.format(value);
  return COUNT_LINE[label]?.(value, number) ?? `${number} ${label}`;
}

/** "412 runs · 1.2M output tokens": the counts that aren't zero, the first three. */
export function countsLine(counts: readonly ProviderUsageCount[]): string {
  const shown = counts.filter((count) => count.value > 0).slice(0, 3);
  if (shown.length === 0) return t("Nothing yet");
  return shown.map(countLine).join(" · ");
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
  return [
    t("About {amount} billed for agent runs at list prices.", {
      amount: USD.format(billedEstimateUsd(lines)),
    }),
    ...(lines.some((line) => line.simulated && line.estimatedUsd !== null)
      ? [t("Test runs, in brackets, bill nothing and are left out.")]
      : []),
    t(
      "This is ENMO OS's own count: renders, transcripts and anything a provider prices its own way show on that provider's invoice.",
    ),
  ].join(" ");
}
