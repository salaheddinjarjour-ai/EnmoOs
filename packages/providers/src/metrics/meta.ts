import type { MetaConfig } from "../meta/config";
import type { MetaPlatform } from "../publish/meta";
import type { DecryptedAccount } from "../publish/types";
import type {
  AccountHistory,
  AccountHistoryRequest,
  MetricsProvider,
  MetricsRequest,
  NormalizedMetrics,
} from "./types";

/*
 * MetaMetrics (DESIGN §F "Metrics"): Instagram media insights
 * (GET /{media}/insights?metric=views,reach,likes,comments,shares,saved,total_interactions; stories
 * reach,replies,navigation,total_interactions, captured once at 20h) and Facebook post and reel
 * insights plus reactions, comments and shares, through the injected fetch against
 * MetaConfig.graphBaseUrl with the account's token.
 *
 * Phase 6 Step A contract only: Phase 6 unit U1 implements fetch and accountHistory. Until then a
 * live job's capture fails and tick.metrics retries it on its next pass.
 */

export interface MetaMetricsOptions extends MetaConfig {
  platform: MetaPlatform;
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
}

export class MetaMetrics implements MetricsProvider {
  readonly source = "meta" as const;
  readonly options: MetaMetricsOptions;

  constructor(options: MetaMetricsOptions) {
    this.options = options;
  }

  fetch(request: MetricsRequest, _account: DecryptedAccount | null): Promise<NormalizedMetrics> {
    const error = new Error(
      `MetaMetrics.fetch (${request.platform} ${request.externalId}) is not implemented yet (Phase 6 U1).`,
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
