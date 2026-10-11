import { randomUUID } from "node:crypto";
import { openAsBlob } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { cleanCaptionText, type TranscriptSegment, type TranscriptWord } from "@enmo/shared";
import { extractAudio, type AudioSpawnFunction } from "./audio";
import {
  TranscriptionError,
  type TranscribeRequest,
  type Transcription,
  type TranscriptionProvider,
} from "./types";

/*
 * OpenAiTranscription: POST <TRANSCRIPTION_API_URL>/audio/transcriptions as multipart, the way
 * OpenAI's API (and the servers that copy it) take it, asking for verbose_json with word and
 * segment timings. The file is read from disk as a Blob, not into memory. These services take about
 * 25 MB, so video and anything larger goes through ffmpeg first (FFMPEG_PATH); without it the job
 * fails with a message that says so. The key is only ever sent as the Authorization header.
 */

export const TRANSCRIPTION_MAX_UPLOAD_BYTES = 24 * 1024 * 1024;
/** How far past the service's limit ffmpeg may write before it is stopped. */
const EXTRACT_OVERSHOOT_BYTES = 1024 * 1024;

export interface OpenAiTranscriptionOptions {
  /** TRANSCRIPTION_API_URL: the API base, e.g. https://api.openai.com/v1. */
  apiUrl: string;
  /** TRANSCRIPTION_API_KEY. */
  apiKey: string;
  /** TRANSCRIPTION_MODEL. */
  model: string;
  fetch: typeof globalThis.fetch;
  /** FFMPEG_PATH; needed for video and for files over the service's size limit. */
  ffmpegPath: string | null;
  spawn?: AudioSpawnFunction;
  tmpDir?: string;
  maxUploadBytes?: number;
  /** How long taking the speech out of a file may run before ffmpeg is killed (AUDIO_EXTRACT_TIMEOUT_MS). */
  ffmpegTimeoutMs?: number;
}

/** The part of a verbose_json answer read here; a server may send more. */
const VerboseJson = z.looseObject({
  language: z.string().optional(),
  duration: z.coerce.number().optional(),
  text: z.string().default(""),
  segments: z
    .array(z.looseObject({ start: z.number(), end: z.number(), text: z.string() }))
    .default([]),
  words: z
    .array(z.looseObject({ word: z.string(), start: z.number(), end: z.number() }))
    .default([]),
});

/** OpenAI names the language in English ("arabic"); a transcript keeps the BCP-47 code. */
const LANGUAGE_CODES: Readonly<Record<string, string>> = {
  arabic: "ar",
  english: "en",
  french: "fr",
  spanish: "es",
  german: "de",
  turkish: "tr",
  urdu: "ur",
  persian: "fa",
  hindi: "hi",
  italian: "it",
  portuguese: "pt",
  russian: "ru",
  indonesian: "id",
  hebrew: "he",
};

export function languageCode(language: string | undefined, asked: string | null): string | null {
  const said = language?.trim().toLowerCase();
  if (said) return LANGUAGE_CODES[said] ?? (/^[a-z]{2,3}(-[a-z0-9]+)?$/.test(said) ? said : asked);
  return asked;
}

const toMs = (seconds: number) => Math.max(0, Math.round(seconds * 1000));

/** Segments from a verbose_json answer, each with the words that fall inside it. */
export function segmentsFrom(parsed: z.infer<typeof VerboseJson>): TranscriptSegment[] {
  // Each word is one clean line of text: the service is outside this app, and a line break inside
  // a word would later end a line of the caption file. A "word" that is only such characters goes.
  const words: TranscriptWord[] = parsed.words
    .map((word) => ({
      startMs: toMs(word.start),
      endMs: toMs(word.end),
      text: cleanCaptionText(word.word),
    }))
    .filter((word) => word.text !== "");
  if (parsed.segments.length === 0) {
    // A server that only timed words still gets one segment, so the text has a place on the timeline.
    if (words.length === 0) return [];
    return [
      {
        startMs: words[0]!.startMs,
        endMs: words[words.length - 1]!.endMs,
        text: parsed.text.trim(),
        words,
      },
    ];
  }
  return parsed.segments.map((segment) => {
    const startMs = toMs(segment.start);
    const endMs = toMs(segment.end);
    return {
      startMs,
      endMs,
      text: segment.text.trim(),
      // A word belongs to the segment it starts in.
      words: words.filter((word) => word.startMs >= startMs && word.startMs < endMs),
    };
  });
}

