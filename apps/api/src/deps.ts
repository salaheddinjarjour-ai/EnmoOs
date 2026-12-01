import { createLlm, type LlmClient, type LlmConfig } from "@enmo/agents";
import { createPrisma, type DbClient } from "@enmo/db";
import type { BuildInfo } from "@enmo/shared";
import {
  createClipCutter,
  createMetaOAuthProvider,
  createMetricsProvider,
  createPublisher,
  createStorage,
  createTikTokOAuthProvider,
  createTranscriptionProvider,
  createVideoAssembler,
  createVisualProvider,
  type ClipCutter,
  type MetaConfig,
  type MetaOAuthConfig,
  type MetricsConfig,
  type MetricsProvider,
  type MetricsTargetMode,
  type OAuthProvider,
  type Publisher,
  type PublisherConfig,
  type Storage,
  type StorageConfig,
  type TikTokConfig,
  type TranscriptionConfig,
  type TranscriptionProvider,
  type VideoAssembler,
  type VideoAssemblerConfig,
  type VisualProvider,
  type VisualProviderConfig,
} from "@enmo/providers";
import { Platform, realtimeRedisChannel } from "@enmo/shared";
import type { Redis } from "ioredis";
import type { Config } from "./config";
import { closeRedis, createRedisConnection } from "./jobs/connection";
import { createJobQueues, type JobQueues } from "./jobs/queues";
import { systemClock, type Clock } from "./lib/clock";
import { createTokenCipher, type TokenCipher } from "./lib/crypto";
import { createLogger, type Logger } from "./lib/logger";
import { createSiteFetcher, type SiteFetcher } from "./lib/safe-fetch";
import { createRealtimePublisher, type RealtimePublisher } from "./realtime/publisher";
import { readBuildInfo } from "./services/health/build";

/*
 * The process-wide dependency container. Routes read it as `app.deps` (or `request.server.deps`),
 * services, orchestrator modules and job processors take it as their first argument.
 */

/**
 * One publisher per platform, as PUBLISH_MODE and the platform's credentials allow (DESIGN §F):
 * the live publisher (`mode: "live"`) or a DryRunPublisher. A PublishJob is a dry run unless its
 * platform's publisher is live and the client has an account there: forecast when it is scheduled,
 * settled when it starts publishing (PublishJob.dryRun, publishing/publish-service.ts); a job
 * settled as a dry run always runs through a DryRunPublisher.
 */
export type Publishers = Readonly<Record<Platform, Publisher>>;

/** The OAuth providers behind /v1/oauth/{provider}/* (and tick.tokens' checks and refreshes). */
export interface OAuthProviders {
  readonly meta: OAuthProvider;
  readonly tiktok: OAuthProvider;
}

/**
 * Picks the MetricsProvider for one published variant (DESIGN §F "Metrics"): SyntheticMetrics when
 * its PublishJob was a dry run, has no account or its platform has no app credentials, otherwise
 * the platform's live provider (HTTP through deps.fetch, against the META_* / TIKTOK_* URLs).
 * Picking does no I/O.
 */
export interface MetricsProviders {
  for(platform: Platform, target: MetricsTargetMode): MetricsProvider;
}

