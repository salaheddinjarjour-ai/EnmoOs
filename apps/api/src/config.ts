import { EFFORT_LEVELS, parseMockFaults, type Effort } from "@enmo/agents";
import {
  AgentName,
  BASELINE_WINDOW_DAYS as DEFAULT_BASELINE_WINDOW_DAYS,
  DEFAULT_LLM_MODEL,
  DEFAULT_READER_MODEL,
  Email,
  LlmProviderName,
  MAX_DESIGN_ITERATIONS as DEFAULT_MAX_DESIGN_ITERATIONS,
  MAX_QA_REVISIONS as DEFAULT_MAX_QA_REVISIONS,
  MAX_VISUAL_REGENERATIONS as DEFAULT_MAX_VISUAL_REGENERATIONS,
  METRIC_CAPTURE_AGES,
  NewPassword,
  orderPipelineActions,
  PipelineAction,
  PublishMode,
  RESCORE_AGE_HOURS,
  SCORE_AGE_HOURS,
  StorageDriver,
  TranscriptionProviderName,
  UPLOAD_DEFAULT_MAX_BYTES,
  VideoAssemblerName,
  VisualProviderName,
} from "@enmo/shared";
import { z } from "zod";
import { LOG_LEVELS } from "./lib/logger";
import { isTrustedProxyEntry, TRUSTED_PROXY_NAMES } from "./lib/trusted-proxies";

/*
 * The API's whole runtime configuration (DESIGN §H). Parsed once at boot by server.ts / worker.ts
 * and handed around through Deps; nothing else reads process.env.
 */

/** Used when NODE_ENV=test and TOKEN_ENC_KEY is unset. Never accepted in any other mode. */
export const TEST_TOKEN_ENC_KEY = Buffer.alloc(32, 0x5a).toString("base64");

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

/** Every plan drafts copy and ends in Manager QA, which opens the approval round. */
export const REQUIRED_PIPELINE_ACTIONS: readonly PipelineAction[] = ["write", "qa"];

/**
 * The whole pipeline (Phase 6): the Strategist's pillars, angles and hooks for the campaign, then
 * per post copy, the Visual Director's masters, the Adapter's native platform variants and Manager
 * QA.
 */
export const DEFAULT_PIPELINE_ACTIONS: readonly PipelineAction[] = [
  "strategy",
  "write",
  "direct",
  "adapt",
  "qa",
];

/** tick.analyst's schedule: Mondays 06:00 UTC (DESIGN §D), after the weekend's posts settle. */
export const DEFAULT_ANALYST_CRON = "0 6 * * 1";

/** The longest capture checkpoint METRICS_CAPTURE_AGES may name: 60 days after publishing. */
export const METRICS_CAPTURE_AGE_MAX_HOURS = 60 * 24;

/**
 * Where the API serves STORAGE_DRIVER=local files: unversioned, because the URL is stored on every
 * Asset row (and handed to Meta/TikTok), so it must not change when the API's version does.
 */
export const LOCAL_FILES_PATH = "/files";

/** Where the API receives Meta's OAuth redirect (routes/oauth-meta.ts serves it). */
export const META_OAUTH_CALLBACK_PATH = "/v1/oauth/meta/callback";

/** Where the API receives TikTok's OAuth redirect (routes/oauth-tiktok.ts serves it). */
export const TIKTOK_OAUTH_CALLBACK_PATH = "/v1/oauth/tiktok/callback";

/** sharp's JPEG quality for the Adapter's frames (ADAPT_JPEG_QUALITY's default). */
export const DEFAULT_ADAPT_JPEG_QUALITY = 90;

/** Public base of the R2 bucket's custom domain (DESIGN §F). */
export const DEFAULT_R2_PUBLIC_BASE_URL = "https://assets.enmo.marketing";

/**
 * The BullMQ queues, in the order a process starts them (jobs/queues.ts re-exports them): LLM
 * work, media (renders, frames, video, clips), and publishing with the ticks.
 */
export const QUEUE_NAMES = ["agents", "media", "ops"] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

const bool = (fallback: boolean) => z.stringbool().default(fallback);
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const secret = z.string().trim().min(1);

const EffortLevel = z.enum(EFFORT_LEVELS);

const HttpUrl = z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, ""));
/** Taken verbatim: OAuth providers compare the redirect URI byte for byte with the registered one. */
const ExactHttpUrl = z.url({ protocol: /^https?$/ });

/** localhost, 127.0.0.0/8 and ::1: a server on this machine, where nothing crosses a network. */
function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

/** An HTTP(S) base URL that is https, except for a server on this machine (a local Whisper). */
const SecureHttpUrl = HttpUrl.refine((url) => {
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" || isLoopbackHost(hostname);
}, "must be https (plain http is only allowed for a server on localhost, 127.0.0.1 or [::1])");

const Origin = z.string().refine((value) => {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
}, "Expected an exact origin such as https://app.enmo.marketing (no path or trailing slash)");

function commaList<T extends z.ZodType<unknown, string>>(item: T) {
  return z
    .string()
    .transform((value) =>
      value
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).min(1));
}

/*
 * Who the client is (lib/trusted-proxies.ts): proxy addresses/CIDRs and names, a hop count, or
 * true/false. Production lists Render's own hops and names Cloudflare
 * (`loopback,uniquelocal,cloudflare`): X-Forwarded-For is believed only from our own hops, and
 * CF-Connecting-IP only from a Cloudflare edge. `true` believes the left-most X-Forwarded-For entry,
 * which the client writes itself, so it would let anyone pick their IP and dodge the per-IP login
 * limit; production refuses it.
 */
const TrustProxy = z.union([
  z
    .string()
    .regex(/^\d{1,2}$/)
    .transform(Number),
  z.enum(["true", "false"]).transform((value) => value === "true"),
  commaList(
    z
      .string()
      .refine(
        isTrustedProxyEntry,
        `Expected an IP address, a CIDR range or one of ${TRUSTED_PROXY_NAMES.join(", ")}`,
      ),
  ),
]);

