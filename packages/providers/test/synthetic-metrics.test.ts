import { describe, expect, it } from "vitest";
import {
  DEFAULT_BENCHMARK_ER,
  engagementRate,
  score,
  type Platform,
  type PostType,
} from "@enmo/shared";
import {
  META_GRAPH_DEFAULT_BASE_URL,
  META_GRAPH_DEFAULT_VERSION,
  MetaMetrics,
  SYNTHETIC_BIAS,
  SyntheticMetrics,
  TIKTOK_API_DEFAULT_BASE_URL,
  TikTokMetrics,
  createMetricsProvider,
  syntheticOrganicRate,
  type MetricsConfig,
  type MetricsRequest,
} from "../src";

// Tuesday 2027-03-02 in Riyadh (UTC+3): 12:00 local is an Instagram peak, 16:00 local is not.
const PEAK = new Date("2027-03-02T09:00:00Z");
const OFF_PEAK = new Date("2027-03-02T13:00:00Z");

function request(overrides: Partial<MetricsRequest> = {}): MetricsRequest {
  return {
    variantId: "var_1",
    clientId: "client_qahwa",
    platform: "INSTAGRAM",
    postType: "REEL",
    externalId: "dryrun-var_1",
    publishedAt: OFF_PEAK,
    ageHours: 72,
    timezone: "Asia/Riyadh",
    hookSec: 1.6,
    ...overrides,
  };
}

const metrics = new SyntheticMetrics();

async function meanScore(overrides: Partial<MetricsRequest>, n = 200): Promise<number> {
  let total = 0;
  for (let i = 0; i < n; i++) {
    const req = request({ variantId: `var_${i}`, ...overrides });
    const rate = engagementRate(await metrics.fetch(req));
    const history = await metrics.accountHistory({
      clientId: req.clientId,
      platform: req.platform,
      timezone: req.timezone,
      windowDays: 90,
      until: PEAK,
    });
    total += score(rate, history.engagementRate)!;
  }
  return total / n;
}

describe("SyntheticMetrics", () => {
  it("is deterministic per variant and age", async () => {
    expect(await metrics.fetch(request())).toEqual(await metrics.fetch(request()));
    expect(await metrics.fetch(request())).not.toEqual(
      await metrics.fetch(request({ variantId: "var_2" })),
    );
    expect(metrics.source).toBe("synthetic");
  });

  it("gives hooks under 1.2s about 3× the engagement rate", async () => {
    const slow = await meanScore({ hookSec: 1.6 });
    const fast = await meanScore({ hookSec: 1.0 });
    const none = await meanScore({ hookSec: null, postType: "CAROUSEL" });
    expect(SYNTHETIC_BIAS).toMatchObject({ fastHookSec: 1.2, fastHookFactor: 3 });
    expect(fast / slow).toBeGreaterThan(2.7);
    expect(fast / slow).toBeLessThan(3.3);
    expect(slow).toBeGreaterThan(0.9);
    expect(slow).toBeLessThan(1.1);
    expect(none / slow).toBeGreaterThan(0.9);
    expect(none / slow).toBeLessThan(1.1);
    // The boundary itself is slow.
    expect(await meanScore({ hookSec: 1.2 })).toBeCloseTo(slow, 10);
  });

  it("lifts the platform's best-time buckets by about 20%", async () => {
    const peak = await meanScore({ publishedAt: PEAK });
    const offPeak = await meanScore({ publishedAt: OFF_PEAK });
    expect(peak / offPeak).toBeCloseTo(SYNTHETIC_BIAS.bestBucketFactor, 2);
  });

  it("grows every count with age while the rate stays nearly flat", async () => {
    for (const platform of ["INSTAGRAM", "FACEBOOK", "TIKTOK"] as Platform[]) {
      for (let i = 0; i < 50; i++) {
        const at = (ageHours: number) =>
          metrics.fetch(request({ variantId: `grow_${i}`, platform, ageHours }));
        const [day1, day3, week] = await Promise.all([at(24), at(72), at(168)]);
        for (const key of ["views", "reach", "likes", "comments", "shares", "saves"] as const) {
          const series = [day1[key], day3[key], week[key]];
          if (series[0] === null) {
            expect(series).toEqual([null, null, null]);
            continue;
          }
          expect(series[0]!).toBeLessThanOrEqual(series[1]!);
          expect(series[1]!).toBeLessThanOrEqual(series[2]!);
        }
        expect(day1.likes!).toBeLessThan(week.likes!);
        const rates = [day1, day3, week].map((capture) => engagementRate(capture)!);
        expect(Math.max(...rates) / Math.min(...rates)).toBeLessThan(1.1);
      }
    }
  });

  it("reports only what each platform's API does", async () => {
    const tiktok = await metrics.fetch(request({ platform: "TIKTOK", postType: "TIKTOK" }));
    expect(tiktok).toMatchObject({ reach: null, saves: null });
    expect(tiktok.views).toBeGreaterThan(0);
    const facebookStill = await metrics.fetch(
      request({ platform: "FACEBOOK", postType: "STATIC" as PostType, hookSec: null }),
    );
    expect(facebookStill).toMatchObject({ views: null, saves: null });
    expect(facebookStill.reach).toBeGreaterThan(0);
    const instagram = await metrics.fetch(request());
    expect(Object.values(instagram).every((value) => value !== null)).toBe(true);
    expect(instagram.raw).toMatchObject({ synthetic: true, factors: { hook: 1, slot: 1 } });
  });

  it("reports the organic rate as the account's history, stable per client and platform", async () => {
    const history = await metrics.accountHistory({
      clientId: "client_qahwa",
      platform: "FACEBOOK",
      timezone: "UTC",
      windowDays: 90,
      until: PEAK,
    });
    expect(history).toEqual({
      engagementRate: syntheticOrganicRate("client_qahwa", "FACEBOOK"),
      sampleSize: 30,
      windowDays: 90,
    });
    expect(history.engagementRate / DEFAULT_BENCHMARK_ER.FACEBOOK).toBeGreaterThanOrEqual(0.85);
    expect(history.engagementRate / DEFAULT_BENCHMARK_ER.FACEBOOK).toBeLessThanOrEqual(1.15);
  });
});

