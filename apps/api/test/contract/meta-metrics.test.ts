import { createHmac } from "node:crypto";
import {
  MetaMetrics,
  MetaPublisher,
  MetricsError,
  createMetricsProvider,
  createPublisher,
  metaMetricsRead,
  type DecryptedAccount,
  type MetricsRequest,
  type PublishPayload,
} from "@enmo/providers";
import { engagementRate, type PostType } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config";
import { metricsConfigFrom, publisherConfigFrom } from "../../src/deps";
import {
  FAKE_META_APP,
  FAKE_META_PAGES,
  GRAPH_ERRORS,
  fakeGraphEnv,
  startFakeGraph,
  type FakeGraph,
  type FakeInsights,
  type FakeInstagramMedia,
} from "../fakes/meta-graph";

/*
 * The real MetaMetrics (DESIGN §F "Metrics") against the fake Graph server: the exact reads for an
 * Instagram post, reel and story, a Facebook post and reel, how each answer becomes
 * NormalizedMetrics (nulls where Meta reports no such count), how Graph's refusals become
 * MetricsErrors the metrics pull acts on, and the account-history read behind a platform_history
 * baseline.
 */

let graph: FakeGraph;

beforeAll(async () => {
  graph = await startFakeGraph();
});

afterAll(async () => {
  await graph.close();
});

beforeEach(() => {
  graph.reset();
});

const PAGE = FAKE_META_PAGES[0]!;
const IG_USER = PAGE.instagram!.id;
const TOKEN = PAGE.accessToken;
const V = "/v26.0";
const PROOF = createHmac("sha256", FAKE_META_APP.appSecret).update(TOKEN).digest("hex");
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const instagram: DecryptedAccount = {
  id: "acc_ig",
  platform: "INSTAGRAM",
  externalId: IG_USER,
  handle: "qahwa.co",
  accessToken: TOKEN,
  meta: { pageId: PAGE.id, igUserId: IG_USER, username: "qahwa.co", source: "oauth" },
};

const facebook: DecryptedAccount = {
  id: "acc_fb",
  platform: "FACEBOOK",
  externalId: PAGE.id,
  handle: PAGE.name,
  accessToken: TOKEN,
  meta: { pageId: PAGE.id, pageName: PAGE.name, source: "oauth" },
};

function metricsFor(platform: "INSTAGRAM" | "FACEBOOK"): MetaMetrics {
  const config = loadConfig({ NODE_ENV: "test", ...fakeGraphEnv(graph.url) });
  const provider = createMetricsProvider(
    platform,
    metricsConfigFrom(config),
    {},
    { dryRun: false, hasAccount: true },
  );
  expect(provider).toBeInstanceOf(MetaMetrics);
  return provider as MetaMetrics;
}

function request(
  platform: "INSTAGRAM" | "FACEBOOK",
  postType: PostType,
  externalId: string,
): MetricsRequest {
  return {
    variantId: "var_1",
    clientId: "client_1",
    platform,
    postType,
    externalId,
    publishedAt: new Date("2027-03-02T09:00:00Z"),
    ageHours: 72,
    timezone: "Asia/Riyadh",
    hookSec: null,
  };
}

function seedMedia(id: string, mediaType: FakeInstagramMedia["mediaType"], insights: FakeInsights) {
  graph.state.media.set(id, {
    id,
    igUserId: IG_USER,
    containerId: `c${id}`,
    mediaType,
    caption: null,
    permalink: `https://www.instagram.com/p/${id}/`,
  });
  graph.state.insights.set(id, insights);
}

function seedPost(id: string, insights: FakeInsights) {
  graph.state.posts.set(id, {
    id,
    pageId: PAGE.id,
    kind: "photo",
    message: null,
    photoIds: [],
    permalink: `https://www.facebook.com/${id}`,
  });
  graph.state.insights.set(id, insights);
}

function seedReel(id: string, insights: FakeInsights) {
  graph.state.videos.set(id, {
    id,
    pageId: PAGE.id,
    kind: "reel",
    fileUrl: "https://assets.enmo.marketing/clients/c1/assets/v1.mp4",
    phase: "ready",
    description: null,
    pollsLeft: 0,
    outcome: "ready",
    postId: null,
  });
  graph.state.insights.set(id, insights);
}

async function refusal(promise: Promise<unknown>): Promise<MetricsError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(MetricsError);
  return error as MetricsError;
}

function expectSigned(call: (typeof graph.calls)[number]) {
  expect(call.headers.authorization).toBe(`OAuth ${TOKEN}`);
  expect(call.query.appsecret_proof).toBe(PROOF);
  expect(call.query.access_token).toBeUndefined();
}

