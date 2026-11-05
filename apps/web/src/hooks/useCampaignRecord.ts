import { CampaignActivityResponse, CampaignResultsResponse } from "@enmo/shared";
import { useQuery } from "@tanstack/react-query";
import { api, apiPath } from "@/lib/api";
import { queryKeys } from "./query-keys";

/*
 * A campaign's record: what each agent produced (GET /campaigns/:id/results) and what happened,
 * oldest first (GET /campaigns/:id/activity). Both are read from rows the system stored as it
 * worked. They are not polled: the realtime events that move a campaign along (a task, a post, a
 * render, an approval, a plan) invalidate their shared root (lib/realtime-events).
 */

export function useCampaignResults(
  campaignId: string,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.campaigns.results(campaignId),
    queryFn: ({ signal }) =>
      api(apiPath("campaigns", campaignId, "results"), { schema: CampaignResultsResponse, signal }),
    enabled,
  });
}

export function useCampaignActivity(
  campaignId: string,
  { enabled = true }: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: queryKeys.campaigns.activity(campaignId),
    queryFn: ({ signal }) =>
      api(apiPath("campaigns", campaignId, "activity"), {
        schema: CampaignActivityResponse,
        signal,
      }),
    enabled,
  });
}
