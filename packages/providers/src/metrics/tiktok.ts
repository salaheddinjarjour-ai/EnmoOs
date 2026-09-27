import { z } from "zod";
import { engagementRate } from "@enmo/shared";
import {
  TikTokApiError,
  TikTokClient,
  TikTokTransportError,
  TIKTOK_DEFAULT_TIMEOUT_MS,
  isTikTokError,
} from "../publish/tiktok-client";
import type { DecryptedAccount } from "../publish/types";
import { tiktokUrl, type TikTokConfig } from "../tiktok/config";
import { MetricsError, type MetricsErrorCode } from "./errors";
import { HISTORY_MEDIA_MAX, accountOf, countOf, historyOf, historyWindow } from "./live";
import type {
  AccountHistory,
  AccountHistoryRequest,
  MetricsProvider,
  MetricsRequest,
  NormalizedMetrics,
} from "./types";

/*
 * TikTokMetrics (DESIGN §F "Metrics"): the Display API through the injected fetch against
 * TikTokConfig.baseUrl, with the account's access token (renewed by the caller when due):
 *   POST /v2/video/query/?fields=id,view_count,like_count,comment_count,share_count
 *        {filters: {video_ids: [id]}}
 * TikTok reports no reach or saves, so a capture's engagement rate falls back to views. Both
 * calls need the video.list scope. accountHistory() pages POST /v2/video/list/ (newest first,
 * cursor = the create time to continue before) for a platform_history baseline.
 */

export const TIKTOK_VIDEO_QUERY_PATH = "/v2/video/query/";
export const TIKTOK_VIDEO_LIST_PATH = "/v2/video/list/";
/** What a capture asks /v2/video/query/ for. */
export const TIKTOK_VIDEO_FIELDS = [
  "id",
  "view_count",
  "like_count",
  "comment_count",
  "share_count",
] as const;
/** /v2/video/list/'s page size ceiling. */
export const TIKTOK_VIDEO_LIST_MAX_COUNT = 20;
/** How many /v2/video/list/ pages one history read turns at most. */
const HISTORY_PAGES_MAX = 5;

export interface TikTokMetricsOptions extends TikTokConfig {
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
}

const Video = z.looseObject({
  // Ids past 2^53 arrive as strings (TikTokClient keeps their digits).
  id: z.union([z.string(), z.number()]).transform(String),
  create_time: z.number().optional(),
  view_count: z.unknown().optional(),
  like_count: z.unknown().optional(),
  comment_count: z.unknown().optional(),
  share_count: z.unknown().optional(),
});
type Video = z.output<typeof Video>;

const VideoPage = z.looseObject({
  videos: z.array(Video).optional(),
  cursor: z.number().optional(),
  has_more: z.boolean().optional(),
});

function normalize(video: Video): NormalizedMetrics {
  return {
    views: countOf(video.view_count),
    reach: null,
    likes: countOf(video.like_count),
    comments: countOf(video.comment_count),
    shares: countOf(video.share_count),
    saves: null,
    followers: null,
    raw: video,
  };
}

function apiErrorCode(error: TikTokApiError): MetricsErrorCode {
  switch (error.code) {
    case "access_token_invalid":
      return "AUTH";
    case "scope_not_authorized":
      return "PERMISSION";
    case "rate_limit_exceeded":
      return "RATE_LIMITED";
    case "internal_error":
      return "UNAVAILABLE";
  }
  if (error.status === 401) return "AUTH";
  if (error.status === 429) return "RATE_LIMITED";
  if (error.status >= 500) return "UNAVAILABLE";
  return "REJECTED";
}

function transportErrorCode(error: TikTokTransportError): MetricsErrorCode {
  const { status } = error;
  if (status === 401) return "AUTH";
  if (status === 429) return "RATE_LIMITED";
  if (status === null || status === 408 || status >= 500) return "UNAVAILABLE";
  return "REJECTED";
}