/*
 * A standard five-field cron expression (minute hour day-of-month month day-of-week), read in UTC.
 * Only its shape is checked here; BullMQ's parser rejects an impossible schedule when the worker
 * registers it.
 */
const CRON_FIELD = /^[0-9A-Za-z*?/,#LW-]+$/;
const CronExpression = z
  .string()
  .trim()
  .refine((value) => {
    const fields = value.split(/\s+/);
    return fields.length === 5 && fields.every((field) => CRON_FIELD.test(field));
  }, 'Expected a five-field cron expression such as "0 6 * * 1" (UTC)');

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Defaults to "silent" under test, "info" otherwise. */
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  /**
   * The packaged build's stamp (build.json, written by scripts/hostinger-package.mjs). The start
   * file sets it; unset on a server that was not packaged, which then reports no build.
   */
  ENMO_BUILD_FILE: z.string().trim().min(1).optional(),
  /**
   * What the start file did before the API booted (migrations, the ffmpeg check), and the starts
   * that never got as far as the API. The start file sets it (deploy/hostinger/api-start.mjs).
   */
  ENMO_BOOT_REPORT_FILE: z.string().trim().min(1).optional(),

  // ── Server ──
  HOST: z.string().default("0.0.0.0"),
  PORT: int(1, 65_535).default(4000),
  /** Public base URL of this API (OAuth callbacks, local file URLs). Defaults to localhost:PORT. */
  API_PUBLIC_URL: HttpUrl.optional(),
  /** Proxies to believe about the client's IP, so rate limits and audit rows see clients. */
  TRUST_PROXY: TrustProxy.default(false),
  /**
   * Shared with the web Worker's EDGE_PROXY_SECRET. The Worker forwards the browser's API calls
   * (same-origin mode) and names the visitor in X-Enmo-Client-IP; the header is believed only when
   * X-Enmo-Edge-Auth carries this secret. Unset: the header is ignored.
   */
  EDGE_PROXY_SECRET: z.string().trim().min(32).optional(),
  /** Exact web origins allowed by CORS and the CSRF origin check. The first is the web app URL. */
  APP_ORIGINS: commaList(Origin).default(["http://localhost:3000"]),
  // ── Design workspace (OpenDesign through ENMO's gateway, apps/api/src/design) ──
  /**
   * The pinned OpenDesign daemon, on loopback: `http://127.0.0.1:7461`. Unset: the Design
   * workspace is not available on this server.
   */
  OPEN_DESIGN_URL: HttpUrl.optional(),
  /**
   * The port the gateway listens on, beside the API. The OpenDesign UI must sit at the root of
   * its own origin, so the gateway is its own listener, never a path of the API.
   */
  DESIGN_GATEWAY_PORT: int(1, 65_535).default(4100),
  /** The origin the web app frames; defaults to http://localhost:DESIGN_GATEWAY_PORT. */
  DESIGN_GATEWAY_ORIGIN: Origin.optional(),
  /** e.g. ".enmo.marketing"; unset → host-only cookie (local dev). */
  COOKIE_DOMAIN: z.string().trim().min(1).optional(),
  /** Defaults to true in production. */
  COOKIE_SECURE: z.stringbool().optional(),
  /**
   * A plan of at most this many posts starts by itself, without waiting for someone to approve it
   * (each post still waits for approval). 0 asks every time; a production server defaults to 3.
   */
  AUTO_START_MAX_POSTS: z.coerce.number().int().nonnegative().optional(),
  /**
   * When a shot is still weak after its regenerations, keep its best take and send the post on to
   * review instead of stopping the campaign to ask. A production server defaults to true.
   */
  ACCEPT_WEAK_TAKES: z.stringbool().optional(),
  /**
   * Whether dry-run posts count in Results, alerts, the growth chart and the Analyst's learnings.
   * Their numbers are invented (SyntheticMetrics), so a production server leaves them out unless
   * this is set; development and tests keep them, to exercise the learning loop without accounts.
   */
  SHOW_SIMULATED_RESULTS: z.stringbool().optional(),
  SESSION_TTL_DAYS: int(1, 365).default(30),

  // ── Data ──
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "Expected a postgresql:// URL")
    .default("postgresql://postgres@127.0.0.1:54329/enmo_dev"),
  /**
   * The most database connections this process holds. Every API process on the host counts
   * against the database's own limit (Supabase's free session pooler allows about 15), and a host
   * may run more than one process of the same app.
   */
  DATABASE_POOL_MAX: int(1, 100).default(10),
  REDIS_URL: z
    .string()
    .regex(/^rediss?:\/\//, "Expected a redis:// or rediss:// URL")
    .default("redis://127.0.0.1:63799"),
  BULLMQ_PREFIX: z
    .string()
    .regex(/^[A-Za-z0-9:_-]{1,64}$/)
    .default("enmo"),
  /**
   * Seconds an idle BullMQ worker blocks waiting for jobs. Defaults to 20 in production, which
   * keeps Upstash command costs down, and 5 elsewhere.
   */
  BULLMQ_DRAIN_DELAY_SEC: int(1, 300).optional(),
  /** Run the queue consumers inside the API process (dev, Render free tier). */
  EMBEDDED_WORKER: bool(false),
  SCHEDULERS_ENABLED: bool(true),
  /**
   * The queues this process consumes when it runs workers (EMBEDDED_WORKER=true, or the worker
   * entrypoint): any of agents, media and ops; all three unless told otherwise. A render worker
   * on another machine takes `media` alone and the API it pairs with keeps `agents,ops`, so a
   * render never runs where there is no video engine (docs/RENDER_WORKER.md).
   */
  WORKER_QUEUES: commaList(z.enum(QUEUE_NAMES)).optional(),

  // ── LLM ──
  /** Defaults to "anthropic" when ANTHROPIC_API_KEY is set, else "mock". */
  LLM_PROVIDER: LlmProviderName.optional(),
  ANTHROPIC_API_KEY: secret.optional(),
  /** Deliberately not ANTHROPIC_BASE_URL, so a developer shell's value is never picked up. */
  ENMO_ANTHROPIC_BASE_URL: HttpUrl.default("https://api.anthropic.com"),
  ANTHROPIC_MODEL: z.string().trim().min(1).default(DEFAULT_LLM_MODEL),
  /**
   * The model that reads each message in a conversation and improves a request (MANAGER.read and
   * MANAGER.improve), while the person waits for it.
   */
  READER_MODEL: z.string().trim().min(1).default(DEFAULT_READER_MODEL),
  /** Daily input+output token budget across all agents (UTC day). */
  DAILY_TOKEN_CAP: int(0, Number.MAX_SAFE_INTEGER).default(2_000_000),
  AGENT_CONCURRENCY: int(1, 64).default(4),
  MEDIA_CONCURRENCY: int(1, 64).default(4),
  /**
   * Per-post actions the Manager may plan, in any order; widened phase by phase as their agents
   * arrive (Phase 3 adds direct, Phase 5 adapt, Phase 6 strategy).
   */
  PIPELINE_ACTIONS: commaList(PipelineAction).default([...DEFAULT_PIPELINE_ACTIONS]),
  /** Automatic QA → revision loops per post before it goes to humans with qaNotes anyway. */
  MAX_QA_REVISIONS: int(0, 3).default(DEFAULT_MAX_QA_REVISIONS),

  // ── Learning loop ──
  /**
   * Hours after publishing at which each variant's metrics are captured (Instagram stories are
   * captured once at 20h whatever this says). Must include the scoring checkpoints, 72 and 168.
   */
  METRICS_CAPTURE_AGES: commaList(
    z
      .string()
      .regex(/^\d+$/, "Expected whole hours")
      .transform(Number)
      .pipe(z.int().min(1).max(METRICS_CAPTURE_AGE_MAX_HOURS)),
  ).default([...METRIC_CAPTURE_AGES]),
  /** When tick.analyst runs the weekly Analyst for every client, as a five-field cron in UTC. */
  ANALYST_CRON: CronExpression.default(DEFAULT_ANALYST_CRON),
  /** Days of scored posts the weekly Analyst reads, ending with the analysed week's Sunday. */
  ANALYST_LOOKBACK_DAYS: int(1, 90).default(7),
  /** The trailing window an account's baseline engagement rate averages over. */
  BASELINE_WINDOW_DAYS: int(7, 365).default(DEFAULT_BASELINE_WINDOW_DAYS),
  /** MockLlm fault injection, e.g. "COPYWRITER.write:invalid*2,VISUAL_DIRECTOR.review:weak*3". */
  MOCK_LLM_FAULTS: z.string().trim().min(1).optional(),
  /** MockLlm latency per call, so local demos show progress arriving live instead of at once. */
  MOCK_LLM_DELAY_MS: int(0, 60_000).default(0),
  /**
   * How often a running agent's new thinking and writing go out live (agent.stream, the activity
   * drawer); each flush is one PUBLISH plus one buffer write. 0 turns live streaming off.
   */
  AGENT_STREAM_FLUSH_MS: int(0, 10_000).default(400),
  /** `output_config.effort` for every action of one agent, over the DESIGN §C defaults. */
  AGENT_EFFORT_MANAGER: EffortLevel.optional(),
  AGENT_EFFORT_STRATEGIST: EffortLevel.optional(),
  AGENT_EFFORT_COPYWRITER: EffortLevel.optional(),
  AGENT_EFFORT_VISUAL_DIRECTOR: EffortLevel.optional(),
  AGENT_EFFORT_ADAPTER: EffortLevel.optional(),
  AGENT_EFFORT_ANALYST: EffortLevel.optional(),
  AGENT_EFFORT_PUBLISHER: EffortLevel.optional(),
  AGENT_EFFORT_MEDIA_BUYER: EffortLevel.optional(),
  /**
   * Per-agent model overrides (AGENT_MODEL_<AGENT>, e.g. claude-opus-5-5 for the Strategist and
   * the Copywriter); unset agents use ANTHROPIC_MODEL.
   */
  AGENT_MODEL_MANAGER: z.string().trim().min(1).optional(),
  AGENT_MODEL_STRATEGIST: z.string().trim().min(1).optional(),
  AGENT_MODEL_COPYWRITER: z.string().trim().min(1).optional(),
  AGENT_MODEL_VISUAL_DIRECTOR: z.string().trim().min(1).optional(),
  AGENT_MODEL_ADAPTER: z.string().trim().min(1).optional(),
  AGENT_MODEL_ANALYST: z.string().trim().min(1).optional(),
  AGENT_MODEL_PUBLISHER: z.string().trim().min(1).optional(),
  AGENT_MODEL_MEDIA_BUYER: z.string().trim().min(1).optional(),

  // ── Visuals ──
  VISUAL_PROVIDER: VisualProviderName.default("mock"),
  /** The pair as Higgsfield hands it out, "<key id>:<key secret>"; or set the two keys below. */
  HIGGSFIELD_CREDENTIALS: secret
    .regex(/^[^:\s]+:[^:\s]+$/, 'Expected "<key id>:<key secret>"')
    .optional(),
  HIGGSFIELD_KEY_ID: secret.optional(),
  HIGGSFIELD_KEY_SECRET: secret.optional(),
  HIGGSFIELD_BASE_URL: HttpUrl.default("https://api.higgsfield.ai"),
  HIGGSFIELD_IMAGE_MODEL: z.string().trim().min(1).optional(),
  HIGGSFIELD_VIDEO_MODEL: z.string().trim().min(1).optional(),
  /** The quality tier for image models that have one (Marketing Studio). Unset: high. */
  HIGGSFIELD_IMAGE_QUALITY: z.enum(["low", "medium", "high", "xhigh", "max"]).optional(),
  /**
   * How many renders the Higgsfield account runs at once (its concurrency limit, shown in the
   * Higgsfield Console; it grows with the account's recent top-ups). Renders past it wait in our
   * queue instead of waiting at Higgsfield, where ENMO's poll window would run out on them.
   */
  HIGGSFIELD_MAX_IN_FLIGHT: int(1, 100).default(2),
  /**
   * The ffmpeg binary for multi-scene video assembly (VideoAssembler "ffmpeg"); without it the
   * NoopAssembler keeps each video variant's first clip and the overlays stay metadata.
   */
  FFMPEG_PATH: z.string().trim().min(1).optional(),
  /**
   * The video engine: auto (ffmpeg when FFMPEG_PATH is set, else noop), noop, ffmpeg (needs
   * FFMPEG_PATH) or remotion (@enmo/motion's animated EnmoReel, rendered in a headless Chromium).
   */
  VIDEO_ASSEMBLER: z.enum(["auto", ...VideoAssemblerName.options]).default("auto"),
  /** The Chromium or Chrome Headless Shell Remotion drives; unset, Remotion downloads its own. */
  REMOTION_BROWSER_EXECUTABLE: z.string().trim().min(1).optional(),
  /** Frames one Remotion render draws in parallel (browser tabs). */
  REMOTION_CONCURRENCY: int(1, 16).default(1),
  /** How long one Remotion render may take before it is abandoned (and retried). */
  REMOTION_TIMEOUT_MS: int(10_000, 3_600_000).default(180_000),
  /** A Remotion company licence key (remotion.dev/license); renders are then reported to Remotion. */
  REMOTION_LICENSE_KEY: secret.optional(),
  /** sharp's JPEG quality (1-100) for the Adapter's platform frames. */
  ADAPT_JPEG_QUALITY: int(1, 100).default(DEFAULT_ADAPT_JPEG_QUALITY),
  /**
   * Weak takes of one shot the Visual Director may regenerate before it escalates. The spec's cost
   * guard is at most 2 (MASTER_PLAN §02), so this may only lower it; the review is told the value.
   */
  MAX_VISUAL_REGENERATIONS: int(0, DEFAULT_MAX_VISUAL_REGENERATIONS).default(
    DEFAULT_MAX_VISUAL_REGENERATIONS,
  ),
  /**
   * Weak compositions of one reel the Designer may compose again (each time with the design
   * review's notes) before the adapt task escalates (ADR-0005). The shared constant caps it at 2,
   * so this may only lower it; the review is told the value.
   */
  MAX_DESIGN_ITERATIONS: int(0, DEFAULT_MAX_DESIGN_ITERATIONS).default(
    DEFAULT_MAX_DESIGN_ITERATIONS,
  ),
  /**
   * Delay before the first render.poll of a job; later polls back off to at most 10 seconds
   * (DESIGN §D: 3-10s). Tests shorten it so MockProvider's two polls take milliseconds.
   */
  RENDER_POLL_DELAY_MS: int(10, 10_000).default(3_000),

  // ── Storage ──
  STORAGE_DRIVER: StorageDriver.default("local"),
  /** The local driver's directory, relative to the process's working directory. */
  STORAGE_LOCAL_DIR: z.string().trim().min(1).default(".data/assets"),
  /**
   * Render's disk is ephemeral (every deploy and restart wipes it) and Meta/TikTok fetch media by
   * public URL, so production refuses the local driver unless this says the disk is durable.
   */
  ALLOW_LOCAL_STORAGE_IN_PRODUCTION: bool(false),
  /**
   * With STORAGE_DRIVER=r2: keep serving GET /files/* from STORAGE_LOCAL_DIR, so the files stored
   * on this disk before the move to R2 stay at the URLs their rows carry. New files go to R2.
   */
  SERVE_LOCAL_FILES: bool(false),
  /** The local driver's public base; defaults to API_PUBLIC_URL + /files (served by this API). */
  PUBLIC_ASSET_BASE_URL: HttpUrl.optional(),
  R2_ACCOUNT_ID: secret.optional(),
  R2_ACCESS_KEY_ID: secret.optional(),
  R2_SECRET_ACCESS_KEY: secret.optional(),
  R2_BUCKET: z.string().trim().min(1).optional(),
  /**
   * A second bucket, with no public domain, for client recordings and the clips cut from them (the
   * same credentials and endpoint). Without it, STORAGE_DRIVER=r2 keeps them in R2_BUCKET under
   * their random keys and GET /v1/capabilities says footage is not private.
   */
  R2_PRIVATE_BUCKET: z.string().trim().min(1).optional(),
  /** Overrides https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com (tests, S3-compatible stores). */
  R2_ENDPOINT: HttpUrl.optional(),
  /** The bucket's public domain, which every R2 asset URL starts with. */
  R2_PUBLIC_BASE_URL: HttpUrl.default(DEFAULT_R2_PUBLIC_BASE_URL),

  // ── Uploads and transcripts (Phase 2, unit B) ──
  /** The most one upload may be; each kind has its own, lower, cap too (UPLOAD_LIMITS). */
  UPLOAD_MAX_BYTES: int(1, Number.MAX_SAFE_INTEGER).default(UPLOAD_DEFAULT_MAX_BYTES),
  /**
   * Where tus keeps an upload while it arrives, before it moves into Storage. Never served; defaults
   * to a dot-directory inside STORAGE_LOCAL_DIR (storage keys can't start with a dot).
   */
  UPLOAD_STAGING_DIR: z.string().trim().min(1).optional(),
  /** Who turns speech into text: mock (a fixed script, no account) or openai (an OpenAI-compatible API). */
  TRANSCRIPTION_PROVIDER: TranscriptionProviderName.default("mock"),
  /**
   * The API base, e.g. https://api.openai.com/v1; ENMO appends /audio/transcriptions. The key and a
   * client's audio go there, so it must be https, except a server on this machine.
   */
  TRANSCRIPTION_API_URL: SecureHttpUrl.optional(),
  TRANSCRIPTION_API_KEY: secret.optional(),
  TRANSCRIPTION_MODEL: z.string().trim().min(1).default("whisper-1"),

  // ── Publishing ──
  /**
   * "live" publishes for real, but only on platforms whose app credentials are set and only for
   * clients with a connected account there; everything else stays a dry run (DESIGN §F).
   */
  PUBLISH_MODE: PublishMode.default("dry-run"),
  /** Where the OAuth callback sends the browser back to; defaults to APP_ORIGINS' first entry. */
  APP_PUBLIC_URL: HttpUrl.optional(),
  META_APP_ID: secret.optional(),
  META_APP_SECRET: secret.optional(),
  META_GRAPH_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/)
    .default("v26.0"),
  META_GRAPH_BASE_URL: HttpUrl.default("https://graph.facebook.com"),
  /** Facebook Reels uploads; its own host, so tests aim it at the fake Graph server too. */
  META_RUPLOAD_BASE_URL: HttpUrl.default("https://rupload.facebook.com"),
  /** Host of the OAuth consent dialog (`/{version}/dialog/oauth`). */
  META_OAUTH_DIALOG_URL: HttpUrl.default("https://www.facebook.com"),
  /**
   * The callback registered with the Meta app; defaults to API_PUBLIC_URL/v1/oauth/meta/callback.
   * Meta compares it byte for byte, so it is used exactly as given.
   */
  META_REDIRECT_URI: ExactHttpUrl.optional(),
  /** How long to wait between two checks of media the platform is still processing. */
  PUBLISH_POLL_INTERVAL_SEC: int(1, 300).default(10),
  /** How long a publish may wait on the platform's processing before it fails. */
  PUBLISH_POLL_MAX_MIN: int(1, 24 * 60).default(10),
  /** Publish attempts per PublishJob (the first one included) before it fails for good. */
  PUBLISH_MAX_ATTEMPTS: int(1, 10).default(3),
  TIKTOK_CLIENT_KEY: secret.optional(),
  TIKTOK_CLIENT_SECRET: secret.optional(),
  /** The Open API host: OAuth tokens, user info, the Content Posting API. */
  TIKTOK_BASE_URL: HttpUrl.default("https://open.tiktokapis.com"),
  /** Host of the consent screen (`/v2/auth/authorize/`), which isn't on the API host. */
  TIKTOK_AUTH_URL: HttpUrl.default("https://www.tiktok.com"),
  /**
   * The callback registered with the TikTok app; defaults to API_PUBLIC_URL/v1/oauth/tiktok/callback.
   * TikTok compares it byte for byte, so it is used exactly as given.
   */
  TIKTOK_REDIRECT_URI: ExactHttpUrl.optional(),
  /** Until TikTok audits the app, every post goes out SELF_ONLY (only the creator sees it). */
  TIKTOK_APP_AUDITED: bool(false),

  // ── Reserved integrations (Phase 2, unit J) ──
  // The places for services nothing calls yet (packages/shared/src/integrations.ts). All optional
  // and unread by any adapter; GET /v1/integrations only reports whether each one is present.
  META_BUSINESS_ID: secret.optional(),
  META_SYSTEM_USER_TOKEN: secret.optional(),
  META_AD_LIBRARY_TOKEN: secret.optional(),
  WHATSAPP_BUSINESS_ACCOUNT_ID: secret.optional(),
  WHATSAPP_PHONE_NUMBER_ID: secret.optional(),
  WHATSAPP_ACCESS_TOKEN: secret.optional(),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: secret.optional(),
  TELEGRAM_BOT_TOKEN: secret.optional(),
  TELEGRAM_WEBHOOK_SECRET: secret.optional(),
  LINKEDIN_CLIENT_ID: secret.optional(),
  LINKEDIN_CLIENT_SECRET: secret.optional(),
  TIKTOK_BUSINESS_APP_ID: secret.optional(),
  TIKTOK_BUSINESS_SECRET: secret.optional(),
  CANVA_CLIENT_ID: secret.optional(),
  CANVA_CLIENT_SECRET: secret.optional(),
  ELEVENLABS_API_KEY: secret.optional(),
  GOOGLE_CLIENT_ID: secret.optional(),
  GOOGLE_CLIENT_SECRET: secret.optional(),
  /** The service account's key file, as JSON text. */
  GOOGLE_SERVICE_ACCOUNT_JSON: secret.optional(),

  // ── Secrets and seed ──
  /** 32 random bytes as base64 (`openssl rand -base64 32`) or 64 hex chars; AES-256-GCM key. */
  TOKEN_ENC_KEY: z.string().trim().min(1).optional(),
  SEED_ADMIN_EMAIL: Email.optional(),
  SEED_ADMIN_PASSWORD: NewPassword.optional(),
  SEED_ADMIN_NAME: z.string().trim().min(1).max(120).optional(),
});

