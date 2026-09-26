import type { Deps } from "../deps";

/*
 * tick.tokens' TikTok part (DESIGN §F "TikTok OAuth"). Owned by Phase 5 U1; Step A left the final
 * signature and its call from the tick (jobs/processors/tick-tokens.ts), next to the Meta check.
 *
 * TikTok access tokens last 24 hours and refresh tokens 365 days (TIKTOK_TOKEN_RULES): each ACTIVE
 * TikTok account whose access token is due (tiktokTokenDueForRefresh: within 2 hours of expiry, or
 * past it while the refresh token still holds) is refreshed through deps.oauth.tiktok.refresh and
 * its new tokens stored encrypted; a refresh token that lapsed or that TikTok refuses marks the
 * account EXPIRED or REVOKED with a `token_expiring` alert, as does a refresh token about to lapse
 * (reconnect before then). Without a TikTok app configured nothing is refreshed.
 */

export interface TikTokTokenReport {
  /** Accounts whose tokens were refreshed. */
  refreshed: number;
  /** Accounts that left ACTIVE. */
  deactivated: number;
  /** ACTIVE accounts that got a warning. */
  warned: number;
  /** Accounts left for the next tick (TikTok unreachable). */
  skipped: number;
}

export function refreshTikTokTokens(_deps: Deps): Promise<TikTokTokenReport> {
  return Promise.resolve({ refreshed: 0, deactivated: 0, warned: 0, skipped: 0 });
}
