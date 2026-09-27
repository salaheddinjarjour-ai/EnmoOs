import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  authenticate,
  checkVersion,
  invalidParameter,
  routeParams,
  text,
  paramsOf,
  unknownObject,
  type FakeGraphState,
  type FakeInsightValue,
  type FakeInstagramMedia,
} from "./world";

/*
 * The metrics reads (DESIGN §F "Metrics"), in Graph's shapes, from what a test scripts in
 * `state.insights` (0 for an unscripted count, {} for an unscripted breakdown):
 *   GET /{v}/{id}/insights?metric=a,b&period=lifetime   Instagram media and stories, Facebook posts;
 *       each object takes only the metrics Meta offers for it (a story no likes or saves, a feed
 *       post no replies), anything else is refused like Graph does; Instagram's need the token's
 *       instagram_manage_insights, a Page's read_insights (and its fields pages_read_engagement)
 *   GET /{v}/{video}/video_insights?metric=…            Facebook reels
 *   GET /{v}/{post}?fields=reactions.summary(true),comments.summary(true),shares
 *       a Facebook post's engagement, answered ahead of the plain node read (nodes.ts); `shares`
 *       is left out of a post nobody shared, as Graph does
 *   GET /{v}/{ig}/media, GET /{v}/{page}/posts           the account-history listings, newest first
 *       with since/until (unix seconds) and limit; `state.mediaTimes` dates each media
 * An id the fake holds no object for but has scripted insights answers any metric.
 */

const IG_FEED_METRICS: ReadonlySet<string> = new Set([
  "views",
  "reach",
  "likes",
  "comments",
  "shares",
  "saved",
  "total_interactions",
  "follows",
  "profile_visits",
  "profile_activity",
  "ig_reels_avg_watch_time",
  "ig_reels_video_view_total_time",
]);
const IG_STORY_METRICS: ReadonlySet<string> = new Set([
  "views",
  "reach",
  "replies",
  "navigation",
  "shares",
  "total_interactions",
  "follows",
  "profile_visits",
  "profile_activity",
]);
const FB_POST_METRICS: ReadonlySet<string> = new Set([
  "post_impressions",
  "post_impressions_unique",
  "post_clicks",
  "post_reactions_by_type_total",
]);
const FB_VIDEO_METRICS: ReadonlySet<string> = new Set([
  "blue_reels_play_count",
  "fb_reels_total_plays",
  "fb_reels_replay_count",
  "post_impressions_unique",
  "post_video_avg_time_watched",
  "post_video_view_time",
  "post_video_likes_by_reaction_type",
  "post_video_social_actions",
]);
/** Metrics whose value is an object keyed by type, not a count. */
const BREAKDOWN_METRICS: ReadonlySet<string> = new Set([
  "post_video_likes_by_reaction_type",
  "post_video_social_actions",
  "post_reactions_by_type_total",
]);

const HISTORY_LIMIT_DEFAULT = 25;
const HISTORY_LIMIT_MAX = 100;

type Edge = "insights" | "video_insights";

/** The metrics the object under `id` offers on `edge`; null for any; a string to refuse with. */
function offered(
  state: FakeGraphState,
  id: string,
  edge: Edge,
): ReadonlySet<string> | null | string {
  const media = state.media.get(id);
  const post = state.posts.get(id);
  const video = state.videos.get(id);
  if (edge === "video_insights") {
    if (video) return FB_VIDEO_METRICS;
    if (media || post) return "video_insights is only available on videos";
  } else {
    if (media) return media.mediaType === "STORIES" ? IG_STORY_METRICS : IG_FEED_METRICS;
    if (post) return FB_POST_METRICS;
    if (video) return "a video's insights are read from its video_insights edge";
  }
  return state.insights.has(id) ? null : "unknown";
}

function insightValue(state: FakeGraphState, id: string, name: string): FakeInsightValue {
  return state.insights.get(id)?.[name] ?? (BREAKDOWN_METRICS.has(name) ? {} : 0);
}

