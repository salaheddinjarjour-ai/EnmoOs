import type { Platform } from "@enmo/shared";
import { metaConfigured, type MetaConfig } from "../meta/config";
import { tiktokConfigured, type TikTokConfig } from "../tiktok/config";
import { MetaMetrics } from "./meta";
import { SyntheticMetrics } from "./synthetic";
import { TikTokMetrics } from "./tiktok";
import type { MetricsProvider } from "./types";

export { MetricsError, isMetricsError, type MetricsErrorCode } from "./errors";
export { HISTORY_MEDIA_MAX } from "./live";
export {
  FB_POST_FIELDS,
  FB_POST_METRICS,
  FB_REEL_METRICS,
  IG_MEDIA_METRICS,
  IG_STORY_METRICS,
  MetaMetrics,
  metaMetricsRead,
  toMetaMetricsError,
  type MetaMetricsOptions,
  type MetaMetricsRead,
} from "./meta";
export {
  SYNTHETIC_BIAS,
  SyntheticMetrics,
  syntheticCapture,
  syntheticFactors,
  syntheticOrganicRate,
  type SyntheticFactors,
} from "./synthetic";
export {
  TIKTOK_VIDEO_FIELDS,
  TIKTOK_VIDEO_LIST_MAX_COUNT,
  TIKTOK_VIDEO_LIST_PATH,
  TIKTOK_VIDEO_QUERY_PATH,
  TikTokMetrics,
  toTikTokMetricsError,
  type TikTokMetricsOptions,
} from "./tiktok";

/** The platform app settings live metrics need (PublisherConfig satisfies it). */
export interface MetricsConfig {
  meta: MetaConfig;
  tiktok: TikTokConfig;
}

export interface MetricsDeps {
  /** HTTP for live providers; tests inject one aimed at a fake Graph or TikTok server. */
  fetch?: typeof globalThis.fetch;
}

/** What decides between measuring for real and simulating, from the variant's PublishJob. */
export interface MetricsTargetMode {
  /** PublishJob.dryRun: a dry-run post exists nowhere to be measured. */
  dryRun: boolean;
  /** Whether the job's SocialAccount is still there to read insights through. */
  hasAccount: boolean;
}

/** Whether the platform's app credentials are set, so its insights can be read at all. */
export function liveMetricsAvailable(platform: Platform, config: MetricsConfig): boolean {
  switch (platform) {
    case "INSTAGRAM":
    case "FACEBOOK":
      return metaConfigured(config.meta);
    case "TIKTOK":
      return tiktokConfigured(config.tiktok);
  }
}

/**
 * The MetricsProvider for one published variant: SyntheticMetrics whenever the job was a dry
 * run, has no account or its platform has no credentials; otherwise the platform's live provider.
 * A live job keeps being measured live whatever PUBLISH_MODE says now. No I/O, never throws.
 */
export function createMetricsProvider(
  platform: Platform,
  config: MetricsConfig,
  deps: MetricsDeps,
  target: MetricsTargetMode,
): MetricsProvider {
  if (target.dryRun || !target.hasAccount || !liveMetricsAvailable(platform, config)) {
    return new SyntheticMetrics();
  }
  const fetch = deps.fetch ?? globalThis.fetch;
  switch (platform) {
    case "INSTAGRAM":
    case "FACEBOOK":
      return new MetaMetrics({ ...config.meta, platform, fetch });
    case "TIKTOK":
      return new TikTokMetrics({ ...config.tiktok, fetch });
  }
}
