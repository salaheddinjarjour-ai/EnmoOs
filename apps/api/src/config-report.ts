import { videoAssemblerNameFor } from "@enmo/providers";
import type { SettingRowDto, SettingState } from "@enmo/shared";
import { SETTING_NAMES, type Config } from "./config";
import { videoAssemblerConfigFrom } from "./deps";

/*
 * Configuration, reported: this file sits beside config.ts because it is about the settings
 * themselves, the image provider's included, and names them. Nothing in the pipeline does.
 *
 * The settings report (audit D4): every setting the server reads, as set, left at its default, or
 * running on a stand-in. Settings live only in the host's panel and a missing one silently takes
 * a default, so this is the one place that shows what actually applies.
 *
 * A value is shown only for the settings named in SHOWN: model names, modes, limits, switches.
 * Everything else, and anything added later and not listed here, shows only whether it is set:
 * keys, tokens, addresses, paths, ids and e-mail addresses never leave the server this way.
 */

/** The only settings whose value is shown. Adding a name here is a decision to show its value. */
const SHOWN: ReadonlySet<string> = new Set([
  "NODE_ENV",
  "LOG_LEVEL",
  "PORT",
  "SESSION_TTL_DAYS",
  "COOKIE_SECURE",
  "AUTO_START_MAX_POSTS",
  "ACCEPT_WEAK_TAKES",
  "SHOW_SIMULATED_RESULTS",
  "EMBEDDED_WORKER",
  "SCHEDULERS_ENABLED",
  "WORKER_QUEUES",
  "BULLMQ_DRAIN_DELAY_SEC",
  "LLM_PROVIDER",
  "ANTHROPIC_MODEL",
  "READER_MODEL",
  "DAILY_TOKEN_CAP",
  "AGENT_CONCURRENCY",
  "MEDIA_CONCURRENCY",
  "DATABASE_POOL_MAX",
  "PIPELINE_ACTIONS",
  "MAX_QA_REVISIONS",
  "MOCK_LLM_DELAY_MS",
  "AGENT_STREAM_FLUSH_MS",
  "AGENT_EFFORT_MANAGER",
  "AGENT_EFFORT_STRATEGIST",
  "AGENT_EFFORT_COPYWRITER",
  "AGENT_EFFORT_VISUAL_DIRECTOR",
  "AGENT_EFFORT_ADAPTER",
  "AGENT_EFFORT_ANALYST",
  "AGENT_EFFORT_PUBLISHER",
  "AGENT_EFFORT_MEDIA_BUYER",
  "AGENT_MODEL_STRATEGIST",
  "AGENT_MODEL_COPYWRITER",
  "AGENT_MODEL_VISUAL_DIRECTOR",
  "METRICS_CAPTURE_AGES",
  "ANALYST_CRON",
  "ANALYST_LOOKBACK_DAYS",
  "BASELINE_WINDOW_DAYS",
  "VISUAL_PROVIDER",
  "HIGGSFIELD_IMAGE_MODEL",
  "HIGGSFIELD_VIDEO_MODEL",
  "HIGGSFIELD_IMAGE_QUALITY",
  "HIGGSFIELD_MAX_IN_FLIGHT",
  "VIDEO_ASSEMBLER",
  "REMOTION_CONCURRENCY",
  "REMOTION_TIMEOUT_MS",
  "ADAPT_JPEG_QUALITY",
  "MAX_VISUAL_REGENERATIONS",
  "MAX_DESIGN_ITERATIONS",
  "RENDER_POLL_DELAY_MS",
  "STORAGE_DRIVER",
  "ALLOW_LOCAL_STORAGE_IN_PRODUCTION",
  "SERVE_LOCAL_FILES",
  "UPLOAD_MAX_BYTES",
  "TRANSCRIPTION_PROVIDER",
  "TRANSCRIPTION_MODEL",
  "PUBLISH_MODE",
  "META_GRAPH_VERSION",
  "PUBLISH_POLL_INTERVAL_SEC",
  "PUBLISH_POLL_MAX_MIN",
  "PUBLISH_MAX_ATTEMPTS",
  "TIKTOK_APP_AUDITED",
]);

