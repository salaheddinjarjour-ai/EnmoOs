import { spawn as nodeSpawn } from "node:child_process";
import path from "node:path";
import { resolveCommand, runFfmpeg, type SpawnFunction } from "../video/ffmpeg";
import { COMMON_ARGS, INPUT_THREAD_ARGS, OUTPUT_THREAD_ARGS } from "../video/ffmpeg-args";
import {
  canWidenInput,
  refusedByFormatWhitelist,
  safeInputArgs,
  whyNotMedia,
} from "../video/ffmpeg-input";
import { VideoAssemblyError } from "../video/types";
import { TranscriptionError } from "./types";

/*
 * Footage is video, often gigabytes, and a transcription service takes a few tens of MB. ffmpeg
 * (FFMPEG_PATH) pulls the speech out as mono 16 kHz MP3: about 14 MB an hour, which is all a
 * speech model needs. The file is uploaded, untrusted data: it is opened as a local file only and
 * as only the containers its declared type can be, a playlist or text file is refused before
 * ffmpeg starts (video/ffmpeg-input.ts), and the run is bounded like every other ffmpeg run: it is
 * killed after a deadline, and may not write past a length or a size.
 */

/** The slice of child_process.spawn that extractAudio uses; tests inject a fake. */
export type AudioSpawnFunction = (
  command: string,
  args: readonly string[],
  options: { stdio: ["ignore", "ignore", "pipe"] },
) => {
  stderr: NodeJS.ReadableStream | null;
  kill?(signal?: NodeJS.Signals | number): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(
    event: "close",
    listener: (code: number | null, signal?: NodeJS.Signals | null) => void,
  ): unknown;
};

/** How long taking the speech out of one file may run before ffmpeg is killed. */
export const AUDIO_EXTRACT_TIMEOUT_MS = 20 * 60_000;
/** The most audio taken from one file: three hours (about 43 MB at the 32 kbit/s used here). */
export const AUDIO_EXTRACT_MAX_SECONDS = 3 * 60 * 60;
/** The default cap on the extracted file, when the caller doesn't know the service's limit. */
export const AUDIO_EXTRACT_MAX_BYTES = 64 * 1024 * 1024;

export interface AudioExtractOptions {
  /** The upload's declared type: decides which containers ffmpeg may read it as. */
  mimeType: string;
  spawn?: AudioSpawnFunction;
  /** Kill ffmpeg after this long. */
  timeoutMs?: number;
  /** Stop writing after this much audio (`-t`). */
  maxSeconds?: number;
  /** Stop writing after this many bytes (`-fs`). */
  maxBytes?: number;
}

export function audioExtractArgs(
  input: string,
  output: string,
  options: Pick<AudioExtractOptions, "mimeType" | "maxSeconds" | "maxBytes"> & {
    /** The retry: every media container instead of the declared type's own (video/ffmpeg-input.ts). */
    anyMedia?: boolean;
  },
): string[] {
  return [
    ...COMMON_ARGS,
    ...safeInputArgs(options.mimeType, { anyMedia: options.anyMedia === true }),
    ...INPUT_THREAD_ARGS,
    "-i",
    input,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-b:a",
    "32k",
    ...OUTPUT_THREAD_ARGS,
    "-t",
    String(options.maxSeconds ?? AUDIO_EXTRACT_MAX_SECONDS),
    "-fs",
    String(options.maxBytes ?? AUDIO_EXTRACT_MAX_BYTES),
    output,
  ];
}

/**
 * Writes the audio of `input` to `output` (an .mp3 path). A failure is not retried, since the same
 * file fails the same way, with one exception: when ffmpeg refuses the file's container because it
 * is not on the list for the declared type (a voice note saved with the wrong type), it is tried
 * once more with every media container.
 */
export async function extractAudio(
  ffmpegPath: string,
  input: string,
  output: string,
  options: AudioExtractOptions,
): Promise<void> {
  const refusal = await whyNotMedia(input);
  if (refusal) throw new TranscriptionError(refusal, { retryable: false });
  const attempt = (anyMedia: boolean) =>
    runFfmpeg({
      // The same child process, seen through the few members this module and its tests use.
      spawn: (options.spawn ?? nodeSpawn) as unknown as SpawnFunction,
      command: resolveCommand(ffmpegPath),
      args: audioExtractArgs(input, output, { ...options, anyMedia }),
      cwd: path.dirname(output),
      timeoutMs: options.timeoutMs ?? AUDIO_EXTRACT_TIMEOUT_MS,
      doing: "taking the speech out of the file",
    });
  try {
    try {
      await attempt(false);
    } catch (error) {
      if (!refusedByFormatWhitelist(error) || !canWidenInput(options.mimeType)) throw error;
      await attempt(true);
    }
  } catch (error) {
    if (error instanceof VideoAssemblyError) {
      throw new TranscriptionError(error.message, { retryable: false, cause: error });
    }
    throw error;
  }
}
