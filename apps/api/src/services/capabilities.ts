import { videoAssemblerNameFor } from "@enmo/providers";
import type { BuildInfo, CapabilitiesResponse } from "@enmo/shared";
import {
  configuredIntegrations,
  designGatewayOrigin,
  footageIsPrivate,
  visualRendersVideo,
  type Config,
} from "../config";
import { videoAssemblerConfigFrom } from "../deps";
import { describeBuild } from "./health/build";

/*
 * GET /v1/capabilities: which runtime modes are active and which integrations have credentials,
 * so the web app can show mode chips and hide flows that cannot work yet. Never includes secrets.
 */

export function describeCapabilities(
  config: Config,
  build: BuildInfo | null = null,
): CapabilitiesResponse {
  const integrations = configuredIntegrations(config);
  return {
    llm: {
      provider: config.LLM_PROVIDER,
      // The mock provider never calls ANTHROPIC_MODEL, so naming it would mislead.
      model: config.LLM_PROVIDER === "anthropic" ? config.ANTHROPIC_MODEL : "mock",
    },
    visual: {
      provider: config.VISUAL_PROVIDER,
      // Without clips a video is made of still pictures, and Developer says so.
      video: visualRendersVideo(config),
    },
    videoAssembly: videoAssemblerNameFor(videoAssemblerConfigFrom(config)),
    publish: { mode: config.PUBLISH_MODE },
    tiktok: { configured: integrations.tiktok, audited: config.TIKTOK_APP_AUDITED },
    design: {
      available: config.OPEN_DESIGN_URL !== undefined,
      origin: config.OPEN_DESIGN_URL === undefined ? null : designGatewayOrigin(config),
    },
    storage: { driver: config.STORAGE_DRIVER, footagePrivate: footageIsPrivate(config) },
    // The config refuses "openai" without its URL and key, so the name is the provider that runs.
    transcription: { provider: config.TRANSCRIPTION_PROVIDER },
    pipelineActions: [...config.PIPELINE_ACTIONS],
    integrations,
    dailyTokenCap: config.DAILY_TOKEN_CAP,
    simulatedResults: config.SHOW_SIMULATED_RESULTS,
    build: describeBuild(build),
  };
}
