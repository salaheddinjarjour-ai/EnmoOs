import { z } from "zod";
import { IsoDateTime } from "./common";

/*
 * What each provider was used for and what that probably cost (Phase 2, unit I). Counted from the
 * system's own records (agent runs, takes, transcripts, clips, publish jobs) at list prices: it is
 * ENMO OS's count, not the provider's bill, and a provider running as a stand-in bills nothing.
 */

export const PROVIDER_USAGE_DEFAULT_DAYS = 30;
export const PROVIDER_USAGE_MAX_DAYS = 90;

/** GET /v1/provider-usage */
export const ProviderUsageQuery = z.object({
  days: z.coerce
    .number()
    .int()
    .min(1)
    .max(PROVIDER_USAGE_MAX_DAYS)
    .default(PROVIDER_USAGE_DEFAULT_DAYS),
});
export type ProviderUsageQuery = z.infer<typeof ProviderUsageQuery>;

/** What the work was: the agents' model calls, rendered visuals, transcripts, clips, publishing. */
export const ProviderArea = z.enum(["agents", "visuals", "transcripts", "clips", "publishing"]);
export type ProviderArea = z.infer<typeof ProviderArea>;

export const PROVIDER_AREA_LABEL: Readonly<Record<ProviderArea, string>> = {
  agents: "Agents",
  visuals: "Visuals",
  transcripts: "Transcripts",
  clips: "Clips",
  publishing: "Publishing",
};

/** One counted thing: "runs" 412, "output tokens" 1 204 331, "seconds of video" 96. */
export const ProviderUsageCount = z.object({
  label: z.string(),
  value: z.number().nonnegative(),
});
export type ProviderUsageCount = z.infer<typeof ProviderUsageCount>;

export const ProviderUsageLine = z.object({
  area: ProviderArea,
  /** As recorded on the rows: a model id, "higgsfield", "mock", "live", "dry run". */
  provider: z.string(),
  /** A stand-in (the mock agents or visuals, a dry run): the work was simulated and nothing billed. */
  simulated: z.boolean(),
  counts: z.array(ProviderUsageCount),
  /** List-price estimate for the period; null where the system knows no price. */
  estimatedUsd: z.number().nonnegative().nullable(),
});
export type ProviderUsageLine = z.infer<typeof ProviderUsageLine>;

export const ProviderUsageDto = z.object({
  from: IsoDateTime,
  to: IsoDateTime,
  days: z.int().positive(),
  lines: z.array(ProviderUsageLine),
});
export type ProviderUsageDto = z.infer<typeof ProviderUsageDto>;
