import type { AccountBaseline } from "@enmo/db";
import type { Platform } from "@enmo/shared";
import type { Deps } from "../deps";

/*
 * Account baselines (DESIGN §F "Scoring"; Phase 6 unit U1): the engagement rate an ordinary post
 * of the client's account earns on a platform, averaged over the trailing
 * config.BASELINE_WINDOW_DAYS. chooseBaseline (@enmo/shared metrics.ts) picks the source: the
 * platform's own media history (MetricsProvider.accountHistory through deps.metricsProviders;
 * SyntheticMetrics reports the simulated account's organic rate, which keeps a dry-run client's
 * baseline steady from week to week), else ENMO's scored variants once there are enough, else the
 * default benchmark. Every refresh is stored as a new AccountBaseline row, so a variant's score
 * can always be traced to the baseline it was measured against.
 *
 * Phase 6 Step A stub: the signatures are final, U1 fills the bodies.
 */

/** Recomputes and stores the client's baseline on `platform`; returns the new row. */
export function refreshBaseline(
  _deps: Deps,
  clientId: string,
  platform: Platform,
): Promise<AccountBaseline> {
  return Promise.reject(
    new Error(`refreshBaseline (${clientId}, ${platform}) is not implemented yet (Phase 6 U1)`),
  );
}

/**
 * The baseline a score is measured against now: the newest stored row for the client and
 * platform, refreshed first when there is none or it is older than a day.
 */
export function currentBaseline(
  _deps: Deps,
  clientId: string,
  platform: Platform,
): Promise<AccountBaseline> {
  return Promise.reject(
    new Error(`currentBaseline (${clientId}, ${platform}) is not implemented yet (Phase 6 U1)`),
  );
}

/**
 * refreshBaseline for every platform the client has published on: the weekly Analyst's second
 * step (DESIGN §F "Weekly Analyst" 2). Returns the new rows, one per platform.
 */
export function refreshBaselines(_deps: Deps, clientId: string): Promise<AccountBaseline[]> {
  return Promise.reject(
    new Error(`refreshBaselines (client ${clientId}) is not implemented yet (Phase 6 U1)`),
  );
}
