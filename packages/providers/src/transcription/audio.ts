import { spawn as nodeSpawn } from "node:child_process";
import { TranscriptionError } from "./types";

/*
 * Footage is video, often gigabytes, and a transcription service takes a few tens of MB. ffmpeg
 * (FFMPEG_PATH) pulls the speech out as mono 16 kHz MP3: about 14 MB an hour, which is all a
 * speech model needs.
 */

/** The slice of child_process.spawn that extractAudio uses; tests inject a fake. */
export type AudioSpawnFunction = (
  command: string,
  args: readonly string[],
  options: { stdio: ["ignore", "ignore", "pipe"] },
) => {
  stderr: NodeJS.ReadableStream | null;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "close", listener: (code: number | null) => void): unknown;
};

export function audioExtractArgs(input: string, output: string): string[] {
  return ["-nostdin", "-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", output];
}

/** Writes the audio of `input` to `output` (an .mp3 path). */
export function extractAudio(
  ffmpegPath: string,
  input: string,
  output: string,
  spawn: AudioSpawnFunction = nodeSpawn,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, audioExtractArgs(input, output), {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      // Only the tail matters for an error message; ffmpeg is chatty.
      stderr = (stderr + chunk.toString()).slice(-400);
    });
    child.once("error", (error) =>
      reject(
        new TranscriptionError(`Could not start ffmpeg: ${error.message}`, {
          retryable: false,
          cause: error,
        }),
      ),
    );
    child.once("close", (code) => {
      if (code === 0) resolve();
      else {
        reject(
          new TranscriptionError(
            `ffmpeg could not read the speech from this file (exit ${code ?? "?"}): ${stderr.trim()}`,
            { retryable: false },
          ),
        );
      }
    });
  });
}
