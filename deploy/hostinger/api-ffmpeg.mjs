// The ffmpeg that comes with enmo-api.zip's npm install (docs/HOSTINGER.md). A Hostinger web app has
// no ffmpeg of its own, and without one a video goes out as its first clip. Anything wrong here only
// leaves it that way: a warning, never an API that doesn't start. An FFMPEG_PATH set by hand wins, and
// VIDEO_ASSEMBLER=noop turns it off.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/** What the assembly uses; only `-filters` and `-encoders` can tell whether a build has them. */
/** All the checks together: a hung binary may not hold up the API's start for longer than this. */
const CHECK_BUDGET_MS = 5_000;

const NEEDED = [
  ["-filters", "zoompan"],
  ["-filters", "overlay"],
  ["-encoders", "libx264"],
  ["-encoders", "aac"],
];

/** A 64×16 half-transparent white PNG: both a still and an overlay's image in the self-test. */
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAEAAAAAQCAYAAACm53kpAAAALElEQVR42u3QMQEAAAwCIKOvuQsiBwVI21sWAQIECBAgQIAAAQIECBAgYM8DO4f0xClrqGYAAAAASUVORK5CYII=",
  "base64",
);

/** How much of what a failed render printed the warning quotes. */
const STDERR_TAIL_CHARS = 400;

const COMMON = ["-hide_banner", "-nostdin", "-loglevel", "error", "-y"];

/**
 * A tiny assembly and its poster, with the options the real ones use (planAssembly in
 * packages/providers/src/video/ffmpeg-args.ts): footage, a still pushing each way, two overlays.
 * This file ships on its own, so it can't import them; ffmpeg-self-test.test.ts there fails when
 * the two drift apart. A build that only lists a filter can still refuse an option.
 */
export function selfTestArgs() {
  const push = (zoom) =>
    `zoompan=z='${zoom}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)/2':d=6:s=64x64:fps=30`;
  const still = (index, zoom) =>
    [
      `[${index}:v]scale=96:96:force_original_aspect_ratio=decrease`,
      "pad=96:96:(ow-iw)/2:(oh-ih)/2:color=0x1A120B",
      "setsar=1",
      push(zoom),
      "format=yuv420p",
      "trim=duration=0.200",
      `setpts=PTS-STARTPTS[v${index}]`,
    ].join(",");
  const footage = [
    "[0:v]setpts=PTS-STARTPTS",
    "fps=30",
    "scale=64:64:force_original_aspect_ratio=decrease",
    "pad=64:64:(ow-iw)/2:(oh-ih)/2:color=0x1A120B",
    "setsar=1",
    "format=yuv420p",
    "tpad=stop_mode=clone:stop_duration=0.200",
    "trim=duration=0.200",
    "setpts=PTS-STARTPTS[v0]",
  ].join(",");
  const graph = [
    footage,
    still(1, "1.08-0.08*on/6"),
    still(2, "1+0.08*on/6"),
    "[v0][v1][v2]concat=n=3:v=1:a=0[vcat]",
    "[vcat][3:v]overlay=x=0:y=8:enable='between(t,0.000,0.183)'[o0]",
    "[o0][4:v]overlay=x=0:y=8:enable='between(t,0.200,0.383)'[vout]",
  ].join(";");
  return {
    render: [
      ...COMMON,
      "-filter_complex_threads",
      "2",
      "-f",
      "lavfi",
      "-t",
      "0.200",
      "-threads",
      "1",
      "-i",
      "color=c=0x1A120B:s=64x64:r=30",
      "-threads",
      "1",
      "-i",
      "still.png",
      "-threads",
      "1",
      "-i",
      "still.png",
      "-threads",
      "1",
      "-i",
      "overlay.png",
      "-threads",
      "1",
      "-i",
      "overlay.png",
      "-f",
      "lavfi",
      "-t",
      "0.600",
      "-threads",
      "1",
      "-i",
      "anullsrc=channel_layout=stereo:sample_rate=48000",
      "-filter_complex",
      graph,
      "-map",
      "[vout]",
      "-map",
      "5:a",
      "-threads",
      "2",
      "-c:v",
      "libx264",
      "-profile:v",
      "high",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-r",
      "30",
      "-g",
      "60",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      "-map_metadata",
      "-1",
      "-t",
      "0.600",
      "video.mp4",
    ],
    poster: [
      ...COMMON,
      "-filter_threads",
      "1",
      "-threads",
      "1",
      "-i",
      "video.mp4",
      "-threads",
      "1",
      "-frames:v",
      "1",
      "-update",
      "1",
      "poster.png",
    ],
  };
}

/** Throws, with the end of what ffmpeg printed, unless the binary can do a real assembly. */
function renderSelfTest(binary, deadline, env) {
  const dir = mkdtempSync(path.join(tmpdir(), "enmo-ffmpeg-check-"));
  try {
    writeFileSync(path.join(dir, "still.png"), TINY_PNG);
    writeFileSync(path.join(dir, "overlay.png"), TINY_PNG);
    const { render, poster } = selfTestArgs();
    for (const args of [render, poster]) {
      const run = spawnSync(binary, args, {
        cwd: dir,
        encoding: "utf8",
        // Nothing of the API's environment: only what it takes to find a program.
        env: { PATH: env.PATH ?? "" },
        stdio: ["ignore", "ignore", "pipe"],
        timeout: Math.max(1, deadline - Date.now()),
        killSignal: "SIGKILL",
      });
      const printed = run.stderr?.trim().slice(-STDERR_TAIL_CHARS) ?? "";
      if (run.status !== 0) {
        throw new Error(
          `the self-test render ended with ${run.status ?? run.signal ?? run.error}: ${printed}`,
        );
      }
      const output = path.join(dir, args.at(-1));
      const size = statSync(output, { throwIfNoEntry: false })?.size ?? 0;
      if (size === 0) throw new Error(`the self-test render wrote no ${args.at(-1)}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function printed(binary, flag, deadline) {
  const run = spawnSync(binary, ["-hide_banner", flag], {
    encoding: "utf8",
    timeout: Math.max(1, deadline - Date.now()),
    killSignal: "SIGKILL",
  });
  if (run.status !== 0)
    throw new Error(`${flag} ended with ${run.status ?? run.signal ?? run.error}`);
  return run.stdout;
}

/** Sets env.FFMPEG_PATH to the bundled binary when it runs; returns the path, or null. */
export function useBundledFfmpeg(appDir, env = process.env, log = console) {
  if (env.FFMPEG_PATH?.trim()) return null;
  const assembler = env.VIDEO_ASSEMBLER?.trim();
  if (assembler === "noop" || assembler === "remotion") return null;
  const binary = path.join(appDir, "node_modules/@ffmpeg-installer/linux-x64/ffmpeg");
  try {
    chmodSync(binary, 0o755);
    const deadline = Date.now() + CHECK_BUDGET_MS;
    printed(binary, "-version", deadline);
    const lists = new Map();
    for (const [flag, name] of NEEDED) {
      if (!lists.has(flag)) lists.set(flag, printed(binary, flag, deadline));
      if (!lists.get(flag).includes(` ${name} `)) throw new Error(`it has no ${name}`);
    }
    renderSelfTest(binary, deadline, env);
  } catch (error) {
    log.warn(`bundled ffmpeg not used, videos stay first clips: ${error.message}`);
    return null;
  }
  env.FFMPEG_PATH = binary;
  return binary;
}