const GROUPS: readonly [RegExp, string][] = [
  [
    /^(LLM_|ANTHROPIC_|ENMO_ANTHROPIC_|AGENT_|READER_|DAILY_TOKEN_|MOCK_LLM_|PIPELINE_|MAX_QA_)/,
    "Agents",
  ],
  [
    /^(VISUAL_|HIGGSFIELD_|FFMPEG_|VIDEO_|REMOTION_|ADAPT_|MAX_VISUAL_|MAX_DESIGN_|RENDER_|MEDIA_)/,
    "Pictures and video",
  ],
  [/^(PUBLISH_|META_|TIKTOK_)/, "Publishing"],
  [
    /^(STORAGE_|R2_|PUBLIC_ASSET_|SERVE_LOCAL_|ALLOW_LOCAL_|UPLOAD_|TRANSCRIPTION_)/,
    "Files and transcripts",
  ],
  [/^(METRICS_|ANALYST_|BASELINE_|SHOW_SIMULATED_)/, "Results"],
  [/^(DATABASE_|REDIS_|BULLMQ_|EMBEDDED_|SCHEDULERS_|WORKER_)/, "Data and workers"],
  [/^(OPEN_DESIGN_|DESIGN_)/, "Design workspace"],
  [/^(WHATSAPP_|TELEGRAM_|LINKEDIN_|CANVA_|ELEVENLABS_|GOOGLE_)/, "Reserved integrations"],
];

function groupOf(name: string): string {
  // Reserved Meta and TikTok ids sit with the other reserved services, not with publishing.
  if (/^(META_BUSINESS_|META_SYSTEM_|META_AD_LIBRARY_|TIKTOK_BUSINESS_)/.test(name)) {
    return "Reserved integrations";
  }
  return GROUPS.find(([pattern]) => pattern.test(name))?.[1] ?? "Server";
}

function shownValue(config: Config, name: string): string | null {
  if (!SHOWN.has(name)) return null;
  if (name.startsWith("AGENT_EFFORT_")) {
    const agent = name.slice("AGENT_EFFORT_".length) as keyof Config["AGENT_EFFORT"];
    return config.AGENT_EFFORT[agent] ?? null;
  }
  const value: unknown = (config as Record<string, unknown>)[name];
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return null;
}

interface StandIn {
  value: string | null;
  note: string;
}

/** The settings whose effective value is a stand-in for the real thing, and what that means. */
function standIns(config: Config): ReadonlyMap<string, StandIn> {
  const out = new Map<string, StandIn>();
  if (config.LLM_PROVIDER === "mock") {
    out.set("LLM_PROVIDER", {
      value: "mock",
      note: "The agents are a stand-in: every answer is a canned test answer, and Claude isn't called. Set ANTHROPIC_API_KEY.",
    });
  }
  if (config.VISUAL_PROVIDER === "mock") {
    out.set("VISUAL_PROVIDER", {
      value: "mock",
      note: "Pictures and clips are placeholders: no image provider is called.",
    });
  }
  if (config.TRANSCRIPTION_PROVIDER === "mock") {
    out.set("TRANSCRIPTION_PROVIDER", {
      value: "mock",
      note: "Transcripts are sample text, not what was said.",
    });
  }
  if (config.PUBLISH_MODE === "dry-run") {
    out.set("PUBLISH_MODE", {
      value: "dry-run",
      note: "Nothing is posted: each post is checked and simulated.",
    });
  }
  const assembler = videoAssemblerNameFor(videoAssemblerConfigFrom(config));
  if (assembler === "noop") {
    out.set("VIDEO_ASSEMBLER", {
      value: "noop",
      note: "No video engine: a video goes out as its first scene, its text only in previews. Set FFMPEG_PATH.",
    });
  }
  return out;
}

/** What a setting left unset means, when that is worth saying. */
function unsetNote(config: Config, name: string): string | null {
  if (name === "HIGGSFIELD_VIDEO_MODEL" && config.VISUAL_PROVIDER === "higgsfield") {
    return "Not set: the provider renders no video, so every video is made of still pictures.";
  }
  if (name === "ANTHROPIC_API_KEY" && config.LLM_PROVIDER === "mock") {
    return "Not set: the agents run as a stand-in.";
  }
  return null;
}

