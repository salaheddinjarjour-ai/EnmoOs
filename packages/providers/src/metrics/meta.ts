import { z } from "zod";
import { engagementRate, type PostType } from "@enmo/shared";
import { metaUrl, type MetaConfig } from "../meta/config";
import {
  GraphApiError,
  GraphClient,
  GraphId,
  GraphTransportError,
  META_DEFAULT_TIMEOUT_MS,
  isGraphError,
} from "../publish/graph-client";
import type { MetaPlatform } from "../publish/meta";
import type { DecryptedAccount } from "../publish/types";
import { MetricsError, type MetricsErrorCode } from "./errors";
import {
  HISTORY_MEDIA_MAX,
  accountOf,
  countOf,
  historyOf,
  historyWindow,
  inWindow,
  type HistoryWindow,
} from "./live";
import type {
  AccountHistory,
  AccountHistoryRequest,
  MetricsProvider,
  MetricsRequest,
  NormalizedMetrics,
} from "./types";

/*
 * MetaMetrics (DESIGN §F "Metrics"): lifetime insights of one Instagram media or Facebook post,
 * through the injected fetch against MetaConfig.graphBaseUrl with the account's (Page) token,
 * signed with appsecret_proof like every other Graph call:
 *   Instagram media   GET /{media}/insights?metric=views,reach,likes,comments,shares,saved,
 *                     total_interactions&period=lifetime
 *   Instagram story   GET /{media}/insights?metric=reach,replies,navigation,total_interactions
 *                     (captured once, at 20h: a story's insights go with it at 24h)
 *   Facebook post     GET /{post}?fields=reactions.summary(true),comments.summary(true),shares
 *                     plus GET /{post}/insights?metric=post_impressions_unique,post_clicks
 *   Facebook reel     GET /{video}/video_insights?metric=blue_reels_play_count,
 *                     post_impressions_unique,post_video_likes_by_reaction_type,
 *                     post_video_social_actions
 * Each is normalised to NormalizedMetrics, null where the platform reports no such count (and
 * where it left one out), with the answers kept as `raw`. accountHistory() measures the account's
 * own recent media the same way (its /media or /posts edge) for a platform_history baseline.
 */

/** What an Instagram feed post, carousel or reel is asked for. */
export const IG_MEDIA_METRICS = [
  "views",
  "reach",
  "likes",
  "comments",
  "shares",
  "saved",
  "total_interactions",
] as const;
/** What an Instagram story is asked for (stories take no likes, saves or comments). */
export const IG_STORY_METRICS = ["reach", "replies", "navigation", "total_interactions"] as const;
/** A Facebook post's engagement, read from the post itself. */
export const FB_POST_FIELDS = "reactions.summary(true),comments.summary(true),shares";
/** A Facebook post's reach and clicks. */
export const FB_POST_METRICS = ["post_impressions_unique", "post_clicks"] as const;
/** A Facebook reel's plays, reach, reactions and comments and shares. */
export const FB_REEL_METRICS = [
  "blue_reels_play_count",
  "post_impressions_unique",
  "post_video_likes_by_reaction_type",
  "post_video_social_actions",
] as const;

/** Which of the reads above a media takes. */
export type MetaMetricsRead = "ig_media" | "ig_story" | "fb_post" | "fb_reel";

/**
 * The read for a variant's media. A Facebook reel published as a video is measured through its
 * video's insights; one Meta reported as a Page post ("<page>_<post>") through the post's.
 */
export function metaMetricsRead(
  platform: MetaPlatform,
  postType: PostType,
  externalId: string,
): MetaMetricsRead {
  if (platform === "INSTAGRAM") return postType === "STORY" ? "ig_story" : "ig_media";
  const video = (postType === "REEL" || postType === "TIKTOK") && !externalId.includes("_");
  return video ? "fb_reel" : "fb_post";
}

export interface MetaMetricsOptions extends MetaConfig {
  platform: MetaPlatform;
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
}

const Insight = z.looseObject({
  name: z.string(),
  values: z.array(z.looseObject({ value: z.unknown().optional() })).optional(),
  total_value: z.looseObject({ value: z.unknown().optional() }).optional(),
});
const Insights = z.looseObject({ data: z.array(Insight) });
type Insights = z.output<typeof Insights>;

