import { refreshTikTokTokens } from "../../publishing/tiktok-tokens";
import { checkAccountTokens } from "../../publishing/tokens";
import type { JobProcessor } from "../types";

/**
 * tick.tokens, hourly (DESIGN §D, §F "Meta OAuth", "TikTok OAuth"): checks each ACTIVE Meta
 * account's token once a day (deps.oauth.meta.debugToken), records lastCheckedAt, marks invalid or
 * expired ones EXPIRED or REVOKED and raises a `token_expiring` alert for those and for tokens
 * about to lapse (publishing/tokens.ts); then refreshes TikTok access tokens within 2 hours of
 * expiry (publishing/tiktok-tokens.ts). A failure of one platform's part doesn't keep the other
 * from running; the tick still fails, so the error is logged.
 */
export const tickTokensProcessor: JobProcessor = async (_job, deps) => {
  const [meta, tiktok] = await Promise.allSettled([
    checkAccountTokens(deps),
    refreshTikTokTokens(deps),
  ]);
  if (meta.status === "rejected") throw meta.reason;
  if (tiktok.status === "rejected") throw tiktok.reason;
  return { meta: meta.value, tiktok: tiktok.value };
};
