import { refreshTikTokTokens } from "../../publishing/tiktok-tokens";
import { checkAccountTokens } from "../../publishing/tokens";
import type { JobProcessor } from "../types";

/**
 * tick.tokens, hourly (DESIGN §D, §F "Meta OAuth", "TikTok OAuth"): checks each ACTIVE Meta
 * account's token once a day (deps.oauth.meta.debugToken), records lastCheckedAt, marks invalid or
 * expired ones EXPIRED or REVOKED and raises a `token_expiring` alert for those and for tokens
 * about to lapse (publishing/tokens.ts); then refreshes TikTok access tokens within 2 hours of
 * expiry (publishing/tiktok-tokens.ts). A failure of one platform's part doesn't keep the other
 * from running; each failure is logged, and the tick still fails (with both errors when both
 * parts failed, so neither goes unseen while the other keeps failing).
 */
export const tickTokensProcessor: JobProcessor = async (_job, deps) => {
  const [meta, tiktok] = await Promise.allSettled([
    checkAccountTokens(deps),
    refreshTikTokTokens(deps),
  ]);
  if (meta.status === "fulfilled" && tiktok.status === "fulfilled") {
    return { meta: meta.value, tiktok: tiktok.value };
  }
  const failures: unknown[] = [];
  if (meta.status === "rejected") {
    deps.logger.error({ err: meta.reason }, "tick.tokens: checking the Meta tokens failed");
    failures.push(meta.reason);
  }
  if (tiktok.status === "rejected") {
    deps.logger.error({ err: tiktok.reason }, "tick.tokens: refreshing the TikTok tokens failed");
    failures.push(tiktok.reason);
  }
  throw failures.length > 1
    ? new AggregateError(failures, "tick.tokens: both the Meta and the TikTok part failed")
    : failures[0];
};