export interface Deps {
  readonly config: Config;
  /** The packaged build that is running (ENMO_BUILD_FILE); null on a server not packaged. */
  readonly build: BuildInfo | null;
  /** When this process started. */
  readonly startedAt: Date;
  readonly prisma: DbClient;
  /** General-purpose client: OAuth state, readiness, realtime PUBLISH. BullMQ has its own. */
  readonly redis: Redis;
  readonly clock: Clock;
  readonly logger: Logger;
  /** AES-256-GCM for SocialAccount tokens (TOKEN_ENC_KEY): routes, OAuth and publishers share it. */
  readonly tokenCipher: TokenCipher;
  /** LLM_PROVIDER's client (MockLlm or Anthropic); agents run through @enmo/agents runAgent. */
  readonly llm: LlmClient;
  /** Producer side of the BullMQ queues; connects on first enqueue. */
  readonly queues: JobQueues;
  /** RealtimeEvent row + Redis PUBLISH, from the API and the worker alike. */
  readonly realtime: RealtimePublisher;
  /** VISUAL_PROVIDER's renderer (MockProvider or HiggsfieldProvider). */
  readonly visual: VisualProvider;
  /** STORAGE_DRIVER's file store (local disk served at /files/*, or R2). */
  readonly storage: Storage;
  /**
   * Joins a video variant's scene clips (DESIGN §F "Adapter formats"), as VIDEO_ASSEMBLER says:
   * by default FfmpegAssembler when FFMPEG_PATH is set, else the NoopAssembler (first clip,
   * overlays kept as metadata); RemotionAssembler (the animated EnmoReel) when chosen.
   */
  readonly videoAssembler: VideoAssembler;
  /**
   * Cuts a captioned 9:16 short out of an uploaded recording (Phase 2, unit G): the ffmpeg cutter
   * when FFMPEG_PATH is set, else one that says this server has no video engine.
   */
  readonly clipCutter: ClipCutter;
  /**
   * Outbound HTTP for providers and render downloads (DESIGN §F: all of it goes through an
   * injected fetch, so tests aim it at fakes). The global fetch unless overridden.
   */
  readonly fetch: typeof globalThis.fetch;
  /** TRANSCRIPTION_PROVIDER's speech-to-text (the mock unless an OpenAI-compatible API is set). */
  readonly transcription: TranscriptionProvider;
  /**
   * Reads a client's public website for its brand kit (Phase 2, unit D): https only, public
   * addresses only, size and time limits (lib/safe-fetch.ts). The one place the server fetches a
   * URL a person typed; tests pass a fake.
   */
  readonly siteFetcher: SiteFetcher;
  /** Publishers by platform; construction does no I/O, so dry-run setups never touch a network. */
  readonly publishers: Publishers;
  /** OAuth providers by name (their HTTP goes through `fetch` against the META_* / TIKTOK_* URLs). */
  readonly oauth: OAuthProviders;
  /** tick.metrics' and the baseline refresh's measuring side, per published variant. */
  readonly metricsProviders: MetricsProviders;
  /** Releases what createDeps opened; injected overrides are left to their owner. */
  close(): Promise<void>;
}

export interface DepsOverrides extends Partial<
  Pick<
    Deps,
    | "prisma"
    | "redis"
    | "clock"
    | "logger"
    | "llm"
    | "realtime"
    | "visual"
    | "storage"
    | "fetch"
    | "videoAssembler"
    | "clipCutter"
    | "transcription"
    | "siteFetcher"
  >
> {
  /** Replaces BULLMQ_PREFIX for this container's queues (and the workers started from it). */
  queuePrefix?: string;
  /** Replaces the publisher of each platform listed (e.g. a spy); the others follow the config. */
  publishers?: Partial<Record<Platform, Publisher>>;
  /** Replaces the OAuth providers listed. */
  oauth?: Partial<OAuthProviders>;
  /** Replaces how metrics providers are picked (e.g. a spy, or a fixed SyntheticMetrics). */
  metricsProviders?: MetricsProviders;
}

/** The general-purpose client (lazy: nothing connects until the first command). */
export function createRedis(url: string, logger: Logger): Redis {
  return createRedisConnection(url, "general", logger);
}

/** Everything createLlm needs, taken from the config and never from process.env. */
export function llmConfigFrom(config: Config): LlmConfig {
  return {
    provider: config.LLM_PROVIDER,
    apiKey: config.ANTHROPIC_API_KEY ?? null,
    model: config.ANTHROPIC_MODEL,
    baseUrl: config.ENMO_ANTHROPIC_BASE_URL,
    faults: config.MOCK_LLM_FAULTS ?? null,
    mockDelayMs: config.MOCK_LLM_DELAY_MS,
  };
}

/** Everything createVisualProvider needs, taken from the config. */
export function visualProviderConfigFrom(config: Config): VisualProviderConfig {
  return {
    provider: config.VISUAL_PROVIDER,
    higgsfield: {
      keyId: config.HIGGSFIELD_KEY_ID ?? null,
      keySecret: config.HIGGSFIELD_KEY_SECRET ?? null,
      baseUrl: config.HIGGSFIELD_BASE_URL,
      imageModel: config.HIGGSFIELD_IMAGE_MODEL ?? null,
      videoModel: config.HIGGSFIELD_VIDEO_MODEL ?? null,
      maxInFlight: config.HIGGSFIELD_MAX_IN_FLIGHT,
      imageQuality: config.HIGGSFIELD_IMAGE_QUALITY ?? null,
    },
  };
}

