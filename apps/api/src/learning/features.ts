import type { AnalystPost } from "@enmo/shared";
import type { Deps } from "../deps";

/*
 * The weekly Analyst's feature table (DESIGN §F "Weekly Analyst" 3; Phase 6 unit U2): one
 * AnalystPost row per scored variant of the client published in the client-local week that starts
 * on `weekOf` (config.ANALYST_LOOKBACK_DAYS long), with the features a learning can be about:
 * hourBucket and dayOfWeek from localSlotOf(publishedAt, timezone), hookSec from the copy's
 * script.hookTimestampSec, Post.hookType and pillar, the script's scene count, the variant
 * caption's length and hashtag count, and the variant's score and engagement rate.
 *
 * Phase 6 Step A stub: the signature is final, U2 fills the body.
 */

export interface FeatureTableClient {
  id: string;
  /** Days, hours and weeks in the table are the client's local ones. */
  timezone: string;
}

/** The client's scored variants of the week starting `weekOf` (YYYY-MM-DD, a Monday). */
export function buildFeatureTable(
  _deps: Deps,
  client: FeatureTableClient,
  weekOf: string,
): Promise<AnalystPost[]> {
  return Promise.reject(
    new Error(
      `buildFeatureTable (client ${client.id}, week of ${weekOf}) is not implemented yet (Phase 6 U2)`,
    ),
  );
}
