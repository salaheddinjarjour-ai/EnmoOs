import { MockTranscription } from "./mock";
import { OpenAiTranscription, type OpenAiTranscriptionOptions } from "./openai";
import type { TranscriptionProvider, TranscriptionProviderName } from "./types";

export { MockTranscription } from "./mock";
export {
  OpenAiTranscription,
  TRANSCRIPTION_MAX_UPLOAD_BYTES,
  languageCode,
  segmentsFrom,
  type OpenAiTranscriptionOptions,
} from "./openai";
export {
  AUDIO_EXTRACT_MAX_BYTES,
  AUDIO_EXTRACT_MAX_SECONDS,
  AUDIO_EXTRACT_TIMEOUT_MS,
  audioExtractArgs,
  extractAudio,
  type AudioExtractOptions,
  type AudioSpawnFunction,
} from "./audio";
export { mediaDurationSec } from "./duration";

export interface TranscriptionConfig {
  /** TRANSCRIPTION_PROVIDER; mock when left out. */
  provider?: TranscriptionProviderName;
  /** TRANSCRIPTION_API_URL, TRANSCRIPTION_API_KEY, TRANSCRIPTION_MODEL. */
  apiUrl: string | null;
  apiKey: string | null;
  model: string;
  /** FFMPEG_PATH, to take the speech out of video. */
  ffmpegPath: string | null;
}

export interface TranscriptionDeps {
  fetch: typeof globalThis.fetch;
  spawn?: OpenAiTranscriptionOptions["spawn"];
  tmpDir?: string;
}

/**
 * The TranscriptionProvider for the config: the OpenAI-compatible service only when it is chosen
 * and has a URL and a key, else the mock (the API config refuses "openai" without them, so the
 * fallback only matters to a caller building one by hand). Construction does no I/O.
 */
export function createTranscriptionProvider(
  config: TranscriptionConfig,
  deps: TranscriptionDeps,
): TranscriptionProvider {
  if (config.provider === "openai" && config.apiUrl && config.apiKey) {
    return new OpenAiTranscription({
      apiUrl: config.apiUrl,
      apiKey: config.apiKey,
      model: config.model,
      fetch: deps.fetch,
      ffmpegPath: config.ffmpegPath,
      spawn: deps.spawn,
      tmpDir: deps.tmpDir,
    });
  }
  return new MockTranscription();
}