describe("createMetricsProvider", () => {
  const unconfigured: MetricsConfig = {
    meta: {
      appId: null,
      appSecret: null,
      graphVersion: META_GRAPH_DEFAULT_VERSION,
      graphBaseUrl: META_GRAPH_DEFAULT_BASE_URL,
      ruploadBaseUrl: "https://rupload.facebook.com",
      dialogBaseUrl: "https://www.facebook.com",
    },
    tiktok: {
      clientKey: null,
      clientSecret: null,
      baseUrl: TIKTOK_API_DEFAULT_BASE_URL,
      authBaseUrl: "https://www.tiktok.com",
      redirectUri: "https://api.enmo.marketing/v1/oauth/tiktok/callback",
      audited: false,
    },
  };
  const configured: MetricsConfig = {
    meta: { ...unconfigured.meta, appId: "app", appSecret: "secret" },
    tiktok: { ...unconfigured.tiktok, clientKey: "key", clientSecret: "secret" },
  };
  const live = { dryRun: false, hasAccount: true };

  it("simulates dry runs, posts without an account and platforms without credentials", () => {
    expect(
      createMetricsProvider("INSTAGRAM", configured, {}, { ...live, dryRun: true }),
    ).toBeInstanceOf(SyntheticMetrics);
    expect(
      createMetricsProvider("TIKTOK", configured, {}, { ...live, hasAccount: false }),
    ).toBeInstanceOf(SyntheticMetrics);
    expect(createMetricsProvider("FACEBOOK", unconfigured, {}, live)).toBeInstanceOf(
      SyntheticMetrics,
    );
  });

  it("measures live jobs through the platform's provider", () => {
    const fetch = (() => Promise.resolve(new Response("{}"))) as typeof globalThis.fetch;
    const instagram = createMetricsProvider("INSTAGRAM", configured, { fetch }, live);
    expect(instagram).toBeInstanceOf(MetaMetrics);
    expect((instagram as MetaMetrics).options).toMatchObject({ platform: "INSTAGRAM", fetch });
    expect(createMetricsProvider("TIKTOK", configured, { fetch }, live)).toBeInstanceOf(
      TikTokMetrics,
    );
  });
});