type Env = z.output<typeof EnvSchema>;

/** Every setting the server reads, in the order they are declared (the settings report). */
export const SETTING_NAMES: readonly string[] = Object.freeze(Object.keys(EnvSchema.shape));

function decodeKey(value: string): Buffer | null {
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
  if (!/^[A-Za-z0-9+/_-]{43}=?$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64");
  return bytes.length === 32 ? bytes : null;
}

/** PIPELINE_ACTIONS de-duplicated in pipeline order, plus what is wrong with the combination. */
function resolvePipelineActions(listed: readonly PipelineAction[]) {
  const actions = orderPipelineActions(listed);
  const problems: string[] = [];
  const missing = REQUIRED_PIPELINE_ACTIONS.filter((action) => !actions.includes(action));
  if (missing.length > 0) {
    problems.push(`PIPELINE_ACTIONS must include ${missing.join(" and ")}`);
  }
  if (actions.includes("adapt") && !actions.includes("direct")) {
    problems.push(
      "PIPELINE_ACTIONS: adapt reframes the Visual Director's masters, so it needs direct",
    );
  }
  return { actions, problems };
}

/**
 * METRICS_CAPTURE_AGES de-duplicated and ascending. A variant is scored from its 72h capture and
 * re-scored from its 168h one, so a list without them would never score anything.
 */
function resolveCaptureAges(listed: readonly number[]) {
  const ages = [...new Set(listed)].sort((a, b) => a - b);
  const missing = [SCORE_AGE_HOURS, RESCORE_AGE_HOURS].filter((age) => !ages.includes(age));
  const problems =
    missing.length > 0
      ? [
          `METRICS_CAPTURE_AGES must include ${missing.join(" and ")}: variants are scored at ${SCORE_AGE_HOURS}h and re-scored at ${RESCORE_AGE_HOURS}h`,
        ]
      : [];
  return { ages, problems };
}

/**
 * HIGGSFIELD_CREDENTIALS ("<id>:<secret>") or the HIGGSFIELD_KEY_ID + HIGGSFIELD_KEY_SECRET pair;
 * setting both forms would leave it unclear which key is live.
 */
function resolveHiggsfieldKeys(env: Env) {
  const problems: string[] = [];
  const pairSet = Boolean(env.HIGGSFIELD_KEY_ID ?? env.HIGGSFIELD_KEY_SECRET);
  if (env.HIGGSFIELD_CREDENTIALS && pairSet) {
    problems.push(
      "Set HIGGSFIELD_CREDENTIALS or HIGGSFIELD_KEY_ID + HIGGSFIELD_KEY_SECRET, not both",
    );
  }
  if (env.HIGGSFIELD_CREDENTIALS) {
    const [keyId, keySecret] = env.HIGGSFIELD_CREDENTIALS.split(":") as [string, string];
    return { keyId, keySecret, problems };
  }
  return {
    keyId: env.HIGGSFIELD_KEY_ID,
    keySecret: env.HIGGSFIELD_KEY_SECRET,
    problems,
  };
}

const metaCredentialsSet = (env: Env) => Boolean(env.META_APP_ID && env.META_APP_SECRET);
const tiktokCredentialsSet = (env: Env) =>
  Boolean(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET);

/**
 * Live publishing is decided per platform (a platform without its app credentials stays a dry
 * run), so "live" with no credentials at all would silently publish nothing; half a Meta app
 * would do the same and fail every OAuth connect.
 */
function publishingProblems(env: Env): string[] {
  const problems: string[] = [];
  if (Boolean(env.META_APP_ID) !== Boolean(env.META_APP_SECRET)) {
    problems.push("Set both META_APP_ID and META_APP_SECRET, or neither");
  }
  if (Boolean(env.TIKTOK_CLIENT_KEY) !== Boolean(env.TIKTOK_CLIENT_SECRET)) {
    problems.push("Set both TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET, or neither");
  }
  if (env.PUBLISH_MODE === "live" && !metaCredentialsSet(env) && !tiktokCredentialsSet(env)) {
    problems.push(
      "PUBLISH_MODE=live needs a platform's app credentials (META_APP_ID + META_APP_SECRET, or TIKTOK_CLIENT_KEY + TIKTOK_CLIENT_SECRET); platforms without them stay in dry-run",
    );
  }
  return problems;
}

/** The AGENT_EFFORT_<AGENT> values that are set. */
function agentEffortOverrides(env: Env): Readonly<Partial<Record<AgentName, Effort>>> {
  const overrides: Partial<Record<AgentName, Effort>> = {};
  for (const agent of AgentName.options) {
    const effort = env[`AGENT_EFFORT_${agent}`];
    if (effort) overrides[agent] = effort;
  }
  return Object.freeze(overrides);
}

/** The AGENT_MODEL_<AGENT> values that are set. */
function agentModelOverrides(env: Env): Readonly<Partial<Record<AgentName, string>>> {
  const overrides: Partial<Record<AgentName, string>> = {};
  for (const agent of AgentName.options) {
    const model = env[`AGENT_MODEL_${agent}`];
    if (model) overrides[agent] = model;
  }
  return Object.freeze(overrides);
}

function resolveConfig(env: Env, provided: readonly string[] = []) {
  const problems: string[] = [];
  const isTest = env.NODE_ENV === "test";

  const pipeline = resolvePipelineActions(env.PIPELINE_ACTIONS);
  problems.push(...pipeline.problems);
  const captureAges = resolveCaptureAges(env.METRICS_CAPTURE_AGES);
  problems.push(...captureAges.problems);

  const llmProvider = env.LLM_PROVIDER ?? (env.ANTHROPIC_API_KEY ? "anthropic" : "mock");
  if (llmProvider === "anthropic" && !env.ANTHROPIC_API_KEY) {
    problems.push("LLM_PROVIDER=anthropic requires ANTHROPIC_API_KEY");
  }
  if (env.MOCK_LLM_FAULTS) {
    // createLlm never throws, so a typo would otherwise only surface on the first mock call.
    try {
      parseMockFaults(env.MOCK_LLM_FAULTS);
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  const higgsfield = resolveHiggsfieldKeys(env);
  problems.push(...higgsfield.problems);
  if (env.VISUAL_PROVIDER === "higgsfield" && !(higgsfield.keyId && higgsfield.keySecret)) {
    problems.push(
      "VISUAL_PROVIDER=higgsfield requires HIGGSFIELD_CREDENTIALS (or HIGGSFIELD_KEY_ID and HIGGSFIELD_KEY_SECRET)",
    );
  }
  // Without an image model the provider renders no stills, and STATIC, STORY and CAROUSEL posts
  // are nothing but stills: every one of them would escalate. Video is optional (REEL and TIKTOK
  // shots fall back to stills).
  if (env.VISUAL_PROVIDER === "higgsfield" && !env.HIGGSFIELD_IMAGE_MODEL) {
    problems.push(
      "VISUAL_PROVIDER=higgsfield requires HIGGSFIELD_IMAGE_MODEL: every post type needs still images (HIGGSFIELD_VIDEO_MODEL is optional)",
    );
  }
  if (
    env.TRANSCRIPTION_PROVIDER === "openai" &&
    !(env.TRANSCRIPTION_API_URL && env.TRANSCRIPTION_API_KEY)
  ) {
    problems.push(
      "TRANSCRIPTION_PROVIDER=openai requires TRANSCRIPTION_API_URL and TRANSCRIPTION_API_KEY",
    );
  }
  if (env.VIDEO_ASSEMBLER === "ffmpeg" && !env.FFMPEG_PATH) {
    problems.push("VIDEO_ASSEMBLER=ffmpeg requires FFMPEG_PATH (the ffmpeg binary)");
  }
  if (
    env.STORAGE_DRIVER === "r2" &&
    !(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET)
  ) {
    problems.push(
      "STORAGE_DRIVER=r2 requires R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET",
    );
  }
  if (env.SERVE_LOCAL_FILES && env.STORAGE_DRIVER !== "r2") {
    problems.push(
      "SERVE_LOCAL_FILES only applies to STORAGE_DRIVER=r2; the local driver always serves /files",
    );
  }
  if (env.R2_PRIVATE_BUCKET && env.STORAGE_DRIVER !== "r2") {
    problems.push(
      "R2_PRIVATE_BUCKET only applies to STORAGE_DRIVER=r2; the local driver keeps footage in a private directory",
    );
  }
  if (env.R2_PRIVATE_BUCKET && env.R2_PRIVATE_BUCKET === env.R2_BUCKET) {
    problems.push(
      "R2_PRIVATE_BUCKET must be a different bucket from R2_BUCKET: the public one has a public domain",
    );
  }
  if (env.STORAGE_DRIVER === "r2" && env.PUBLIC_ASSET_BASE_URL) {
    problems.push(
      "PUBLIC_ASSET_BASE_URL only applies to STORAGE_DRIVER=local; R2 assets are served from R2_PUBLIC_BASE_URL",
    );
  }
  if (
    env.NODE_ENV === "production" &&
    env.STORAGE_DRIVER === "local" &&
    !env.ALLOW_LOCAL_STORAGE_IN_PRODUCTION
  ) {
    problems.push(
      "STORAGE_DRIVER=local in production loses every asset on the next deploy (Render's disk is ephemeral) and Meta/TikTok can't fetch it; use r2, or set ALLOW_LOCAL_STORAGE_IN_PRODUCTION=true on a durable disk",
    );
  }
  if (env.NODE_ENV === "production" && env.TRUST_PROXY === true) {
    problems.push(
      "TRUST_PROXY=true lets any client choose its IP; list the proxies instead (Render: loopback,uniquelocal,cloudflare)",
    );
  }
  problems.push(...designProblems(env));
  problems.push(...publishingProblems(env));
  if (Boolean(env.SEED_ADMIN_EMAIL) !== Boolean(env.SEED_ADMIN_PASSWORD)) {
    problems.push("Set both SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD, or neither");
  }

  const rawKey = env.TOKEN_ENC_KEY ?? (isTest ? TEST_TOKEN_ENC_KEY : undefined);
  const tokenEncKey = rawKey === undefined ? null : decodeKey(rawKey);
  if (rawKey === undefined) {
    problems.push("TOKEN_ENC_KEY is required (generate one with `openssl rand -base64 32`)");
  } else if (!tokenEncKey) {
    problems.push("TOKEN_ENC_KEY must be 32 bytes, as base64 or 64 hex characters");
  }

  if (problems.length > 0 || !tokenEncKey) {
    throw new ConfigError(`Invalid API configuration:\n  - ${problems.join("\n  - ")}`);
  }

  // APP_ORIGINS' schema guarantees at least one entry.
  const appPublicUrl: string = env.APP_PUBLIC_URL ?? (env.APP_ORIGINS[0] as string);
  // Behind the web Worker's same-origin proxy (EDGE_PROXY_SECRET), the web app's address is also
  // the API's public address: OAuth callbacks and /files URLs go through the proxy.
  const apiPublicUrl =
    env.API_PUBLIC_URL ?? (env.EDGE_PROXY_SECRET ? appPublicUrl : `http://localhost:${env.PORT}`);
  const workerQueues: readonly QueueName[] = env.WORKER_QUEUES ?? QUEUE_NAMES;
  return Object.freeze({
    ...env,
    LOG_LEVEL: env.LOG_LEVEL ?? (isTest ? "silent" : "info"),
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === "production",
    AUTO_START_MAX_POSTS: env.AUTO_START_MAX_POSTS ?? (env.NODE_ENV === "production" ? 3 : 0),
    ACCEPT_WEAK_TAKES: env.ACCEPT_WEAK_TAKES ?? env.NODE_ENV === "production",
    SHOW_SIMULATED_RESULTS: env.SHOW_SIMULATED_RESULTS ?? env.NODE_ENV !== "production",
    BULLMQ_DRAIN_DELAY_SEC: env.BULLMQ_DRAIN_DELAY_SEC ?? (env.NODE_ENV === "production" ? 20 : 5),
    /** In queue order, de-duplicated: every queue unless WORKER_QUEUES narrows it. */
    WORKER_QUEUES: QUEUE_NAMES.filter((queue) => workerQueues.includes(queue)),
    LLM_PROVIDER: llmProvider,
    /** In pipeline order, de-duplicated. */
    PIPELINE_ACTIONS: pipeline.actions,
    /** Ascending, de-duplicated; always includes SCORE_AGE_HOURS and RESCORE_AGE_HOURS. */
    METRICS_CAPTURE_AGES: captureAges.ages,
    /** AGENT_EFFORT_<AGENT> overrides by agent; unset agents keep their definition's effort. */
    AGENT_EFFORT: agentEffortOverrides(env),
    /** AGENT_MODEL_<AGENT> overrides by agent; unset agents use ANTHROPIC_MODEL. */
    AGENT_MODEL: agentModelOverrides(env),
    API_PUBLIC_URL: apiPublicUrl,
    APP_PUBLIC_URL: appPublicUrl,
    META_REDIRECT_URI: env.META_REDIRECT_URI ?? `${apiPublicUrl}${META_OAUTH_CALLBACK_PATH}`,
    TIKTOK_REDIRECT_URI: env.TIKTOK_REDIRECT_URI ?? `${apiPublicUrl}${TIKTOK_OAUTH_CALLBACK_PATH}`,
    HIGGSFIELD_KEY_ID: higgsfield.keyId,
    HIGGSFIELD_KEY_SECRET: higgsfield.keySecret,
    PUBLIC_ASSET_BASE_URL: env.PUBLIC_ASSET_BASE_URL ?? `${apiPublicUrl}${LOCAL_FILES_PATH}`,
    /** Decoded 32-byte AES-256-GCM key. */
    TOKEN_ENC_KEY: tokenEncKey,
    /** The names of the settings that were given a value; the rest run on their defaults. */
    PROVIDED_SETTINGS: Object.freeze([...provided]),
  });
}

export type Config = ReturnType<typeof resolveConfig>;
export type EnvSource = Readonly<Record<string, string | undefined>>;

/** Parses and validates the environment. Blank values count as unset (`KEY=` in a .env file). */
export function loadConfig(source: EnvSource = process.env): Config {
  const env = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value.trim() !== ""),
  );
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(`Invalid API configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return resolveConfig(
    parsed.data,
    SETTING_NAMES.filter((name) => name in env),
  );
}

/**
 * Whether client footage (recordings, voice notes, rendered clips) has a private space: the local
 * driver's private directory, or R2_PRIVATE_BUCKET. Without one, STORAGE_DRIVER=r2 keeps footage in
 * the public bucket under its random key (GET /v1/capabilities reports it).
 */
export function footageIsPrivate(config: Pick<Config, "STORAGE_DRIVER" | "R2_PRIVATE_BUCKET">) {
  return config.STORAGE_DRIVER === "local" || Boolean(config.R2_PRIVATE_BUCKET);
}

/**
 * Whether the image provider renders video clips: the stand-in always does, the real one only
 * with a video model set. Without clips a video is made of still pictures.
 */
export function visualRendersVideo(
  config: Pick<Config, "VISUAL_PROVIDER" | "HIGGSFIELD_VIDEO_MODEL">,
): boolean {
  return config.VISUAL_PROVIDER === "mock" || Boolean(config.HIGGSFIELD_VIDEO_MODEL);
}

/** Which external integrations have credentials (GET /v1/capabilities). Never exposes values. */
export function configuredIntegrations(config: Config) {
  return {
    anthropic: Boolean(config.ANTHROPIC_API_KEY),
    meta: Boolean(config.META_APP_ID && config.META_APP_SECRET),
    tiktok: Boolean(config.TIKTOK_CLIENT_KEY && config.TIKTOK_CLIENT_SECRET),
    higgsfield: Boolean(config.HIGGSFIELD_KEY_ID && config.HIGGSFIELD_KEY_SECRET),
    r2: Boolean(
      config.R2_ACCOUNT_ID &&
      config.R2_ACCESS_KEY_ID &&
      config.R2_SECRET_ACCESS_KEY &&
      config.R2_BUCKET,
    ),
  };
}

/**
 * The Design workspace's settings. The daemon trusts every loopback peer and needs no token there,
 * so it must listen on loopback and nowhere else. In production the browser is sent to the gateway
 * with a one-time sign-in link, so its origin must be set, https, and a host of its own (cookies
 * don't keep ports apart, and the gateway's must never reach the app or the API).
 */
function designProblems(env: {
  NODE_ENV: string;
  OPEN_DESIGN_URL?: string | undefined;
  DESIGN_GATEWAY_ORIGIN?: string | undefined;
  APP_ORIGINS: readonly string[];
  API_PUBLIC_URL?: string | undefined;
}): string[] {
  if (!env.OPEN_DESIGN_URL) return [];
  const problems: string[] = [];
  if (!isLoopbackHost(new URL(env.OPEN_DESIGN_URL).hostname)) {
    problems.push(
      "OPEN_DESIGN_URL must be a loopback address (127.0.0.1): the OpenDesign daemon trusts every loopback peer and must not be reachable any other way",
    );
  }
  if (env.NODE_ENV !== "production") return problems;
  if (!env.DESIGN_GATEWAY_ORIGIN) {
    problems.push(
      "Set DESIGN_GATEWAY_ORIGIN when OPEN_DESIGN_URL is set: browsers are sent there to sign in",
    );
    return problems;
  }
  const gateway = new URL(env.DESIGN_GATEWAY_ORIGIN);
  if (gateway.protocol !== "https:")
    problems.push("DESIGN_GATEWAY_ORIGIN must be https in production");
  const taken = [...env.APP_ORIGINS, ...(env.API_PUBLIC_URL ? [env.API_PUBLIC_URL] : [])].map(
    (url) => new URL(url).hostname,
  );
  if (taken.includes(gateway.hostname)) {
    problems.push(
      "DESIGN_GATEWAY_ORIGIN needs a hostname of its own (for example design.enmo.marketing), not the app's or the API's",
    );
  }
  return problems;
}

/** Where the web app frames the Design workspace. */
export function designGatewayOrigin(
  config: Pick<Config, "DESIGN_GATEWAY_ORIGIN" | "DESIGN_GATEWAY_PORT">,
): string {
  return config.DESIGN_GATEWAY_ORIGIN ?? `http://localhost:${config.DESIGN_GATEWAY_PORT}`;
}
