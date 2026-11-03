// The ffmpeg that comes with enmo-api.zip's npm install (docs/HOSTINGER.md). A Hostinger web app has
// no ffmpeg of its own, and without one a video goes out as its first clip. Anything wrong here only
// leaves it that way: a warning, never an API that doesn't start. An FFMPEG_PATH or a VIDEO_ASSEMBLER
// set by hand wins, so VIDEO_ASSEMBLER=noop turns it off.
import { spawnSync } from "node:child_process";
import { chmodSync } from "node:fs";
import path from "node:path";

/** What the assembly uses; only `-filters` and `-encoders` can tell whether a build has them. */
const NEEDED = [
  ["-filters", "zoompan"],
  ["-filters", "overlay"],
  ["-encoders", "libx264"],
  ["-encoders", "aac"],
];

function printed(binary, flag) {
  const run = spawnSync(binary, ["-hide_banner", flag], { encoding: "utf8", timeout: 15_000 });
  if (run.status !== 0)
    throw new Error(`${flag} ended with ${run.status ?? run.signal ?? run.error}`);
  return run.stdout;
}

/** Sets env.FFMPEG_PATH to the bundled binary when it runs; returns the path, or null. */
export function useBundledFfmpeg(appDir, env = process.env, log = console) {
  if (env.FFMPEG_PATH?.trim()) return null;
  const assembler = env.VIDEO_ASSEMBLER?.trim();
  if (assembler && assembler !== "auto") return null;
  const binary = path.join(appDir, "node_modules/@ffmpeg-installer/linux-x64/ffmpeg");
  try {
    chmodSync(binary, 0o755);
    printed(binary, "-version");
    for (const [flag, name] of NEEDED) {
      if (!printed(binary, flag).includes(` ${name} `)) throw new Error(`it has no ${name}`);
    }
  } catch (error) {
    log.warn(`bundled ffmpeg not used, videos stay first clips: ${error.message}`);
    return null;
  }
  env.FFMPEG_PATH = binary;
  return binary;
}
