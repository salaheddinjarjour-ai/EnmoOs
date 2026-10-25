import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { mimeTypeForKey } from "@enmo/providers";
import sharp from "sharp";

const run = promisify(execFile);

/** sha256 of a file, streamed (videos are tens of megabytes). */
export async function sha256File(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** A stable id for an imported row: the same inputs always give the same id (fits Id: 64 chars). */
export function stableId(...parts: string[]): string {
  return `imp${createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 24)}`;
}

/** The content type a delivered file's name implies (png, jpg, mp4, pdf…). */
export function mimeTypeOfFile(file: string): string {
  return mimeTypeForKey(path.basename(file));
}

export interface MediaInfo {
  mimeType: string;
  kind: "IMAGE" | "VIDEO";
  bytes: number;
  width: number;
  height: number;
  durationSec: number | null;
}

export interface FfTools {
  ffmpeg: string;
  ffprobe: string;
}

/** ffmpeg from FFMPEG_PATH (ffprobe beside it, or FFPROBE_PATH), else both from the PATH. */
export function ffTools(
  env: { FFMPEG_PATH?: string | undefined },
  processEnv = process.env,
): FfTools {
  const ffmpeg = env.FFMPEG_PATH ?? "ffmpeg";
  const sibling =
    env.FFMPEG_PATH && path.basename(env.FFMPEG_PATH).startsWith("ffmpeg")
      ? path.join(
          path.dirname(env.FFMPEG_PATH),
          path.basename(env.FFMPEG_PATH).replace("ffmpeg", "ffprobe"),
        )
      : "ffprobe";
  return { ffmpeg, ffprobe: processEnv.FFPROBE_PATH ?? sibling };
}

/** Size, type and (for a video) length of a delivered image or video. */
export async function probeMedia(file: string, tools: FfTools): Promise<MediaInfo> {
  const mimeType = mimeTypeOfFile(file);
  const { size } = await stat(file);
  if (mimeType.startsWith("image/")) {
    const meta = await sharp(file).metadata();
    if (!meta.width || !meta.height) throw new Error(`Could not read the size of ${file}`);
    return {
      mimeType,
      kind: "IMAGE",
      bytes: size,
      width: meta.width,
      height: meta.height,
      durationSec: null,
    };
  }
  if (mimeType.startsWith("video/")) {
    const { stdout } = await run(tools.ffprobe, [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height:format=duration",
      "-of",
      "json",
      file,
    ]);
    const parsed = JSON.parse(stdout) as {
      streams?: { width?: number; height?: number }[];
      format?: { duration?: string };
    };
    const stream = parsed.streams?.[0];
    const duration = Number(parsed.format?.duration);
    if (!stream?.width || !stream.height || !(duration > 0)) {
      throw new Error(`ffprobe could not read the video ${file}`);
    }
    return {
      mimeType,
      kind: "VIDEO",
      bytes: size,
      width: stream.width,
      height: stream.height,
      durationSec: Math.round(duration * 100) / 100,
    };
  }
  throw new Error(`${file} is neither an image nor a video (${mimeType})`);
}

/** The poster of a video: a given JPEG as is, else its first frame as a JPEG. */
export async function posterBytes(
  videoFile: string,
  poster: string | undefined,
  tools: FfTools,
): Promise<Buffer> {
  if (poster) return readFile(poster);
  const dir = await mkdtemp(path.join(tmpdir(), "enmo-import-poster-"));
  try {
    const out = path.join(dir, "poster.jpg");
    await run(tools.ffmpeg, [
      "-v",
      "error",
      "-y",
      "-i",
      videoFile,
      "-frames:v",
      "1",
      "-q:v",
      "3",
      out,
    ]);
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
