import {
  HISTORY_MEDIA_MAX,
  MetricsError,
  TikTokMetrics,
  TikTokPublisher,
  createMetricsProvider,
  createPublisher,
  type DecryptedAccount,
  type MetricsRequest,
  type PublishPayload,
} from "@enmo/providers";
import { engagementRate } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type EnvSource } from "../../src/config";
import { metricsConfigFrom, publisherConfigFrom } from "../../src/deps";
import {
  FAKE_TIKTOK_USER,
  TIKTOK_ERRORS,
  fakeTikTokEnv,
  startFakeTikTok,
  type FakeTikTok,
} from "../fakes/tiktok";

/*
 * The real TikTokMetrics (DESIGN §F "Metrics") against the fake TikTok: the exact Display API
 * read of a published video, its counts normalised (TikTok reports no reach or saves, so the rate
 * falls back to views), a post without a public id, TikTok's refusals as MetricsErrors, and the
 * paged /v2/video/list/ history behind a platform_history baseline.
 */

let tiktok: FakeTikTok;

beforeAll(async () => {
  tiktok = await startFakeTikTok();
});

afterAll(async () => {
  await tiktok.close();
});

beforeEach(() => {
  tiktok.reset();
});

const QUERY = "POST /v2/video/query/";
const LIST = "POST /v2/video/list/";
const TOKEN = "act.seeded-token";
const VIDEO = "7300000000000000042";
const DAY_MS = 86_400_000;

const account: DecryptedAccount = {
  id: "acc_tt",
  platform: "TIKTOK",
  externalId: FAKE_TIKTOK_USER.openId,
  handle: FAKE_TIKTOK_USER.username,
  accessToken: TOKEN,
  meta: { openId: FAKE_TIKTOK_USER.openId, username: FAKE_TIKTOK_USER.username, source: "oauth" },
};

function config(env: EnvSource = {}) {
  return loadConfig({ NODE_ENV: "test", ...fakeTikTokEnv(tiktok.url), ...env });
}

function metrics(): TikTokMetrics {
  const provider = createMetricsProvider(
    "TIKTOK",
    metricsConfigFrom(config()),
    {},
    { dryRun: false, hasAccount: true },
  );
  expect(provider).toBeInstanceOf(TikTokMetrics);
  return provider as TikTokMetrics;
}

function request(externalId: string): MetricsRequest {
  return {
    variantId: "var_tt",
    clientId: "client_1",
    platform: "TIKTOK",
    postType: "TIKTOK",
    externalId,
    publishedAt: new Date("2027-03-02T09:00:00Z"),
    ageHours: 72,
    timezone: "Asia/Riyadh",
    hookSec: 1,
  };
}

async function refusal(promise: Promise<unknown>): Promise<MetricsError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(MetricsError);
  return error as MetricsError;
}