describe("Instagram", () => {
  it("reads a post's lifetime insights and normalises them", async () => {
    seedMedia("17900000000000001", "IMAGE", {
      views: 5400,
      reach: 3100,
      likes: 240,
      comments: 18,
      shares: 31,
      saved: 44,
      total_interactions: 333,
    });
    const metrics = await metricsFor("INSTAGRAM").fetch(
      request("INSTAGRAM", "STATIC", "17900000000000001"),
      instagram,
    );

    expect(graph.sequence()).toEqual([`GET ${V}/17900000000000001/insights`]);
    const [call] = graph.calls;
    expect(call!.query).toMatchObject({
      metric: "views,reach,likes,comments,shares,saved,total_interactions",
      period: "lifetime",
    });
    expectSigned(call!);
    expect(metrics).toMatchObject({
      views: 5400,
      reach: 3100,
      likes: 240,
      comments: 18,
      shares: 31,
      saves: 44,
      followers: null,
    });
    // What Meta answered is kept whole, total_interactions included.
    const raw = metrics.raw as { insights: { data: { name: string; values: unknown }[] } };
    expect(raw.insights.data.map((insight) => insight.name)).toEqual([
      "views",
      "reach",
      "likes",
      "comments",
      "shares",
      "saved",
      "total_interactions",
    ]);
    expect(raw.insights.data.at(-1)!.values).toEqual([{ value: 333 }]);
    expect(engagementRate(metrics)).toBeCloseTo((240 + 18 + 31 + 44) / 3100, 10);
  });

  it("reads a story's reach, replies and interactions: the only insights a story has", async () => {
    seedMedia("17900000000000002", "STORIES", {
      reach: 900,
      replies: 12,
      navigation: 1500,
      total_interactions: 20,
    });
    const provider = metricsFor("INSTAGRAM");
    const metrics = await provider.fetch(
      request("INSTAGRAM", "STORY", "17900000000000002"),
      instagram,
    );

    expect(graph.calls[0]!.query).toMatchObject({
      metric: "reach,replies,navigation,total_interactions",
      period: "lifetime",
    });
    // Replies are its comments; the rest of its interactions are shares.
    expect(metrics).toMatchObject({
      views: null,
      reach: 900,
      likes: null,
      comments: 12,
      shares: 8,
      saves: null,
    });
    // A story is refused the feed metrics, which is why it has its own read.
    const error = await refusal(
      provider.fetch(request("INSTAGRAM", "STATIC", "17900000000000002"), instagram),
    );
    expect(error.code).toBe("REJECTED");
  });

  it("measures what the real publisher put out: a reel published to the fake", async () => {
    const config = loadConfig({
      NODE_ENV: "test",
      PUBLISH_MODE: "live",
      ...fakeGraphEnv(graph.url),
    });
    const publisher = createPublisher("INSTAGRAM", publisherConfigFrom(config));
    expect(publisher).toBeInstanceOf(MetaPublisher);
    const reel: PublishPayload = {
      platform: "INSTAGRAM",
      postType: "REEL",
      variantId: "var_reel",
      caption: "The first sip after iftar.",
      altText: null,
      hashtags: ["#iced"],
      media: [
        {
          kind: "VIDEO",
          url: "https://assets.enmo.marketing/clients/c1/assets/v1.mp4",
          width: 1080,
          height: 1920,
          durationSec: 14,
        },
      ],
    };
    let outcome = await publisher.publish(reel, instagram, { containerId: null });
    for (let polls = 0; outcome.status === "processing" && polls < 5; polls += 1) {
      outcome = await publisher.poll(outcome.containerId, instagram, reel);
    }
    if (outcome.status !== "published") throw new Error("the reel did not go out");
    graph.state.insights.set(outcome.externalId, { views: 12_000, reach: 7_000, likes: 610 });
    graph.calls.length = 0;

    const metrics = await metricsFor("INSTAGRAM").fetch(
      request("INSTAGRAM", "REEL", outcome.externalId),
      instagram,
    );
    expect(graph.sequence()).toEqual([`GET ${V}/${outcome.externalId}/insights`]);
    // Unscripted counts answer 0, as Graph does for a reel nobody saved or shared.
    expect(metrics).toMatchObject({
      views: 12_000,
      reach: 7_000,
      likes: 610,
      comments: 0,
      shares: 0,
      saves: 0,
    });
  });
});

