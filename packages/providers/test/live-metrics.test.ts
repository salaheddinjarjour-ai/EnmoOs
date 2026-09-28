import { describe, expect, it } from "vitest";
import {
  META_DIALOG_DEFAULT_BASE_URL,
  META_GRAPH_DEFAULT_BASE_URL,
  META_GRAPH_DEFAULT_VERSION,
  META_RUPLOAD_DEFAULT_BASE_URL,
  MetaMetrics,
  MetricsError,
  TIKTOK_API_DEFAULT_BASE_URL,
  TIKTOK_AUTH_DEFAULT_BASE_URL,
  TikTokMetrics,
  type DecryptedAccount,
  type MetricsRequest,
} from "../src";
import { countOf, historyWindow } from "../src/metrics/live";
import { toMetaMetricsError } from "../src/metrics/meta";
import { toTikTokMetricsError } from "../src/metrics/tiktok";
import {
  GraphApiError,
  GraphResponseError,
  GraphTransportError,
} from "../src/publish/graph-client";
import { TikTokApiError, TikTokTransportError } from "../src/publish/tiktok-client";

/*
 * The live metrics providers against the real hosts through a scripted fetch: what the fake
 * servers in apps/api/test/contract always answer in full (a metric Meta leaves out, Graph's
 * total_value shape, counts as strings) and the whole refusal tables.
 */

const account: DecryptedAccount = {
  id: "acc",
  platform: "INSTAGRAM",
  externalId: "17841400000000001",
  handle: "qahwa.co",
  accessToken: "page-token",
  meta: {},
};