describe("a video's metrics", () => {
  it("queries the video's counts with the access token, and normalises them", async () => {
    tiktok.state.videoStats.set(VIDEO, {
      view_count: 18_000,
      like_count: 1_200,
      comment_count: 90,
      share_count: 150,
    });
    const result = await metrics().fetch(request(VIDEO), account);

    expect(tiktok.sequence()).toEqual([QUERY]);
    const [call] = tiktok.calls;
    expect(call!.query).toEqual({ fields: "id,view_count,like_count,comment_count,share_count" });
    expect(call!.body).toEqual({ filters: { video_ids: [VIDEO] } });
    expect(call!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(result).toMatchObject({
      views: 18_000,
      reach: null,
      likes: 1_200,
      comments: 90,
      shares: 150,
      saves: null,
      followers: null,
    });
    // The id past 2^53 comes back with every digit.
    expect(result.raw).toMatchObject({ id: VIDEO, view_count: 18_000 });
    expect(engagementRate(result)).toBeCloseTo((1_200 + 90 + 150) / 18_000, 10);
  });

  it("measures what the real publisher put out", async () => {
    const publisher = createPublisher(
      "TIKTOK",
      publisherConfigFrom(config({ PUBLISH_MODE: "live", TIKTOK_APP_AUDITED: "true" })),
    );
    expect(publisher).toBeInstanceOf(TikTokPublisher);
    const payload: PublishPayload = {
      platform: "TIKTOK",
      postType: "TIKTOK",
      variantId: "var_tt",
      caption: "The first sip after iftar.",
      altText: null,
      hashtags: ["#iced"],
      media: [
        {
          kind: "VIDEO",
          url: "https://assets.enmo.marketing/clients/c1/variants/reel.mp4",
          width: 1080,
          height: 1920,
          durationSec: 15,
          mimeType: "video/mp4",
        },
      ],
    };
    let outcome = await publisher.publish(payload, account, { containerId: null });
    for (let polls = 0; outcome.status === "processing" && polls < 5; polls += 1) {
      outcome = await publisher.poll(outcome.containerId, account, payload);
    }
    if (outcome.status !== "published") throw new Error("the video did not go out");
    tiktok.calls.length = 0;

    // Nothing scripted: a fresh video has no views yet, and no rate to speak of.
    const result = await metrics().fetch(request(outcome.externalId), account);
    expect(tiktok.sequence()).toEqual([QUERY]);
    expect(result).toMatchObject({ views: 0, likes: 0, comments: 0, shares: 0 });
    expect(engagementRate(result)).toBeNull();
  });

  it("has no metrics for a post without a public id, and asks TikTok nothing", async () => {
    const error = await refusal(metrics().fetch(request("v_pub_url~v2.7000001"), account));
    expect(error).toMatchObject({ code: "NOT_FOUND", retryable: false });
    expect(tiktok.calls).toHaveLength(0);
  });

  it("reports a video TikTok doesn't list (deleted) as NOT_FOUND", async () => {
    const error = await refusal(metrics().fetch(request(VIDEO), account));
    expect(error).toMatchObject({ code: "NOT_FOUND", retryable: false });
    expect(tiktok.sequence()).toEqual([QUERY]);
  });
});

describe("refusals", () => {
  beforeEach(() => {
    tiktok.state.videoStats.set(VIDEO, { view_count: 10 });
  });

  it("an access token TikTok no longer honours is AUTH", async () => {
    tiktok.state.revoked.add(TOKEN);
    const error = await refusal(metrics().fetch(request(VIDEO), account));
    expect(error).toMatchObject({ code: "AUTH", retryable: false, status: 401 });
  });

  it("a token without video.list is PERMISSION", async () => {
    tiktok.state.accessTokens.set(TOKEN, {
      openId: FAKE_TIKTOK_USER.openId,
      scopes: ["user.info.basic", "video.publish", "video.upload"],
      expiresAt: Date.now() + DAY_MS,
    });
    const error = await refusal(metrics().fetch(request(VIDEO), account));
    expect(error).toMatchObject({ code: "PERMISSION", retryable: false });
  });

  it("rate limits and TikTok's own errors are retried", async () => {
    tiktok.failNext({ match: /video\/query/, ...TIKTOK_ERRORS.rateLimited });
    expect(await refusal(metrics().fetch(request(VIDEO), account))).toMatchObject({
      code: "RATE_LIMITED",
      retryable: true,
    });
    tiktok.failNext({ match: /video\/query/, ...TIKTOK_ERRORS.internalError });
    expect(await refusal(metrics().fetch(request(VIDEO), account))).toMatchObject({
      code: "UNAVAILABLE",
      retryable: true,
    });
    expect((await metrics().fetch(request(VIDEO), account)).views).toBe(10);
  });
});

describe("account history", () => {
  const UNTIL = new Date("2027-06-01T00:00:00Z");
  const history = {
    clientId: "client_1",
    platform: "TIKTOK" as const,
    timezone: "UTC",
    windowDays: 90,
    until: UNTIL,
  };

  it("pages the creator's videos back to the window's start and averages their rate per view", async () => {
    // 32 videos, one every 3 days from 1 day before `until`: the newest is too fresh to count,
    // those older than 90 days fall outside, and only the newest HISTORY_MEDIA_MAX are measured.
    const inWindow: number[] = [];
    for (let n = 0; n < 32; n++) {
      const days = 1 + 3 * n;
      const views = 1_000 + 100 * n;
      const likes = 20 + n;
      tiktok.state.videoStats.set(String(7_300_000_000_000_000_100n + BigInt(n)), {
        view_count: views,
        like_count: likes,
        comment_count: 2,
        share_count: 1,
        create_time: Math.floor((UNTIL.getTime() - days * DAY_MS) / 1000),
      });
      if (days >= 3 && days <= 90) inWindow.push((likes + 3) / views);
    }
    const expected = inWindow.slice(0, HISTORY_MEDIA_MAX);
    expect(inWindow.length).toBeGreaterThan(HISTORY_MEDIA_MAX);

    const result = await metrics().accountHistory(history, account);

    expect(tiktok.sequence()).toEqual([LIST, LIST]);
    const [first, second] = tiktok.calls;
    expect(first!.query).toEqual({
      fields: "id,view_count,like_count,comment_count,share_count,create_time",
    });
    expect(first!.body).toEqual({ max_count: 20 });
    // The second page continues before the first page's oldest video.
    const oldestOnFirstPage = UNTIL.getTime() - (1 + 3 * 19) * DAY_MS;
    expect(second!.body).toEqual({ max_count: 20, cursor: oldestOnFirstPage });
    expect(result).not.toBeNull();
    expect(result!.sampleSize).toBe(expected.length);
    expect(result!.engagementRate).toBeCloseTo(
      expected.reduce((sum, rate) => sum + rate, 0) / expected.length,
      12,
    );
    expect(result!.windowDays).toBe(90);
  });

  it("has nothing to say for a creator without videos in the window", async () => {
    expect(await metrics().accountHistory(history, account)).toBeNull();
    expect(tiktok.sequence()).toEqual([LIST]);
  });
});