function listOf(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

/** Instagram insights need instagram_manage_insights; a Page's, read_insights. */
function insightsScope(state: FakeGraphState, id: string): string {
  return state.media.has(id) ? "instagram_manage_insights" : "read_insights";
}

function insights(state: FakeGraphState, request: FastifyRequest, reply: FastifyReply, edge: Edge) {
  const { id } = routeParams(request);
  if (!authenticate(state, request, reply, { scope: insightsScope(state, id) })) return reply;
  const allowed = offered(state, id, edge);
  if (allowed === "unknown") return unknownObject(reply, id);
  if (typeof allowed === "string") return invalidParameter(reply, allowed);
  const params = paramsOf(request);
  const names = listOf(text(params, "metric"));
  if (names.length === 0) {
    return invalidParameter(reply, "The value must be a valid insights metric");
  }
  const period = text(params, "period");
  if (period !== undefined && period !== "lifetime") {
    return invalidParameter(reply, `Lifetime metrics don't take period ${period}`);
  }
  const refused = allowed ? names.find((name) => !allowed.has(name)) : undefined;
  if (refused) {
    return invalidParameter(
      reply,
      `The ${edge === "video_insights" ? "Video" : "Media"} Insights API does not support the ${refused} metric for this object`,
    );
  }
  return {
    data: names.map((name) => ({
      name,
      period: "lifetime",
      values: [{ value: insightValue(state, id, name) }],
      title: name,
      id: `${id}/${edge}/${name}/lifetime`,
    })),
  };
}

/* ─── a Facebook post's engagement fields ────────────────────────────────────────────────────── */

const ENGAGEMENT_FIELD = /^(reactions|comments|shares)(\.|$)/;

function count(value: FakeInsightValue | undefined): number {
  return typeof value === "number" ? value : 0;
}

function engagementFieldsOf(request: FastifyRequest): string[] | null {
  const fields = listOf(text(paramsOf(request), "fields"));
  return fields.some((field) => ENGAGEMENT_FIELD.test(field)) ? fields : null;
}

/** GET /{post}?fields=… naming reactions, comments or shares. */
function postEngagement(
  state: FakeGraphState,
  request: FastifyRequest,
  reply: FastifyReply,
  fields: readonly string[],
) {
  if (!authenticate(state, request, reply, { scope: "pages_read_engagement" })) return reply;
  const { id } = routeParams(request);
  const post = state.posts.get(id);
  if (!post && !state.insights.has(id)) return unknownObject(reply, id);
  const scripted = state.insights.get(id) ?? {};
  const body: Record<string, unknown> = { id };
  for (const field of fields) {
    if (field.startsWith("reactions")) {
      body.reactions = { data: [], summary: { total_count: count(scripted.reactions) } };
    } else if (field.startsWith("comments")) {
      body.comments = {
        data: [],
        summary: { order: "ranked", total_count: count(scripted.comments), can_comment: true },
      };
    } else if (field === "shares") {
      if (count(scripted.shares) > 0) body.shares = { count: count(scripted.shares) };
    } else if (field === "permalink_url" && post) {
      body.permalink_url = post.permalink;
    }
  }
  return body;
}

/* ─── account-history listings ───────────────────────────────────────────────────────────────── */

/** Graph's timestamp format: "2027-03-02T09:00:00+0000". */
function graphTime(at: Date): string {
  return `${at.toISOString().slice(0, 19)}+0000`;
}

function mediaTime(state: FakeGraphState, id: string): Date {
  const scripted = state.mediaTimes.get(id);
  return scripted ? new Date(scripted) : new Date();
}

interface Listed {
  id: string;
  at: Date;
  fields: Record<string, string>;
}

/** Newest first within since/until (unix seconds), at most `limit`, with the fields asked for. */
function listing(request: FastifyRequest, reply: FastifyReply, items: readonly Listed[]) {
  const params = paramsOf(request);
  const since = Number(text(params, "since") ?? Number.NEGATIVE_INFINITY);
  const until = Number(text(params, "until") ?? Number.POSITIVE_INFINITY);
  const limit = Number(text(params, "limit") ?? HISTORY_LIMIT_DEFAULT);
  if (!Number.isInteger(limit) || limit < 1 || limit > HISTORY_LIMIT_MAX) {
    return invalidParameter(reply, `limit must be from 1 to ${HISTORY_LIMIT_MAX}`);
  }
  const wanted = new Set(["id", ...listOf(text(params, "fields"))]);
  const data = items
    .filter((item) => {
      const seconds = item.at.getTime() / 1000;
      return seconds >= since && seconds <= until;
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit)
    .map((item) =>
      Object.fromEntries(
        Object.entries({ id: item.id, ...item.fields }).filter(([key]) => wanted.has(key)),
      ),
    );
  return { data, paging: { cursors: { before: "fake-before", after: "fake-after" } } };
}

const MEDIA_TYPE: Readonly<Record<FakeInstagramMedia["mediaType"], [string, string]>> = {
  IMAGE: ["IMAGE", "FEED"],
  VIDEO: ["VIDEO", "FEED"],
  REELS: ["VIDEO", "REELS"],
  CAROUSEL: ["CAROUSEL_ALBUM", "FEED"],
  STORIES: ["IMAGE", "STORY"],
};

/** GET /{ig}/media: the Instagram account's feed media and reels (stories have their own edge). */
function instagramMedia(state: FakeGraphState, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(state, request, reply, { scope: "instagram_basic" })) return reply;
  const { id } = routeParams(request);
  if (!state.pages.some((page) => page.instagram?.id === id)) return unknownObject(reply, id);
  const items = [...state.media.values()]
    .filter((media) => media.igUserId === id && media.mediaType !== "STORIES")
    .map((media) => {
      const at = mediaTime(state, media.id);
      const [mediaType, productType] = MEDIA_TYPE[media.mediaType];
      return {
        id: media.id,
        at,
        fields: {
          timestamp: graphTime(at),
          media_type: mediaType,
          media_product_type: productType,
          permalink: media.permalink,
        },
      };
    });
  return listing(request, reply, items);
}

/** GET /{page}/posts: the Page's feed and photo posts. */
function pagePosts(state: FakeGraphState, request: FastifyRequest, reply: FastifyReply) {
  if (!authenticate(state, request, reply, { scope: "pages_read_engagement" })) return reply;
  const { id } = routeParams(request);
  if (!state.pages.some((page) => page.id === id)) return unknownObject(reply, id);
  const items = [...state.posts.values()]
    .filter((post) => post.pageId === id && (post.kind === "photo" || post.kind === "feed"))
    .map((post) => {
      const at = mediaTime(state, post.id);
      return {
        id: post.id,
        at,
        fields: { created_time: graphTime(at), permalink_url: post.permalink },
      };
    });
  return listing(request, reply, items);
}

export function registerInsights(app: FastifyInstance, state: FakeGraphState): void {
  // The engagement fields are read from the post node itself, which nodes.ts serves otherwise.
  app.addHook("preHandler", async (request, reply) => {
    if (request.method !== "GET" || request.routeOptions.url !== "/:version/:id") return;
    const fields = engagementFieldsOf(request);
    if (!fields) return;
    if (!checkVersion(request, reply)) return reply;
    const answer = postEngagement(state, request, reply, fields);
    if (answer !== reply) await reply.send(answer);
    return reply;
  });
  app.get("/:version/:id/insights", (request, reply) =>
    checkVersion(request, reply) ? insights(state, request, reply, "insights") : reply,
  );
  app.get("/:version/:id/video_insights", (request, reply) =>
    checkVersion(request, reply) ? insights(state, request, reply, "video_insights") : reply,
  );
  app.get("/:version/:id/media", (request, reply) =>
    checkVersion(request, reply) ? instagramMedia(state, request, reply) : reply,
  );
  app.get("/:version/:id/posts", (request, reply) =>
    checkVersion(request, reply) ? pagePosts(state, request, reply) : reply,
  );
}
