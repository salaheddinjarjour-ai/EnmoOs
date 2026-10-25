// @ts-check
// The ffmpeg that api.enmo.marketing renders video with (docs/HOSTINGER.md "Video"). Hostinger's
// web apps have no ffmpeg, so the upload lists ffmpeg-static as an optional dependency
// (scripts/hostinger-package.mjs): npm install downloads a static Linux build into node_modules,
// and a failed download only leaves it out. start.mjs calls useBundledFfmpeg before it imports the
// server, so VIDEO_ASSEMBLER=auto and the clip cutter find it through FFMPEG_PATH as on any host.
import { spawnSync } from "node:child_process";
import { chmodSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/** How long `ffmpeg -version` may take before the bundled binary is given up on. */
export const FFMPEG_PROBE_TIMEOUT_MS = 5_000;

const WITHOUT_FFMPEG = "so videos keep their first clip and clips can't be rendered";

/**
 * Sets env.FFMPEG_PATH to the ffmpeg npm installed in `dir` when FFMPEG_PATH is unset (or blank,
 * as the config reads it) and that binary runs. Never throws: without a working ffmpeg the API
 * boots as it would without one. The message is the one line start.mjs logs.
 *
 * @param {{ dir: string, env?: Record<string, string | undefined>, timeoutMs?: number }} options
 * @returns {{ ffmpegPath: string | null, message: string }}
 */
export function useBundledFfmpeg({ dir, env = process.env, timeoutMs = FFMPEG_PROBE_TIMEOUT_MS }) {
  const configured = env.FFMPEG_PATH?.trim();
  if (configured) {
    return {
      ffmpegPath: configured,
      message: `ffmpeg: FFMPEG_PATH (${configured}); the bundled ffmpeg is not used`,
    };
  }
  /** @param {string} why */
  const none = (why) => ({ ffmpegPath: null, message: `ffmpeg: none (${why}), ${WITHOUT_FFMPEG}` });

  /** @type {unknown} */
  let binary;
  try {
    // ffmpeg-static exports the binary's path (null on a platform it has no build for).
    binary = createRequire(path.join(dir, "package.json"))("ffmpeg-static");
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== "MODULE_NOT_FOUND") {
      return none(`ffmpeg-static could not be loaded: ${/** @type {Error} */ (error).message}`);
    }
    return none("ffmpeg-static is not installed; npm leaves it out when its download fails");
  }
  if (typeof binary !== "string") return none("ffmpeg-static has no build for this platform");
  try {
    if (!statSync(binary).isFile()) throw new Error("not a file");
  } catch {
    return none(`ffmpeg-static has no binary at ${binary}: its install step didn't download one`);
  }

  // As with Prisma's engines, the install can leave the downloaded binary without the execute bit.
  try {
    chmodSync(binary, 0o755);
  } catch {
    // The probe says whether it runs anyway.
  }
  const probe = spawnSync(binary, ["-hide_banner", "-version"], {
    encoding: "utf8",
    env: { PATH: env.PATH ?? "" },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: timeoutMs,
    killSignal: "SIGKILL",
  });
  /** @param {string} how */
  const failed = (how) => none(`the bundled ffmpeg at ${binary} ${how}`);
  if (probe.error) {
    const code = /** @type {NodeJS.ErrnoException} */ (probe.error).code;
    return failed(code === "ETIMEDOUT" ? `timed out after ${timeoutMs} ms` : probe.error.message);
  }
  if (probe.status !== 0) {
    const printed = probe.stderr.trim().split("\n").at(-1)?.slice(0, 200);
    const how = probe.signal ? `was killed by ${probe.signal}` : `exited with ${probe.status}`;
    return failed(printed ? `${how}: ${printed}` : how);
  }
  const version = /^ffmpeg version (\S+)/.exec(probe.stdout)?.[1];
  if (!version) return failed("did not print an ffmpeg version");

  env.FFMPEG_PATH = binary;
  return { ffmpegPath: binary, message: `ffmpeg: the bundled ffmpeg ${version} (${binary})` };
}