/** One row per setting the server reads, in the order the config declares them. */
export function describeSettings(config: Config): SettingRowDto[] {
  const provided = new Set(config.PROVIDED_SETTINGS);
  const stand = standIns(config);
  return SETTING_NAMES.map((name): SettingRowDto => {
    const standIn = stand.get(name);
    const state: SettingState = standIn ? "stand_in" : provided.has(name) ? "set" : "default";
    return {
      name,
      group: groupOf(name),
      state,
      value: standIn ? standIn.value : shownValue(config, name),
      note: standIn?.note ?? (provided.has(name) ? null : unsetNote(config, name)),
    };
  });
}

/* ─── settings that are health items ────────────────────────────────────────────────────────── */

export interface SettingFinding {
  /** "setting:video-model": the health item's id. */
  id: string;
  /** The setting to change, by name. */
  setting: string;
  title: string;
  explanation: string;
}

/**
 * Settings that keep the server from producing real work. A stand-in is how a test or a
 * developer's server is meant to run, so those count only in production, where one usually means
 * a setting was never given (a missing model key silently switches the agents to canned answers).
 * A real image provider with no video model is a gap wherever it runs.
 */
export function settingFindings(config: Config): SettingFinding[] {
  const findings: SettingFinding[] = [];
  const production = config.NODE_ENV === "production";

  if (production && config.LLM_PROVIDER === "mock") {
    findings.push({
      id: "setting:llm",
      setting: "ANTHROPIC_API_KEY",
      title: "The agents are a stand-in on this server: no model key is set.",
      explanation:
        "Every agent answer is a canned test answer, so no real brief, copy, plan or review is being written. Set ANTHROPIC_API_KEY in the server's settings and restart it.",
    });
  }
  if (production && config.VISUAL_PROVIDER === "mock") {
    findings.push({
      id: "setting:visual",
      setting: "VISUAL_PROVIDER",
      title: "Pictures are placeholders on this server: no image provider is set.",
      explanation:
        "Every picture and clip is a stand-in tile. Set VISUAL_PROVIDER to higgsfield with its key and HIGGSFIELD_IMAGE_MODEL in the server's settings, then restart it.",
    });
  }
  if (config.VISUAL_PROVIDER === "higgsfield" && !config.HIGGSFIELD_VIDEO_MODEL) {
    findings.push({
      id: "setting:video-model",
      setting: "HIGGSFIELD_VIDEO_MODEL",
      title: "No video model is set, so every video is made of still pictures.",
      explanation:
        "Reels and TikToks are planned as video, but the image provider renders no clips without HIGGSFIELD_VIDEO_MODEL. Set it in the server's settings and restart; until then a video is its still pictures joined together.",
    });
  }
  const assembler = videoAssemblerNameFor(videoAssemblerConfigFrom(config));
  if (production && assembler === "noop" && config.PIPELINE_ACTIONS.includes("adapt")) {
    findings.push({
      id: "setting:video-engine",
      setting: "FFMPEG_PATH",
      title: "No video engine on this server: a video goes out as its first scene.",
      explanation:
        "Nothing joins a video's scenes or burns in its text. The packaged build brings its own ffmpeg; if this shows on it, that ffmpeg failed its start-up check, and an Admin can read why under Recent events on this page. Otherwise set FFMPEG_PATH.",
    });
  }
  if (production && config.TRANSCRIPTION_PROVIDER === "mock") {
    findings.push({
      id: "setting:transcription",
      setting: "TRANSCRIPTION_PROVIDER",
      title: "Transcripts are sample text on this server, not what was said.",
      explanation:
        "Recordings and voice notes are not being transcribed. Set TRANSCRIPTION_PROVIDER to openai with TRANSCRIPTION_API_URL and TRANSCRIPTION_API_KEY, then restart.",
    });
  }
  if (production && config.PUBLISH_MODE === "dry-run") {
    findings.push({
      id: "setting:publishing",
      setting: "PUBLISH_MODE",
      title: "Publishing is a dry run: nothing is posted.",
      explanation:
        "Each post is checked and simulated, and its numbers are invented. When the accounts are connected and you want posts to go out, set PUBLISH_MODE to live with the platform's app keys.",
    });
  }
  return findings;
}
