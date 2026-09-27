import type { TikTokConfig } from "../tiktok/config";
import type { DecryptedAccount } from "../publish/types";
import type {
  AccountHistory,
  AccountHistoryRequest,
  MetricsProvider,
  MetricsRequest,
  NormalizedMetrics,
} from "./types";

/*
 * TikTokMetrics (DESIGN §F "Metrics"): POST /v2/video/query/?fields=id,view_count,like_count,
 * comment_count,share_count with {filters: {video_ids: [id]}}, through the injected fetch against
 * TikTokConfig.baseUrl with the account's (auto-refreshed) access token. TikTok reports no reach
 * or saves, so its engagement rate falls back to views.
 *
 * Phase 6 Step A contract only: Phase 6 unit U1 implements fetch and accountHistory. Until then a
 * live job's capture fails and tick.metrics retries it on its next pass.
 */

export interface TikTokMetricsOptions extends TikTokConfig {
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
}

export class TikTokMetrics implements MetricsProvider {
  readonly source = "tiktok" as const;
  readonly options: TikTokMetricsOptions;

  constructor(options: TikTokMetricsOptions) {
    this.options = options;
  }

  fetch(request: MetricsRequest, _account: DecryptedAccount | null): Promise<NormalizedMetrics> {
    const error = new Error(
      `TikTokMetrics.fetch (video ${request.externalId}) is not implemented yet (Phase 6 U1).`,
    );
    return Promise.reject(error);
  }

  accountHistory(
    _request: AccountHistoryRequest,
    _account: DecryptedAccount | null,
  ): Promise<AccountHistory | null> {
    return Promise.resolve(null);
  }
}