export class OpenAiTranscription implements TranscriptionProvider {
  readonly name = "openai" as const;
  readonly #options: OpenAiTranscriptionOptions;

  constructor(options: OpenAiTranscriptionOptions) {
    this.#options = options;
  }

  async transcribe(request: TranscribeRequest): Promise<Transcription> {
    const { filePath, cleanup, fileName } = await this.#prepare(request);
    try {
      const form = new FormData();
      form.append("file", await openAsBlob(filePath), fileName);
      form.append("model", this.#options.model);
      form.append("response_format", "verbose_json");
      form.append("timestamp_granularities[]", "word");
      form.append("timestamp_granularities[]", "segment");
      if (request.language) form.append("language", request.language);

      const url = `${this.#options.apiUrl.replace(/\/+$/, "")}/audio/transcriptions`;
      let response: Response;
      try {
        response = await this.#options.fetch(url, {
          method: "POST",
          headers: { authorization: `Bearer ${this.#options.apiKey}` },
          body: form,
        });
      } catch (error) {
        throw new TranscriptionError(
          `The transcription service could not be reached: ${error instanceof Error ? error.message : String(error)}`,
          { retryable: true, cause: error },
        );
      }
      if (!response.ok) {
        const detail = (await response.text().catch(() => "")).slice(0, 200).trim();
        throw new TranscriptionError(
          `The transcription service answered ${response.status}${detail ? `: ${detail}` : ""}`,
          { retryable: response.status === 429 || response.status >= 500 },
        );
      }
      const parsed = VerboseJson.safeParse(await response.json().catch(() => null));
      if (!parsed.success) {
        throw new TranscriptionError(
          "The transcription service sent an answer this app can't read",
          {
            retryable: false,
          },
        );
      }
      return {
        language: languageCode(parsed.data.language, request.language),
        text: parsed.data.text.trim(),
        segments: segmentsFrom(parsed.data),
        durationSec: parsed.data.duration ?? null,
      };
    } finally {
      await cleanup();
    }
  }

  /** The file to send: the upload itself when it is audio the service takes, else its extracted speech. */
  async #prepare(request: TranscribeRequest) {
    const limit = this.#options.maxUploadBytes ?? TRANSCRIPTION_MAX_UPLOAD_BYTES;
    const isAudio = request.mimeType.toLowerCase().startsWith("audio/");
    if (isAudio && request.bytes <= limit) {
      return {
        filePath: request.filePath,
        fileName: request.fileName,
        cleanup: () => Promise.resolve(),
      };
    }
    if (!this.#options.ffmpegPath) {
      throw new TranscriptionError(
        isAudio
          ? "This recording is too large for the transcription service, and FFMPEG_PATH isn't set to shrink it"
          : "Transcribing video needs ffmpeg to take out its sound: set FFMPEG_PATH",
        { retryable: false },
      );
    }
    const dir = this.#options.tmpDir ?? path.join(tmpdir(), "enmo-transcribe");
    await mkdir(dir, { recursive: true });
    const output = path.join(dir, `${randomUUID()}.mp3`);
    const cleanup = () => rm(output, { force: true });
    try {
      await extractAudio(this.#options.ffmpegPath, request.filePath, output, {
        mimeType: request.mimeType,
        spawn: this.#options.spawn,
        timeoutMs: this.#options.ffmpegTimeoutMs,
        // ffmpeg stops a little past the limit, so a recording that is too long still lands over
        // it and is reported as such below, instead of being silently cut short.
        maxBytes: limit + EXTRACT_OVERSHOOT_BYTES,
      });
      if ((await stat(output)).size > limit) {
        throw new TranscriptionError(
          "Even as audio only, this recording is too long for the transcription service to take in one go",
          { retryable: false },
        );
      }
    } catch (error) {
      await cleanup();
      throw error;
    }
    return { filePath: output, fileName: "speech.mp3", cleanup };
  }
}