const Summary = z.looseObject({
  summary: z.looseObject({ total_count: z.unknown().optional() }).optional(),
});
const PostEngagement = z.looseObject({
  reactions: Summary.optional(),
  comments: Summary.optional(),
  shares: z.looseObject({ count: z.unknown().optional() }).optional(),
});

const MediaPage = z.looseObject({
  data: z.array(
    z.looseObject({
      id: GraphId,
      timestamp: z.string().optional(),
      media_type: z.string().optional(),
      media_product_type: z.string().optional(),
    }),
  ),
});
const PostPage = z.looseObject({
  data: z.array(z.looseObject({ id: GraphId, created_time: z.string().optional() })),
});

/** A lifetime value per metric name: a count, or a breakdown object (reactions by type). */
type InsightValues = ReadonlyMap<string, unknown>;

function insightValues(body: Insights): InsightValues {
  const values = new Map<string, unknown>();
  for (const insight of body.data) {
    const value = insight.values?.[0]?.value ?? insight.total_value?.value;
    if (value !== undefined) values.set(insight.name, value);
  }
  return values;
}

function isBreakdown(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A metric's count; a breakdown counts as the sum of its parts (Meta sends {} when there are
 * none). Null when Meta left the metric out.
 */
function metric(values: InsightValues, name: string): number | null {
  const value = values.get(name);
  if (!isBreakdown(value)) return countOf(value);
  return Object.values(value).reduce<number>((sum, count) => sum + (countOf(count) ?? 0), 0);
}

/** One part of a breakdown metric; a part Meta left out of a breakdown it sent is 0. */
function part(values: InsightValues, name: string, key: string): number | null {
  const value = values.get(name);
  return isBreakdown(value) ? (countOf(value[key]) ?? 0) : null;
}

