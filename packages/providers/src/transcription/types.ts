import type { TranscriptionProviderName, TranscriptSegment } from "@enmo/shared";

/*
 * Transcription (Phase 2, unit B): an upload's speech becomes text the agents can read. A provider
 * gets a readable local copy of the file (the job fetches it from Storage) and returns the text,
 * its language, and the segments with word timings when the service gives them. MockTranscription,
 * the default, needs no account; OpenAiTranscription speaks the /audio/transcriptions API that
 * OpenAI and the self-hosted servers copying it (Whisper behind a gateway) share.
 */

/** TRANSCRIPTION_PROVIDER, from @enmo/shared: GET /v1/capabilities reports it too. */
export type { TranscriptionProviderName };

export interface TranscribeRequest {
  /** A readable copy of the upload on local disk. */
  filePath: string;
  fileName: string;
  mimeType: string;
  bytes: number;
  /** BCP-47 ("ar", "en") when the team knows the language; null lets the provider detect it. */
  language: string | null;
}

export interface Transcription {
  /** BCP-47 as detected or asked for; null when the provider didn't say. */
  language: string | null;
  text: string;
  segments: TranscriptSegment[];
  /** How long the recording runs, when the provider says. */
  durationSec: number | null;
}

export interface TranscriptionProvider {
  readonly name: TranscriptionProviderName;
  transcribe(request: TranscribeRequest): Promise<Transcription>;
}

export class TranscriptionError extends Error {
  override readonly name = "TranscriptionError";
  /** A retry may succeed (a busy service, a dropped connection); false for a file it can't read. */
  readonly retryable: boolean;

  constructor(message: string, options: { retryable: boolean; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.retryable = options.retryable;
  }
}