describe("Facebook", () => {
  const POST = `${PAGE.id}_200000000000001`;

  it("reads a post's reactions, comments and shares, then its reach and clicks", async () => {
    seedPost(POST, {
      reactions: 120,
      comments: 14,
      shares: 9,
      post_impressions_unique: 2600,
      post_clicks: 75,
    });
    const metrics = await metricsFor("FACEBOOK").fetch(
      request("FACEBOOK", "STATIC", POST),
      facebook,
    );

    expect(graph.sequence()).toEqual([`GET ${V}/${POST}`, `GET ${V}/${POST}/insights`]);
    const [fields, insights] = graph.calls;
    expect(fields!.query.fields).toBe("reactions.summary(true),comments.summary(true),shares");
    expect(insights!.query).toMatchObject({
      metric: "post_impressions_unique,post_clicks",
      period: "lifetime",
    });
    expectSigned(fields!);
    expectSigned(insights!);
    expect(metrics).toMatchObject({
      views: null,
      reach: 2600,
      likes: 120,
      comments: 14,
      shares: 9,
      saves: null,
      followers: null,
    });
    expect(metrics.raw).toMatchObject({
      fields: { reactions: { summary: { total_count: 120 } }, shares: { count: 9 } },
    });
  });

  it("counts a post Graph reports no shares for as shared 0 times", async () => {
    seedPost(POST, { reactions: 3, post_impressions_unique: 400 });
    const metrics = await metricsFor("FACEBOOK").fetch(
      request("FACEBOOK", "CAROUSEL", POST),
      facebook,
    );
    expect(metrics.raw).not.toHaveProperty("fields.shares");
    expect(metrics).toMatchObject({ likes: 3, comments: 0, shares: 0, reach: 400 });
  });

  it("reads a reel's plays, reach, reactions and actions from its video insights", async () => {
    seedReel("300000000000001", {
      blue_reels_play_count: 8800,
      post_impressions_unique: 4100,
      post_video_likes_by_reaction_type: { REACTION_LIKE: 300, REACTION_LOVE: 45 },
      post_video_social_actions: { COMMENT: 22, SHARE: 17 },
    });
    const metrics = await metricsFor("FACEBOOK").fetch(
      request("FACEBOOK", "REEL", "300000000000001"),
      facebook,
    );

    expect(graph.sequence()).toEqual([`GET ${V}/300000000000001/video_insights`]);
    expect(graph.calls[0]!.query).toMatchObject({
      metric:
        "blue_reels_play_count,post_impressions_unique,post_video_likes_by_reaction_type,post_video_social_actions",
      period: "lifetime",
    });
    expect(metrics).toMatchObject({
      views: 8800,
      reach: 4100,
      likes: 345,
      comments: 22,
      shares: 17,
      saves: null,
    });
  });

  it("reads a reel without reactions or actions as none of either", async () => {
    seedReel("300000000000002", { blue_reels_play_count: 50, post_impressions_unique: 40 });
    const metrics = await metricsFor("FACEBOOK").fetch(
      request("FACEBOOK", "REEL", "300000000000002"),
      facebook,
    );
    expect(metrics).toMatchObject({ likes: 0, comments: 0, shares: 0 });
  });

  it("reads a reel Meta reported as a Page post through the post", () => {
    expect(metaMetricsRead("FACEBOOK", "REEL", "300000000000001")).toBe("fb_reel");
    expect(metaMetricsRead("FACEBOOK", "REEL", POST)).toBe("fb_post");
    expect(metaMetricsRead("FACEBOOK", "STORY", POST)).toBe("fb_post");
    expect(metaMetricsRead("INSTAGRAM", "REEL", "1790")).toBe("ig_media");
    expect(metaMetricsRead("INSTAGRAM", "STORY", "1790")).toBe("ig_story");
  });
});

describe("refusals", () => {
  const MEDIA = "17900000000000009";

  beforeEach(() => {
    seedMedia(MEDIA, "IMAGE", { reach: 10 });
  });

  const read = () =>
    metricsFor("INSTAGRAM").fetch(request("INSTAGRAM", "STATIC", MEDIA), instagram);

  it("a token Meta no longer honours is AUTH, never retried", async () => {
    graph.state.invalidTokens.add(TOKEN);
    const error = await refusal(read());
    expect(error).toMatchObject({ code: "AUTH", retryable: false });
    expect(error.message).toContain("#190");
  });

  it("a token without instagram_manage_insights is PERMISSION, not an expired account", async () => {
    graph.state.tokens.set(TOKEN, {
      type: "PAGE",
      subjectId: PAGE.id,
      userId: graph.state.user.id,
      scopes: ["pages_show_list", "instagram_basic", "instagram_content_publish"],
      expiresAt: 0,
    });
    const error = await refusal(read());
    expect(error).toMatchObject({ code: "PERMISSION", retryable: false });
  });

  it("media Meta doesn't have (deleted) is NOT_FOUND", async () => {
    const error = await refusal(
      metricsFor("INSTAGRAM").fetch(request("INSTAGRAM", "STATIC", "17900000000009999"), instagram),
    );
    expect(error).toMatchObject({ code: "NOT_FOUND", retryable: false });
  });

  it("rate limits and outages are retried", async () => {
    graph.failNext({ match: /insights$/, status: 400, error: GRAPH_ERRORS.appRateLimited });
    expect(await refusal(read())).toMatchObject({ code: "RATE_LIMITED", retryable: true });
    graph.failNext({ match: /insights$/, status: 500, error: GRAPH_ERRORS.unavailable });
    expect(await refusal(read())).toMatchObject({ code: "UNAVAILABLE", retryable: true });
    expect((await read()).reach).toBe(10);
  });

  it("a live read without the account is refused before any call", async () => {
    const error = await refusal(
      metricsFor("INSTAGRAM").fetch(request("INSTAGRAM", "STATIC", MEDIA), null),
    );
    expect(error.code).toBe("NOT_CONFIGURED");
    expect(graph.calls).toHaveLength(0);
  });
});