/** Graph timestamps ("2027-03-02T09:00:00+0000"); null when missing or unreadable. */
function graphTime(value: string | undefined): Date | null {
  if (!value) return null;
  const at = new Date(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(at.getTime()) ? null : at;
}

function unixSeconds(at: Date): string {
  return String(Math.floor(at.getTime() / 1000));
}

/* ─── errors ─────────────────────────────────────────────────────────────────────────────────── */

/** 190 invalid or expired token, 102 session, 104 no token, 2500 no active token. */
const TOKEN_CODES: ReadonlySet<number> = new Set([190, 102, 104, 2500]);
/** 4 app, 17 user, 32 Page, 613 per-hour. */
const RATE_LIMIT_CODES: ReadonlySet<number> = new Set([4, 17, 32, 613]);
/** 1 unknown, 2 service unavailable. */
const TRANSIENT_CODES: ReadonlySet<number> = new Set([1, 2]);
/** Graph's "(#100) Object with ID … does not exist" subcode. */
const MISSING_OBJECT_SUBCODE = 33;

function apiErrorCode(error: GraphApiError): MetricsErrorCode {
  const { code, subcode, status } = error;
  if (code !== null && TOKEN_CODES.has(code)) return "AUTH";
  // 10 and 200–299: a permission the token lacks (instagram_manage_insights, read_insights).
  if (code === 10 || (code !== null && code >= 200 && code <= 299)) return "PERMISSION";
  if (
    (code !== null && (RATE_LIMIT_CODES.has(code) || (code >= 80001 && code <= 80014))) ||
    status === 429
  ) {
    return "RATE_LIMITED";
  }
  if (error.transient || status >= 500 || (code !== null && TRANSIENT_CODES.has(code))) {
    return "UNAVAILABLE";
  }
  if (code === 100 && subcode === MISSING_OBJECT_SUBCODE) return "NOT_FOUND";
  return "REJECTED";
}

function transportErrorCode(error: GraphTransportError): MetricsErrorCode {
  const { status } = error;
  if (status === 429) return "RATE_LIMITED";
  if (status === null || status === 408 || status >= 500) return "UNAVAILABLE";
  return "REJECTED";
}

/** Any error from a Meta read as a MetricsError; MetricsErrors pass through unchanged. */
export function toMetaMetricsError(error: unknown): MetricsError {
  if (error instanceof MetricsError) return error;
  if (error instanceof GraphApiError) {
    return new MetricsError(apiErrorCode(error), error.message, {
      status: error.status,
      cause: error,
    });
  }
  if (error instanceof GraphTransportError) {
    return new MetricsError(transportErrorCode(error), error.message, {
      status: error.status,
      cause: error,
    });
  }
  // An unreadable 2xx: a read changes nothing, so it is simply tried again.
  const message = error instanceof Error ? error.message : String(error);
  return new MetricsError(
    "UNAVAILABLE",
    isGraphError(error) ? message : `Reading Meta metrics failed: ${message}`,
    { cause: error },
  );
}

/** A media of the account's history the history read measures. */
interface HistoryMedia {
  id: string;
  postType: PostType;
  at: Date;
}

export class MetaMetrics implements MetricsProvider {
  readonly source = "meta" as const;
  readonly options: MetaMetricsOptions;
  readonly #graph: GraphClient;

  constructor(options: MetaMetricsOptions) {
    this.options = options;
    this.#graph = new GraphClient({
      fetch: options.fetch,
      appSecret: options.appSecret,
      timeoutMs: options.timeoutMs ?? META_DEFAULT_TIMEOUT_MS,
    });
  }

  async fetch(
    request: MetricsRequest,
    account: DecryptedAccount | null,
  ): Promise<NormalizedMetrics> {
    if (request.platform !== this.options.platform) {
      throw new Error(`A ${this.options.platform} MetaMetrics can't measure ${request.platform}`);
    }
    const { accessToken } = accountOf(account, this.#name());
    const read = metaMetricsRead(this.options.platform, request.postType, request.externalId);
    try {
      return await this.#measure(read, request.externalId, accessToken);
    } catch (error) {
      throw toMetaMetricsError(error);
    }
  }

  /**
   * The mean engagement rate of up to HISTORY_MEDIA_MAX of the account's newest media in the
   * window (historyWindow), each measured as fetch() would. A media Meta won't report on is left
   * out; a token, permission or rate-limit problem fails the whole read.
   */
  async accountHistory(
    request: AccountHistoryRequest,
    account: DecryptedAccount | null,
  ): Promise<AccountHistory | null> {
    const { accessToken: token, externalId: node } = accountOf(account, this.#name());
    const window = historyWindow(request);
    if (!window) return null;
    try {
      const media =
        this.options.platform === "INSTAGRAM"
          ? await this.#instagramMedia(node, token, window)
          : await this.#pagePosts(node, token, window);
      const rates: number[] = [];
      for (const item of media.slice(0, HISTORY_MEDIA_MAX)) {
        const read = metaMetricsRead(this.options.platform, item.postType, item.id);
        try {
          const rate = engagementRate(await this.#measure(read, item.id, token));
          if (rate !== null) rates.push(rate);
        } catch (error) {
          const failure = toMetaMetricsError(error);
          if (failure.code !== "NOT_FOUND" && failure.code !== "REJECTED") throw failure;
        }
      }
      return historyOf(rates, request.windowDays);
    } catch (error) {
      throw toMetaMetricsError(error);
    }
  }

  #name(): string {
    return this.options.platform === "INSTAGRAM" ? "Instagram" : "Facebook";
  }

  #url(path: string, query: Readonly<Record<string, string>>): string {
    return metaUrl(this.options.graphBaseUrl, this.options.graphVersion, path, query);
  }

  #get<T extends z.ZodType>(
    path: string,
    query: Readonly<Record<string, string>>,
    token: string,
    schema: T,
  ): Promise<z.output<T>> {
    return this.#graph.call({ method: "GET", url: this.#url(path, query), token }, schema);
  }

  #insights(
    id: string,
    edge: "insights" | "video_insights",
    metrics: readonly string[],
    token: string,
  ) {
    return this.#get(
      `${encodeURIComponent(id)}/${edge}`,
      { metric: metrics.join(","), period: "lifetime" },
      token,
      Insights,
    );
  }

  async #measure(read: MetaMetricsRead, id: string, token: string): Promise<NormalizedMetrics> {
    switch (read) {
      case "ig_media": {
        const insights = await this.#insights(id, "insights", IG_MEDIA_METRICS, token);
        const values = insightValues(insights);
        return {
          views: metric(values, "views"),
          reach: metric(values, "reach"),
          likes: metric(values, "likes"),
          comments: metric(values, "comments"),
          shares: metric(values, "shares"),
          saves: metric(values, "saved"),
          followers: null,
          raw: { insights },
        };
      }
      case "ig_story": {
        const insights = await this.#insights(id, "insights", IG_STORY_METRICS, token);
        const values = insightValues(insights);
        const replies = metric(values, "replies");
        // A story's total_interactions is its replies plus its shares.
        const total = metric(values, "total_interactions");
        return {
          views: null,
          reach: metric(values, "reach"),
          likes: null,
          comments: replies,
          shares: total === null ? null : Math.max(0, total - (replies ?? 0)),
          saves: null,
          followers: null,
          raw: { insights },
        };
      }
      case "fb_post": {
        const fields = await this.#get(
          encodeURIComponent(id),
          { fields: FB_POST_FIELDS },
          token,
          PostEngagement,
        );
        const insights = await this.#insights(id, "insights", FB_POST_METRICS, token);
        const values = insightValues(insights);
        return {
          views: null,
          reach: metric(values, "post_impressions_unique"),
          likes: countOf(fields.reactions?.summary?.total_count),
          comments: countOf(fields.comments?.summary?.total_count),
          // Graph leaves `shares` out of a post nobody has shared.
          shares: fields.shares ? countOf(fields.shares.count) : 0,
          saves: null,
          followers: null,
          raw: { fields, insights },
        };
      }
      case "fb_reel": {
        const insights = await this.#insights(id, "video_insights", FB_REEL_METRICS, token);
        const values = insightValues(insights);
        return {
          views: metric(values, "blue_reels_play_count"),
          reach: metric(values, "post_impressions_unique"),
          likes: metric(values, "post_video_likes_by_reaction_type"),
          comments: part(values, "post_video_social_actions", "COMMENT"),
          shares: part(values, "post_video_social_actions", "SHARE"),
          saves: null,
          followers: null,
          raw: { insights },
        };
      }
    }
  }

  /** The Instagram account's feed media and reels in the window, newest first. */
  async #instagramMedia(
    igUserId: string,
    token: string,
    window: HistoryWindow,
  ): Promise<HistoryMedia[]> {
    const page = await this.#get(
      `${encodeURIComponent(igUserId)}/media`,
      {
        fields: "id,timestamp,media_type,media_product_type",
        since: unixSeconds(window.since),
        until: unixSeconds(window.until),
        limit: String(HISTORY_MEDIA_MAX),
      },
      token,
      MediaPage,
    );
    return newestFirst(
      page.data.flatMap((media) => {
        const at = graphTime(media.timestamp);
        if (!at || !inWindow(at, window) || media.media_product_type === "STORY") return [];
        const postType: PostType =
          media.media_product_type === "REELS"
            ? "REEL"
            : media.media_type === "CAROUSEL_ALBUM"
              ? "CAROUSEL"
              : "STATIC";
        return [{ id: media.id, postType, at }];
      }),
    );
  }

  /** The Page's posts in the window, newest first (each read as a post, reels included). */
  async #pagePosts(pageId: string, token: string, window: HistoryWindow): Promise<HistoryMedia[]> {
    const page = await this.#get(
      `${encodeURIComponent(pageId)}/posts`,
      {
        fields: "id,created_time",
        since: unixSeconds(window.since),
        until: unixSeconds(window.until),
        limit: String(HISTORY_MEDIA_MAX),
      },
      token,
      PostPage,
    );
    return newestFirst(
      page.data.flatMap((post) => {
        const at = graphTime(post.created_time);
        return at && inWindow(at, window) ? [{ id: post.id, postType: "STATIC" as const, at }] : [];
      }),
    );
  }
}

function newestFirst(media: HistoryMedia[]): HistoryMedia[] {
  return media.sort((a, b) => b.at.getTime() - a.at.getTime());
}