/** Everything createStorage needs, taken from the config. */
export function storageConfigFrom(config: Config): StorageConfig {
  return {
    driver: config.STORAGE_DRIVER,
    publicBaseUrl:
      config.STORAGE_DRIVER === "r2" ? config.R2_PUBLIC_BASE_URL : config.PUBLIC_ASSET_BASE_URL,
    localDir: config.STORAGE_LOCAL_DIR,
    r2: {
      accountId: config.R2_ACCOUNT_ID ?? null,
      accessKeyId: config.R2_ACCESS_KEY_ID ?? null,
      secretAccessKey: config.R2_SECRET_ACCESS_KEY ?? null,
      bucket: config.R2_BUCKET ?? null,
      privateBucket: config.R2_PRIVATE_BUCKET ?? null,
      endpoint: config.R2_ENDPOINT ?? null,
    },
  };
}

/** Everything createTranscriptionProvider needs, taken from the config. */
export function transcriptionConfigFrom(config: Config): TranscriptionConfig {
  return {
    provider: config.TRANSCRIPTION_PROVIDER,
    apiUrl: config.TRANSCRIPTION_API_URL ?? null,
    apiKey: config.TRANSCRIPTION_API_KEY ?? null,
    model: config.TRANSCRIPTION_MODEL,
    ffmpegPath: config.FFMPEG_PATH ?? null,
  };
}

/** META_*: shared by the publisher, OAuth and (Phase 6) metrics. */
export function metaConfigFrom(config: Config): MetaConfig {
  return {
    appId: config.META_APP_ID ?? null,
    appSecret: config.META_APP_SECRET ?? null,
    graphVersion: config.META_GRAPH_VERSION,
    graphBaseUrl: config.META_GRAPH_BASE_URL,
    ruploadBaseUrl: config.META_RUPLOAD_BASE_URL,
    dialogBaseUrl: config.META_OAUTH_DIALOG_URL,
  };
}

/** TIKTOK_*: shared by the publisher, OAuth and (Phase 6) metrics. */
export function tiktokConfigFrom(config: Config): TikTokConfig {
  return {
    clientKey: config.TIKTOK_CLIENT_KEY ?? null,
    clientSecret: config.TIKTOK_CLIENT_SECRET ?? null,
    baseUrl: config.TIKTOK_BASE_URL,
    authBaseUrl: config.TIKTOK_AUTH_URL,
    redirectUri: config.TIKTOK_REDIRECT_URI,
    audited: config.TIKTOK_APP_AUDITED,
  };
}

/** Everything createVideoAssembler needs, taken from the config. */
export function videoAssemblerConfigFrom(config: Config): VideoAssemblerConfig {
  return {
    assembler: config.VIDEO_ASSEMBLER,
    ffmpegPath: config.FFMPEG_PATH ?? null,
    remotion: {
      browserExecutable: config.REMOTION_BROWSER_EXECUTABLE ?? null,
      concurrency: config.REMOTION_CONCURRENCY,
      timeoutMs: config.REMOTION_TIMEOUT_MS,
      licenseKey: config.REMOTION_LICENSE_KEY ?? null,
    },
  };
}

/** Everything createPublisher needs, taken from the config. */
export function publisherConfigFrom(config: Config): PublisherConfig {
  return {
    mode: config.PUBLISH_MODE,
    meta: metaConfigFrom(config),
    tiktok: tiktokConfigFrom(config),
  };
}

/** Everything createMetricsProvider needs, taken from the config. */
export function metricsConfigFrom(config: Config): MetricsConfig {
  return { meta: metaConfigFrom(config), tiktok: tiktokConfigFrom(config) };
}

/** Everything createMetaOAuthProvider needs, taken from the config. */
export function metaOAuthConfigFrom(config: Config): MetaOAuthConfig {
  return { ...metaConfigFrom(config), redirectUri: config.META_REDIRECT_URI };
}