/** Any error from a TikTok read as a MetricsError; MetricsErrors pass through unchanged. */
export function toTikTokMetricsError(error: unknown): MetricsError {
  if (error instanceof MetricsError) return error;
  if (error instanceof TikTokApiError) {
    return new MetricsError(apiErrorCode(error), error.message, {
      status: error.status,
      cause: error,
    });
  }
  if (error instanceof TikTokTransportError) {
    return new MetricsError(transportErrorCode(error), error.message, {
      status: error.status,
      cause: error,
    });
  }
  // An unreadable 2xx: a read changes nothing, so it is simply tried again.
  const message = error instanceof Error ? error.message : String(error);
  return new MetricsError(
    "UNAVAILABLE",
    isTikTokError(error) ? message : `Reading TikTok metrics failed: ${message}`,
    { cause: error },
  );
}

export class TikTokMetrics implements MetricsProvider {
  readonly source = "tiktok" as const;
  readonly options: TikTokMetricsOptions;
  readonly #client: TikTokClient;

  constructor(options: TikTokMetricsOptions) {
    this.options = options;
    this.#client = new TikTokClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs ?? TIKTOK_DEFAULT_TIMEOUT_MS,
    });
  }

  async fetch(
    request: MetricsRequest,
    account: DecryptedAccount | null,
  ): Promise<NormalizedMetrics> {
    const token = accountOf(account, "TikTok").accessToken;
    const id = request.externalId;
    // A SELF_ONLY post completes without a public video id; the publish_id stands in for it.
    if (!/^\d+$/.test(id)) {
      throw new MetricsError(
        "NOT_FOUND",
        `TikTok has no public video "${id}" to read metrics for: a post that went out SELF_ONLY has none`,
      );
    }
    try {
      const page = await this.#client.envelope(
        {
          method: "POST",
          url: tiktokUrl(this.options.baseUrl, TIKTOK_VIDEO_QUERY_PATH, {
            fields: TIKTOK_VIDEO_FIELDS.join(","),
          }),
          token,
          json: { filters: { video_ids: [id] } },
        },
        VideoPage,
      );
      const video = page.videos?.find((candidate) => candidate.id === id);
      if (!video) {
        throw new MetricsError(
          "NOT_FOUND",
          `TikTok reports no video ${id} on this account (deleted, or not the account's)`,
        );
      }
      return normalize(video);
    } catch (error) {
      throw toTikTokMetricsError(error);
    }
  }

  /**
   * The mean engagement rate (per view) of up to HISTORY_MEDIA_MAX of the account's newest videos
   * in the window (historyWindow), paging /v2/video/list/ back to the window's start.
   */
  async accountHistory(
    request: AccountHistoryRequest,
    account: DecryptedAccount | null,
  ): Promise<AccountHistory | null> {
    const token = accountOf(account, "TikTok").accessToken;
    const window = historyWindow(request);
    if (!window) return null;
    const since = window.since.getTime();
    const until = window.until.getTime();
    const rates: number[] = [];
    let cursor: number | undefined;
    try {
      for (let page = 0; page < HISTORY_PAGES_MAX; page++) {
        const listed = await this.#client.envelope(
          {
            method: "POST",
            url: tiktokUrl(this.options.baseUrl, TIKTOK_VIDEO_LIST_PATH, {
              fields: [...TIKTOK_VIDEO_FIELDS, "create_time"].join(","),
            }),
            token,
            json: {
              max_count: TIKTOK_VIDEO_LIST_MAX_COUNT,
              ...(cursor === undefined ? {} : { cursor }),
            },
          },
          VideoPage,
        );
        let reachedStart = false;
        for (const video of listed.videos ?? []) {
          const at = (video.create_time ?? 0) * 1000;
          if (at < since) {
            reachedStart = true;
            break;
          }
          if (at > until) continue;
          const rate = engagementRate(normalize(video));
          if (rate !== null) rates.push(rate);
          if (rates.length >= HISTORY_MEDIA_MAX) return historyOf(rates, request.windowDays);
        }
        if (reachedStart || !listed.has_more || listed.cursor === undefined) break;
        cursor = listed.cursor;
      }
    } catch (error) {
      throw toTikTokMetricsError(error);
    }
    return historyOf(rates, request.windowDays);
  }
}
