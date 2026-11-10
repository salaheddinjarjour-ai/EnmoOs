import { z } from "zod";
import { PipelineAction } from "../enums";

/* Runtime modes, parsed from env by the API config and shown as chips in the web Topbar. */

export const LlmProviderName = z.enum(["mock", "anthropic"]);
export type LlmProviderName = z.infer<typeof LlmProviderName>;

export const VisualProviderName = z.enum(["mock", "higgsfield"]);
export type VisualProviderName = z.infer<typeof VisualProviderName>;

export const PublishMode = z.enum(["dry-run", "live"]);
export type PublishMode = z.infer<typeof PublishMode>;

export const StorageDriver = z.enum(["local", "r2"]);
export type StorageDriver = z.infer<typeof StorageDriver>;

/**
 * Who writes out footage and voice notes (TRANSCRIPTION_PROVIDER): mock never opens the file and
 * returns sample text, so the web app labels its transcripts as samples; openai is an
 * OpenAI-compatible /audio/transcriptions service.
 */
export const TranscriptionProviderName = z.enum(["mock", "openai"]);
export type TranscriptionProviderName = z.infer<typeof TranscriptionProviderName>;

/**
 * How a video variant's scene clips become one video (VIDEO_ASSEMBLER): ffmpeg (FFMPEG_PATH set)
 * concatenates them and burns the overlays in; remotion renders them as the animated EnmoReel
 * composition (@enmo/motion) in a headless Chromium; noop keeps the first clip and leaves the
 * overlays as metadata the preview draws.
 */
export const VideoAssemblerName = z.enum(["noop", "ffmpeg", "remotion"]);
export type VideoAssemblerName = z.infer<typeof VideoAssemblerName>;

/** GET /v1/capabilities — modes and which integrations have credentials; never secrets. */
export const CapabilitiesResponse = z.object({
  llm: z.object({ provider: LlmProviderName, model: z.string() }),
  visual: z.object({ provider: VisualProviderName }),
  /** VideoAssemblerName: "noop" shows as "first clip only", "remotion" as "motion · Remotion". */
  videoAssembly: VideoAssemblerName,
  publish: z.object({ mode: PublishMode }),
  /**
   * TikTok publishing: whether the app's credentials are set (TIKTOK_CLIENT_KEY and
   * TIKTOK_CLIENT_SECRET) and whether TikTok has audited the app (TIKTOK_APP_AUDITED); an
   * unaudited app may only post SELF_ONLY.
   */
  tiktok: z.object({ configured: z.boolean(), audited: z.boolean() }),
  /** The Design workspace (OpenDesign through ENMO's gateway): set up on this server, and where. */
  design: z.object({ available: z.boolean(), origin: z.string().nullable() }),
  storage: z.object({
    driver: StorageDriver,
    /**
     * Whether client recordings and rendered clips are kept in a private space (always with the
     * local driver; with r2 only when R2_PRIVATE_BUCKET is set). False means they sit in the public
     * bucket under their unguessable key, protected only by that link, and the web app says so.
     */
    footagePrivate: z.boolean(),
  }),
  /** Optional so a web app deployed before its API still reads an older answer. */
  transcription: z.object({ provider: TranscriptionProviderName }).optional(),
  pipelineActions: z.array(PipelineAction),
  integrations: z.object({
    anthropic: z.boolean(),
    meta: z.boolean(),
    tiktok: z.boolean(),
    higgsfield: z.boolean(),
    r2: z.boolean(),
  }),
  /** DAILY_TOKEN_CAP: the input+output token budget per UTC day across all agents. */
  dailyTokenCap: z.number().int().nonnegative(),
});
export type CapabilitiesResponse = z.infer<typeof CapabilitiesResponse>;

/** GET /v1/healthz — liveness only, no dependency checks (Render health check). */
export const HealthResponse = z.object({ status: z.literal("ok") });
export type HealthResponse = z.infer<typeof HealthResponse>;

/** GET /v1/readyz — 200 when every check passes, 503 otherwise. */
export const ReadyResponse = z.object({
  status: z.enum(["ok", "unavailable"]),
  checks: z.object({ database: z.boolean(), redis: z.boolean() }),
});
export type ReadyResponse = z.infer<typeof ReadyResponse>;
