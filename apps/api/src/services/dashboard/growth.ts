import type { DashboardQuery, GrowthDto } from "@enmo/shared";
import type { Deps } from "../../deps";
import type { ServiceUser } from "../actor";

/*
 * GET /v1/dashboard/growth (DESIGN §F "Growth dashboard v1"; Phase 6 unit U3): the North Star
 * tiles. Brief→Live and Brief→Ready as medians over campaigns (median), the approval pass rate
 * (approvalPassRate), the last GROWTH_WEEKS client-local weeks of mean score against the baseline
 * (weekStartOf), the current baselines, and hours saved (hoursSaved, always labelled an estimate).
 *
 * Phase 6 Step A stub: the signature is final; until U3 fills it, nothing measured yet.
 */
export function getGrowth(
  _deps: Deps,
  _user: ServiceUser,
  _query: DashboardQuery,
): Promise<GrowthDto> {
  return Promise.resolve({
    briefToLiveMedianHours: null,
    briefToReadyMedianHours: null,
    campaignsLive: 0,
    campaignsReady: 0,
    approvalPassRate: null,
    approvedPosts: 0,
    weeklyScores: [],
    baselines: [],
    hoursSaved: { value: 0, isEstimate: true, perType: [] },
  });
}