function createPublishers(
  config: Config,
  fetch: typeof globalThis.fetch,
  overrides: Partial<Record<Platform, Publisher>> = {},
): Publishers {
  const publisherConfig = publisherConfigFrom(config);
  const entries = Platform.options.map(
    (platform) =>
      [
        platform,
        overrides[platform] ?? createPublisher(platform, publisherConfig, { fetch }),
      ] as const,
  );
  return Object.freeze(Object.fromEntries(entries) as Record<Platform, Publisher>);
}

export function createDeps(config: Config, overrides: DepsOverrides = {}): Deps {
  const logger = overrides.logger ?? createLogger({ level: config.LOG_LEVEL, name: "enmo-api" });
  const prisma =
    overrides.prisma ?? createPrisma(config.DATABASE_URL, { max: config.DATABASE_POOL_MAX });
  const redis = overrides.redis ?? createRedis(config.REDIS_URL, logger);
  const clock = overrides.clock ?? systemClock;
  const tokenCipher = createTokenCipher(config.TOKEN_ENC_KEY);
  const llm = overrides.llm ?? createLlm(llmConfigFrom(config));
  const fetch = overrides.fetch ?? globalThis.fetch;
  // No provider does I/O at construction; a misconfigured one fails on its first call.
  const visual =
    overrides.visual ?? createVisualProvider(visualProviderConfigFrom(config), { fetch });
  const storage = overrides.storage ?? createStorage(storageConfigFrom(config));
  const transcription =
    overrides.transcription ??
    createTranscriptionProvider(transcriptionConfigFrom(config), { fetch });
  const siteFetcher = overrides.siteFetcher ?? createSiteFetcher();
  const publishers = createPublishers(config, fetch, overrides.publishers);
  const videoAssembler =
    overrides.videoAssembler ??
    createVideoAssembler(videoAssemblerConfigFrom(config), { storage, fetch });
  const clipCutter =
    overrides.clipCutter ??
    createClipCutter(
      { ffmpegPath: config.FFMPEG_PATH ?? null },
      { storage, maxRecordingBytes: config.UPLOAD_MAX_BYTES },
    );
  const oauth: OAuthProviders = Object.freeze({
    meta: overrides.oauth?.meta ?? createMetaOAuthProvider(metaOAuthConfigFrom(config), { fetch }),
    tiktok:
      overrides.oauth?.tiktok ??
      // Token expiries count from the API's clock, which every expiry check reads.
      createTikTokOAuthProvider(tiktokConfigFrom(config), { fetch, now: () => clock.now() }),
  });
  const metricsConfig = metricsConfigFrom(config);
  const metricsProviders: MetricsProviders = overrides.metricsProviders ?? {
    for: (platform, target) => createMetricsProvider(platform, metricsConfig, { fetch }, target),
  };
  const queues = createJobQueues({
    redisUrl: config.REDIS_URL,
    prefix: overrides.queuePrefix ?? config.BULLMQ_PREFIX,
    logger,
  });
  const realtime =
    overrides.realtime ??
    createRealtimePublisher({
      prisma,
      redis,
      logger,
      redisChannel: realtimeRedisChannel(config.BULLMQ_PREFIX),
    });

  let closing: Promise<void> | undefined;
  const close = (): Promise<void> =>
    (closing ??= (async () => {
      const tasks: Promise<unknown>[] = [queues.close()];
      if (!overrides.redis) tasks.push(closeRedis(redis));
      if (!overrides.prisma) tasks.push(prisma.$disconnect());
      const results = await Promise.allSettled(tasks);
      for (const result of results) {
        if (result.status === "rejected")
          logger.warn({ err: result.reason }, "error while closing deps");
      }
    })());

  return {
    config,
    build: readBuildInfo(config.ENMO_BUILD_FILE, logger),
    startedAt: new Date(),
    prisma,
    redis,
    clock,
    logger,
    tokenCipher,
    llm,
    queues,
    realtime,
    visual,
    storage,
    videoAssembler,
    clipCutter,
    transcription,
    siteFetcher,
    fetch,
    publishers,
    oauth,
    metricsProviders,
    close,
  };
}
