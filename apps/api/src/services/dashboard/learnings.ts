import type { LearningListQuery, LearningListResponse } from "@enmo/shared";
import type { Deps } from "../../deps";
import type { ServiceUser } from "../actor";

/*
 * GET /v1/dashboard/learnings (DESIGN §G "LearningsFeed"; Phase 6 unit U3): the LearningLog feed,
 * newest first, keyset-paginated by id (`cursor`, `limit`): each learning's takeaway, claimed and
 * computed lift, evidence, applied flag with the campaign that applied it, and its report's week.
 *
 * Phase 6 Step A stub: the signature is final; until U3 fills it, an empty feed.
 */
export function listLearnings(
  _deps: Deps,
  _user: ServiceUser,
  _query: LearningListQuery,
): Promise<LearningListResponse> {
  return Promise.resolve({ items: [], nextCursor: null });
}
