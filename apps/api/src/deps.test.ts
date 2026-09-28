import type { DbClient } from "@enmo/db";
import {
  DryRunPublisher,
  META_DIALOG_DEFAULT_BASE_URL,
  META_GRAPH_DEFAULT_BASE_URL,
  META_GRAPH_DEFAULT_VERSION,
  META_RUPLOAD_DEFAULT_BASE_URL,
  MetaMetrics,
  MetaOAuthProvider,
  MetaPublisher,
  NoopAssembler,
  FfmpegAssembler,
  RemotionAssembler,
  SyntheticMetrics,
  TIKTOK_API_DEFAULT_BASE_URL,
  TIKTOK_AUTH_DEFAULT_BASE_URL,
  TikTokMetrics,
  TikTokOAuthProvider,
  TikTokPublisher,
  type MetricsProvider,
  type OAuthProvider,
  type Publisher,
  type Storage,
  type VideoAssembler,
} from "@enmo/providers";
import type { Redis } from "ioredis";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, type EnvSource } from "./config";
import {
  createDeps,
  metaConfigFrom,
  metaOAuthConfigFrom,
  metricsConfigFrom,
  publisherConfigFrom,
  tiktokConfigFrom,
  type Deps,
} from "./deps";

/** A container that never connects anywhere: the database, Redis and storage are stand-ins. */
function depsFor(env: EnvSource, overrides: Parameters<typeof createDeps>[1] = {}): Deps {
  return createDeps(loadConfig({ NODE_ENV: "test", ...env }), {
    prisma: {} as DbClient,
    redis: {} as Redis,
    storage: {} as Storage,
    ...overrides,
  });
}

const META_APP = { META_APP_ID: "app-id", META_APP_SECRET: "app-secret" } as const;
const TIKTOK_APP = {
  TIKTOK_CLIENT_KEY: "client-key",
  TIKTOK_CLIENT_SECRET: "client-secret",
} as const;

let opened: Deps[] = [];
const track = (deps: Deps) => {
  opened.push(deps);
  return deps;
};

afterEach(async () => {
  await Promise.all(opened.map((deps) => deps.close()));
  opened = [];
});

describe("the Meta configuration", () => {
  it("defaults to the hosts and version the providers default to", () => {
    const config = loadConfig({ NODE_ENV: "test", API_PUBLIC_URL: "https://api.enmo.test" });
    expect(metaConfigFrom(config)).toEqual({
      appId: null,
      appSecret: null,
      graphVersion: META_GRAPH_DEFAULT_VERSION,
      graphBaseUrl: META_GRAPH_DEFAULT_BASE_URL,
      ruploadBaseUrl: META_RUPLOAD_DEFAULT_BASE_URL,
      dialogBaseUrl: META_DIALOG_DEFAULT_BASE_URL,
    });
    expect(metaOAuthConfigFrom(config).redirectUri).toBe(
      "https://api.enmo.test/v1/oauth/meta/callback",
    );
    expect(publisherConfigFrom(config).mode).toBe("dry-run");
  });

  it("aims every Meta host at the configured base URLs", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      ...META_APP,
      META_GRAPH_BASE_URL: "http://127.0.0.1:7001",
      META_RUPLOAD_BASE_URL: "http://127.0.0.1:7002",
      META_OAUTH_DIALOG_URL: "http://127.0.0.1:7003",
      META_GRAPH_VERSION: "v27.0",
    });
    expect(metaConfigFrom(config)).toEqual({
      appId: "app-id",
      appSecret: "app-secret",
      graphVersion: "v27.0",
      graphBaseUrl: "http://127.0.0.1:7001",
      ruploadBaseUrl: "http://127.0.0.1:7002",
      dialogBaseUrl: "http://127.0.0.1:7003",
    });
  });
});

describe("the TikTok configuration", () => {
  it("defaults to TikTok's hosts, a callback on this API and an unaudited app", () => {
    const config = loadConfig({ NODE_ENV: "test", API_PUBLIC_URL: "https://api.enmo.test" });
    expect(tiktokConfigFrom(config)).toEqual({
      clientKey: null,
      clientSecret: null,
      baseUrl: TIKTOK_API_DEFAULT_BASE_URL,
      authBaseUrl: TIKTOK_AUTH_DEFAULT_BASE_URL,
      redirectUri: "https://api.enmo.test/v1/oauth/tiktok/callback",
      audited: false,
    });
  });

  it("aims TikTok's API and consent hosts at the configured base URLs", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      ...TIKTOK_APP,
      TIKTOK_BASE_URL: "http://127.0.0.1:7101",
      TIKTOK_AUTH_URL: "http://127.0.0.1:7102",
      TIKTOK_REDIRECT_URI: "https://api.enmo.test/v1/oauth/tiktok/callback",
      TIKTOK_APP_AUDITED: "true",
    });
    expect(tiktokConfigFrom(config)).toEqual({
      clientKey: "client-key",
      clientSecret: "client-secret",
      baseUrl: "http://127.0.0.1:7101",
      authBaseUrl: "http://127.0.0.1:7102",
      redirectUri: "https://api.enmo.test/v1/oauth/tiktok/callback",
      audited: true,
    });
    expect(publisherConfigFrom(config).tiktok).toEqual(tiktokConfigFrom(config));
  });
});