describe("account history", () => {
  const UNTIL = new Date("2027-06-01T00:00:00Z");
  const ago = (days: number) => new Date(UNTIL.getTime() - days * DAY_MS).toISOString();
  const history = { clientId: "client_1", timezone: "UTC", windowDays: 90, until: UNTIL };

  it("measures the Instagram account's feed and reels in the window, newest first", async () => {
    seedMedia("17900000000000101", "IMAGE", { reach: 1000, likes: 30, comments: 5, saved: 5 });
    seedMedia("17900000000000102", "REELS", { reach: 2000, likes: 50, shares: 10 });
    // Outside the window (too old), too new to have settled, a story (not on /media).
    seedMedia("17900000000000103", "CAROUSEL", { reach: 100, likes: 100 });
    seedMedia("17900000000000104", "IMAGE", { reach: 100, likes: 100 });
    seedMedia("17900000000000105", "STORIES", { reach: 100, replies: 100 });
    graph.state.mediaTimes.set("17900000000000101", ago(10));
    graph.state.mediaTimes.set("17900000000000102", ago(30));
    graph.state.mediaTimes.set("17900000000000103", ago(100));
    graph.state.mediaTimes.set("17900000000000104", ago(1));
    graph.state.mediaTimes.set("17900000000000105", ago(5));

    const result = await metricsFor("INSTAGRAM").accountHistory(
      { ...history, platform: "INSTAGRAM" },
      instagram,
    );

    expect(graph.sequence()).toEqual([
      `GET ${V}/${IG_USER}/media`,
      `GET ${V}/17900000000000101/insights`,
      `GET ${V}/17900000000000102/insights`,
    ]);
    expect(graph.calls[0]!.query).toMatchObject({
      fields: "id,timestamp,media_type,media_product_type",
      since: String((UNTIL.getTime() - 90 * DAY_MS) / 1000),
      until: String((UNTIL.getTime() - 72 * HOUR_MS) / 1000),
      limit: "25",
    });
    expect(result).toEqual({
      engagementRate: (40 / 1000 + 60 / 2000) / 2,
      sampleSize: 2,
      windowDays: 90,
    });
  });

  it("measures the Page's posts in the window, and has nothing to say without any", async () => {
    const provider = metricsFor("FACEBOOK");
    expect(await provider.accountHistory({ ...history, platform: "FACEBOOK" }, facebook)).toBe(
      null,
    );

    seedPost(`${PAGE.id}_1`, { reactions: 20, comments: 4, post_impressions_unique: 800 });
    seedPost(`${PAGE.id}_2`, { reactions: 1, post_impressions_unique: 100 });
    graph.state.mediaTimes.set(`${PAGE.id}_1`, ago(3));
    graph.state.mediaTimes.set(`${PAGE.id}_2`, ago(95));
    graph.calls.length = 0;

    const result = await provider.accountHistory({ ...history, platform: "FACEBOOK" }, facebook);
    expect(graph.sequence()).toEqual([
      `GET ${V}/${PAGE.id}/posts`,
      `GET ${V}/${PAGE.id}_1`,
      `GET ${V}/${PAGE.id}_1/insights`,
    ]);
    expect(graph.calls[0]!.query).toMatchObject({ fields: "id,created_time", limit: "25" });
    expect(result).toEqual({ engagementRate: 24 / 800, sampleSize: 1, windowDays: 90 });
  });

  it("fails on a refused token instead of reporting a partial history", async () => {
    graph.state.invalidTokens.add(TOKEN);
    const error = await refusal(
      metricsFor("INSTAGRAM").accountHistory({ ...history, platform: "INSTAGRAM" }, instagram),
    );
    expect(error.code).toBe("AUTH");
  });
});