function request(overrides: Partial<MetricsRequest> = {}): MetricsRequest {
  return {
    variantId: "var_1",
    clientId: "client_1",
    platform: "INSTAGRAM",
    postType: "STATIC",
    externalId: "17900000000000001",
    publishedAt: new Date("2027-03-02T09:00:00Z"),
    ageHours: 72,
    timezone: "UTC",
    hookSec: null,
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function scriptedFetch(...responses: Response[]) {
  const urls: URL[] = [];
  const fetch = (input: string | URL | Request) => {
    urls.push(new URL(input instanceof Request ? input.url : input));
    const next = responses.shift();
    return next ? Promise.resolve(next) : Promise.reject(new Error("no scripted response left"));
  };
  return { urls, fetch };
}

function meta(fetch: typeof globalThis.fetch, platform: "INSTAGRAM" | "FACEBOOK" = "INSTAGRAM") {
  return new MetaMetrics({
    appId: "app",
    appSecret: "secret",
    graphVersion: META_GRAPH_DEFAULT_VERSION,
    graphBaseUrl: META_GRAPH_DEFAULT_BASE_URL,
    ruploadBaseUrl: META_RUPLOAD_DEFAULT_BASE_URL,
    dialogBaseUrl: META_DIALOG_DEFAULT_BASE_URL,
    platform,
    fetch,
  });
}

function tiktok(fetch: typeof globalThis.fetch) {
  return new TikTokMetrics({
    clientKey: "key",
    clientSecret: "secret",
    baseUrl: TIKTOK_API_DEFAULT_BASE_URL,
    authBaseUrl: TIKTOK_AUTH_DEFAULT_BASE_URL,
    redirectUri: "https://api.enmo.marketing/v1/oauth/tiktok/callback",
    audited: false,
    fetch,
  });
}

describe("MetaMetrics normalisation", () => {
  it("leaves a metric Meta didn't send null, and reads total_value and numeric strings", async () => {
    const { fetch, urls } = scriptedFetch(
      json({
        data: [
          { name: "reach", period: "lifetime", values: [{ value: "1200" }] },
          { name: "likes", period: "lifetime", total_value: { value: 80 } },
          { name: "comments", period: "lifetime", values: [] },
        ],
      }),
    );
    const metrics = await meta(fetch).fetch(request(), account);
    expect(urls[0]!.toString()).toMatch(
      /^https:\/\/graph\.facebook\.com\/v26\.0\/17900000000000001\/insights\?/,
    );
    expect(metrics).toMatchObject({
      views: null,
      reach: 1200,
      likes: 80,
      comments: null,
      shares: null,
      saves: null,
    });
  });

  it("leaves a story's shares unknown when Meta sent no total", async () => {
    const { fetch } = scriptedFetch(
      json({
        data: [
          { name: "reach", values: [{ value: 50 }] },
          { name: "replies", values: [{ value: 2 }] },
        ],
      }),
    );
    const metrics = await meta(fetch).fetch(request({ postType: "STORY" }), account);
    expect(metrics).toMatchObject({ reach: 50, comments: 2, shares: null, likes: null });
  });

  it("reads a Facebook post without reactions or comments fields as unknown counts", async () => {
    const { fetch } = scriptedFetch(
      json({ id: "1_2" }),
      json({ data: [{ name: "post_impressions_unique", values: [{ value: 300 }] }] }),
    );
    const metrics = await meta(fetch, "FACEBOOK").fetch(
      request({ platform: "FACEBOOK", externalId: "1_2" }),
      { ...account, platform: "FACEBOOK" },
    );
    expect(metrics).toMatchObject({ likes: null, comments: null, shares: 0, reach: 300 });
  });
});

describe("TikTokMetrics normalisation", () => {
  it("leaves a count TikTok didn't send null", async () => {
    const { fetch } = scriptedFetch(
      json({
        data: { videos: [{ id: 7123, view_count: 400 }], cursor: 0, has_more: false },
        error: { code: "ok", message: "" },
      }),
    );
    const metrics = await tiktok(fetch).fetch(
      request({ platform: "TIKTOK", postType: "TIKTOK", externalId: "7123" }),
      { ...account, platform: "TIKTOK" },
    );
    expect(metrics).toMatchObject({ views: 400, likes: null, comments: null, shares: null });
  });
});

describe("refusals", () => {
  const graph = (code: number, subcode: number | null = null, status = 400, transient = false) =>
    toMetaMetricsError(new GraphApiError("refused", { status, code, subcode, transient })).code;

  it("sorts Graph's errors by what the pull does about them", () => {
    expect(graph(190, 460)).toBe("AUTH");
    expect(graph(102)).toBe("AUTH");
    expect(graph(10)).toBe("PERMISSION");
    expect(graph(200)).toBe("PERMISSION");
    expect(graph(4, null, 400, true)).toBe("RATE_LIMITED");
    expect(graph(32)).toBe("RATE_LIMITED");
    expect(graph(80002)).toBe("RATE_LIMITED");
    expect(graph(2, null, 500, true)).toBe("UNAVAILABLE");
    expect(graph(100, 33)).toBe("NOT_FOUND");
    expect(graph(100, 2108006)).toBe("REJECTED");
    expect(toMetaMetricsError(new GraphTransportError("down", { status: 503 })).code).toBe(
      "UNAVAILABLE",
    );
    expect(toMetaMetricsError(new GraphTransportError("gone", { timedOut: true })).retryable).toBe(
      true,
    );
    expect(toMetaMetricsError(new GraphTransportError("no", { status: 404 })).code).toBe(
      "REJECTED",
    );
    // A read changes nothing at Meta, so an unreadable answer is simply tried again.
    expect(toMetaMetricsError(new GraphResponseError("html")).code).toBe("UNAVAILABLE");
  });

  it("sorts TikTok's errors the same way", () => {
    const api = (code: string, status: number) =>
      toTikTokMetricsError(new TikTokApiError("refused", { status, code })).code;
    expect(api("access_token_invalid", 401)).toBe("AUTH");
    expect(api("scope_not_authorized", 401)).toBe("PERMISSION");
    expect(api("rate_limit_exceeded", 429)).toBe("RATE_LIMITED");
    expect(api("internal_error", 500)).toBe("UNAVAILABLE");
    expect(api("invalid_params", 400)).toBe("REJECTED");
    expect(api("something_new", 401)).toBe("AUTH");
    expect(toTikTokMetricsError(new TikTokTransportError("down", { status: 502 })).code).toBe(
      "UNAVAILABLE",
    );
    const passed = new MetricsError("NOT_FOUND", "gone");
    expect(toTikTokMetricsError(passed)).toBe(passed);
  });

  it("only rate limits and outages are retryable", () => {
    expect(new MetricsError("RATE_LIMITED", "x").retryable).toBe(true);
    expect(new MetricsError("UNAVAILABLE", "x").retryable).toBe(true);
    for (const code of ["AUTH", "PERMISSION", "NOT_FOUND", "REJECTED", "NOT_CONFIGURED"] as const) {
      expect(new MetricsError(code, "x").retryable).toBe(false);
    }
  });
});

describe("live helpers", () => {
  it("reads counts as non-negative integers, or null", () => {
    expect(countOf(12)).toBe(12);
    expect(countOf(12.6)).toBe(13);
    expect(countOf("40")).toBe(40);
    expect(countOf(-3)).toBe(0);
    expect(countOf("n/a")).toBeNull();
    expect(countOf(undefined)).toBeNull();
    expect(countOf({ a: 1 })).toBeNull();
  });

  it("takes history from the trailing window, leaving out media younger than 72h", () => {
    const until = new Date("2027-06-01T00:00:00Z");
    expect(historyWindow({ windowDays: 90, until })).toEqual({
      since: new Date("2027-03-03T00:00:00Z"),
      until: new Date("2027-05-29T00:00:00Z"),
    });
    expect(historyWindow({ windowDays: 3, until })).toBeNull();
  });
});