describe("createDeps publishers and OAuth", () => {
  it("simulates every platform in dry-run", () => {
    const deps = track(depsFor({ ...META_APP }));
    for (const publisher of Object.values(deps.publishers)) {
      expect(publisher).toBeInstanceOf(DryRunPublisher);
      expect(publisher.mode).toBe("dry-run");
    }
    expect(deps.oauth.meta).toBeInstanceOf(MetaOAuthProvider);
    expect(deps.oauth.tiktok).toBeInstanceOf(TikTokOAuthProvider);
  });

  it("publishes live on Meta once PUBLISH_MODE=live has the app credentials", () => {
    const deps = track(depsFor({ PUBLISH_MODE: "live", ...META_APP }));
    expect(deps.publishers.INSTAGRAM).toBeInstanceOf(MetaPublisher);
    expect(deps.publishers.FACEBOOK).toBeInstanceOf(MetaPublisher);
    expect(deps.publishers.INSTAGRAM.mode).toBe("live");
    // No TikTok app: TikTok stays a dry run.
    expect(deps.publishers.TIKTOK).toBeInstanceOf(DryRunPublisher);
  });

  it("publishes live on TikTok once PUBLISH_MODE=live has the TikTok app's credentials", () => {
    const deps = track(depsFor({ PUBLISH_MODE: "live", ...TIKTOK_APP }));
    expect(deps.publishers.TIKTOK).toBeInstanceOf(TikTokPublisher);
    expect(deps.publishers.TIKTOK.mode).toBe("live");
    expect(deps.publishers.INSTAGRAM).toBeInstanceOf(DryRunPublisher);
  });

  it("takes publisher and OAuth overrides for tests", () => {
    const spy: Publisher = new DryRunPublisher("FACEBOOK");
    const oauth = { name: "meta" } as OAuthProvider;
    const deps = track(depsFor({}, { publishers: { FACEBOOK: spy }, oauth: { meta: oauth } }));
    expect(deps.publishers.FACEBOOK).toBe(spy);
    expect(deps.publishers.INSTAGRAM).not.toBe(spy);
    expect(deps.oauth.meta).toBe(oauth);
    expect(deps.oauth.tiktok).toBeInstanceOf(TikTokOAuthProvider);
  });
});

describe("createDeps video assembly", () => {
  it("keeps the first clip without ffmpeg, and assembles with it once FFMPEG_PATH is set", () => {
    expect(track(depsFor({})).videoAssembler).toBeInstanceOf(NoopAssembler);
    const ffmpeg = track(depsFor({ FFMPEG_PATH: "/usr/bin/ffmpeg" })).videoAssembler;
    expect(ffmpeg).toBeInstanceOf(FfmpegAssembler);
    expect(ffmpeg.name).toBe("ffmpeg");
  });

  it("renders with Remotion only when VIDEO_ASSEMBLER=remotion, with its REMOTION_* settings", () => {
    const remotion = track(
      depsFor({
        VIDEO_ASSEMBLER: "remotion",
        FFMPEG_PATH: "/usr/bin/ffmpeg",
        REMOTION_BROWSER_EXECUTABLE: "/opt/chrome/headless_shell",
        REMOTION_CONCURRENCY: "2",
        REMOTION_TIMEOUT_MS: "90000",
      }),
    ).videoAssembler;
    expect(remotion).toBeInstanceOf(RemotionAssembler);
    expect(remotion.name).toBe("remotion");
    expect((remotion as RemotionAssembler).options).toMatchObject({
      browserExecutable: "/opt/chrome/headless_shell",
      concurrency: 2,
      timeoutMs: 90_000,
      licenseKey: null,
    });
    expect(
      track(depsFor({ VIDEO_ASSEMBLER: "noop", FFMPEG_PATH: "/usr/bin/ffmpeg" })).videoAssembler,
    ).toBeInstanceOf(NoopAssembler);
    expect(
      track(depsFor({ VIDEO_ASSEMBLER: "ffmpeg", FFMPEG_PATH: "/usr/bin/ffmpeg" })).videoAssembler,
    ).toBeInstanceOf(FfmpegAssembler);
  });

  it("takes an assembler override for tests", () => {
    const assembler: VideoAssembler = new NoopAssembler();
    expect(track(depsFor({}, { videoAssembler: assembler })).videoAssembler).toBe(assembler);
  });
});

describe("createDeps metrics providers", () => {
  const LIVE_TARGET = { dryRun: false, hasAccount: true } as const;

  it("simulates every dry-run job, account-less job and platform without an app", () => {
    const deps = track(depsFor({ ...META_APP }));
    expect(
      deps.metricsProviders.for("INSTAGRAM", { dryRun: true, hasAccount: true }),
    ).toBeInstanceOf(SyntheticMetrics);
    expect(
      deps.metricsProviders.for("FACEBOOK", { dryRun: false, hasAccount: false }),
    ).toBeInstanceOf(SyntheticMetrics);
    expect(deps.metricsProviders.for("TIKTOK", LIVE_TARGET)).toBeInstanceOf(SyntheticMetrics);
  });

  it("measures a live job through its platform's app, whatever PUBLISH_MODE says now", () => {
    const deps = track(depsFor({ ...META_APP, ...TIKTOK_APP }));
    expect(deps.metricsProviders.for("INSTAGRAM", LIVE_TARGET)).toBeInstanceOf(MetaMetrics);
    expect(deps.metricsProviders.for("FACEBOOK", LIVE_TARGET)).toBeInstanceOf(MetaMetrics);
    expect(deps.metricsProviders.for("TIKTOK", LIVE_TARGET)).toBeInstanceOf(TikTokMetrics);
    expect(metricsConfigFrom(deps.config)).toEqual({
      meta: metaConfigFrom(deps.config),
      tiktok: tiktokConfigFrom(deps.config),
    });
  });

  it("takes a picker override for tests", () => {
    const provider = new SyntheticMetrics() as MetricsProvider;
    const deps = track(depsFor({}, { metricsProviders: { for: () => provider } }));
    expect(deps.metricsProviders.for("INSTAGRAM", LIVE_TARGET)).toBe(provider);
  });
});
