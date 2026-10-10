import { PROVIDER_USAGE_DEFAULT_DAYS, ProviderUsageDto } from "@enmo/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/*
 * GET /provider-usage (Phase 2, unit I): what each provider was used for over the last `days`.
 * A slow-moving total, so it is read when Command Center opens and kept for a few minutes.
 */
export function useProviderUsage(days: number = PROVIDER_USAGE_DEFAULT_DAYS) {
  return useQuery({
    queryKey: ["provider-usage", days] as const,
    queryFn: ({ signal }) =>
      api("/provider-usage", { query: { days }, schema: ProviderUsageDto, signal }),
    staleTime: 5 * 60_000,
  });
}
