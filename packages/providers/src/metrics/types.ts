import type { MetricsSource, Platform, PostType } from "@enmo/shared";
import type { DecryptedAccount } from "../publish/types";

/*
 * Metrics pull-back (DESIGN §F "Metrics", Phase 6). tick.metrics finds published variants due a
 * checkpoint (24h, 72h and 168h after publishedAt; 20h for Instagram stories, which expire at 24h)
 * and asks the platform's MetricsProvider for their numbers, normalised so scoring never needs to
 * know where they came from. Dry-run posts, and posts without an account or app credentials, are
 * measured by SyntheticMetrics, whose known bias is what lets the learning loop be proven.
 */

/** One capture to take, from the variant's PublishJob, post and client. */
export interface MetricsRequest {
  /** PostVariant.id (SyntheticMetrics seeds from it). */
  variantId: string;
  clientId: string;
  platform: Platform;
  postType: PostType;
  /** The platform's media id (PublishJob.externalId). */
  externalId: string;
  publishedAt: Date;
  /** The checkpoint being captured, in hours after publishing. */
  ageHours: number;
  /**
   * The client's IANA time zone and the copy's hook timing (script.hookTimestampSec, null for
   * posts without a script). Live providers ignore them; SyntheticMetrics simulates from them.
   */
  timezone: string;
  hookSec: number | null;
}

/** One capture; a count the platform doesn't report for this media is null. */
export interface NormalizedMetrics {
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  /** The account's followers at capture time: the last-resort denominator of the engagement rate. */
  followers: number | null;
  /** The platform's response as received (PerformanceMetric.raw). */
  raw: unknown;
}

/** What the baseline refresh asks a platform for: the account's own recent media. */
export interface AccountHistoryRequest {
  clientId: string;
  platform: Platform;
  timezone: string;
  /** The trailing window, ending at `until` (BASELINE_WINDOW_DAYS). */
  windowDays: number;
  until: Date;
}

/** The account's mean engagement rate over its recent media (baseline source platform_history). */
export interface AccountHistory {
  engagementRate: number;
  sampleSize: number;
  windowDays: number;
}

export interface MetricsProvider {
  readonly source: MetricsSource;
  /**
   * The media's metrics at `request.ageHours` after publishing. `account` is null for dry-run
   * targets. Throws when the platform can't answer; the tick retries the checkpoint later.
   */
  fetch(request: MetricsRequest, account: DecryptedAccount | null): Promise<NormalizedMetrics>;
  /**
   * The account's own trailing engagement rate, when the platform exposes its media history;
   * null when it doesn't (the baseline then falls back to ENMO's history or the benchmark).
   */
  accountHistory(
    request: AccountHistoryRequest,
    account: DecryptedAccount | null,
  ): Promise<AccountHistory | null>;
}
