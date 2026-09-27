import type { Deps } from "../deps";

/*
 * Scoring (DESIGN §F "Scoring"; Phase 6 unit U1). A variant is scored from its 72h capture and
 * re-scored from its 168h one (an Instagram story from its one 20h capture: scoringAgesFor):
 * score = engagement rate / the client's current baseline on the platform (baseline.ts), stored on
 * the PostVariant (engagementRate, baselineRate, score, scoredAt). A post becomes SCORED once every
 * variant of it is scored (post-status.ts transitionPost), and the SlotScore of the variant's
 * client-local day and hour bucket (localSlotOf of its PublishJob.publishedAt) learns the score, so
 * the slot optimizer blends it into the next schedule.
 *
 * Phase 6 Step A stub: the signatures are final, U1 fills the bodies.
 */

/**
 * Scores one variant from its stored capture at `ageHours` (a scoringAgesFor age). Returns the
 * score, or null when that capture has no engagement rate to score. Safe to run twice: a re-run
 * rewrites the same score and counts toward its SlotScore once.
 */
export function scoreVariant(
  _deps: Deps,
  variantId: string,
  ageHours: number,
): Promise<number | null> {
  return Promise.reject(
    new Error(`scoreVariant (${variantId}, ${ageHours}h) is not implemented yet (Phase 6 U1)`),
  );
}

/**
 * Re-scores, from their latest scoring capture, the client's scored variants in the trailing
 * config.BASELINE_WINDOW_DAYS against the baselines refreshBaselines just stored: the weekly
 * Analyst's second step (DESIGN §F "Weekly Analyst" 2). Returns how many variants it scored.
 */
export function rescoreClient(_deps: Deps, clientId: string): Promise<number> {
  return Promise.reject(
    new Error(`rescoreClient (client ${clientId}) is not implemented yet (Phase 6 U1)`),
  );
}
