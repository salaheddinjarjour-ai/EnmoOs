import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

/*
 * A stand-in ffmpeg for the pipeline tests of FFMPEG_PATH (no ffmpeg binary exists here): a shell
 * script that the real FfmpegAssembler runs through the real child_process.spawn. Each run leaves
 * its arguments, working directory listing and the scratch files' bytes (clips, overlay lines) in
 * `runs()`, then writes the file its last argument names, as ffmpeg would: a 1080×1920 PNG for the
 * poster run, placeholder bytes for the video. `failWith` makes every run print to stderr and exit
 * 1; `killEveryRun` makes it die of SIGKILL.
 */

/** One ffmpeg run as the script recorded it. */
export interface FakeFfmpegRun {
  args: string[];
  /** The scratch directory it ran in. */
  cwd: string;
  /** The scratch directory's files when it started, with their bytes. */
  files: Map<string, Buffer>;
}

export interface FakeFfmpeg {
  /** FFMPEG_PATH. */
  readonly path: string;
  /** What the video runs write (the poster run writes a PNG). */
  readonly videoBytes: Buffer;
  /** Every run so far (assembly and poster runs alike), in start order. */
  runs(): Promise<FakeFfmpegRun[]>;
  /** Every run from now prints `stderr` and exits 1; null restores success. */
  failWith(stderr: string | null): Promise<void>;
  /** Every run from now dies of SIGKILL (or no longer does). */
  killEveryRun(on: boolean): Promise<void>;
  remove(): Promise<void>;
}

const VIDEO_BYTES = Buffer.from("ffmpeg stand-in mp4\n");

function script(dir: string): string {
  return `#!/bin/sh
dir='${dir}'
run="$dir/runs/$(date +%s%N)-$$"
mkdir -p "$run/files"
for arg in "$@"; do printf '%s\\n' "$arg"; done > "$run/args"
pwd > "$run/cwd"
for file in *; do
  if [ -f "$file" ]; then cp "$file" "$run/files/"; fi
done
if [ -f "$dir/kill" ]; then kill -9 $$; fi
if [ -f "$dir/fail" ]; then cat "$dir/fail" >&2; exit 1; fi
for last in "$@"; do :; done
case "$last" in
  *.png) cp "$dir/poster.png" "$last" ;;
  *) cp "$dir/video.mp4" "$last" ;;
esac
`;
}

export async function createFakeFfmpeg(): Promise<FakeFfmpeg> {
  const dir = await mkdtemp(path.join(tmpdir(), "enmo-fake-ffmpeg-"));
  await mkdir(path.join(dir, "runs"));
  const poster = await sharp({
    create: { width: 1080, height: 1920, channels: 3, background: { r: 180, g: 110, b: 60 } },
  })
    .png()
    .toBuffer();
  await writeFile(path.join(dir, "poster.png"), poster);
  await writeFile(path.join(dir, "video.mp4"), VIDEO_BYTES);
  const binary = path.join(dir, "ffmpeg");
  await writeFile(binary, script(dir), "utf8");
  await chmod(binary, 0o755);

  return {
    path: binary,
    videoBytes: VIDEO_BYTES,
    async runs() {
      const names = (await readdir(path.join(dir, "runs"))).sort();
      const runs: FakeFfmpegRun[] = [];
      for (const name of names) {
        const run = path.join(dir, "runs", name);
        const args = (await readFile(path.join(run, "args"), "utf8")).split("\n").slice(0, -1);
        const cwd = (await readFile(path.join(run, "cwd"), "utf8")).trim();
        const files = new Map<string, Buffer>();
        for (const file of await readdir(path.join(run, "files"))) {
          files.set(file, await readFile(path.join(run, "files", file)));
        }
        runs.push({ args, cwd, files });
      }
      return runs;
    },
    async failWith(stderr) {
      const file = path.join(dir, "fail");
      if (stderr === null) await rm(file, { force: true });
      else await writeFile(file, stderr, "utf8");
    },
    async killEveryRun(on) {
      const file = path.join(dir, "kill");
      if (on) await writeFile(file, "", "utf8");
      else await rm(file, { force: true });
    },
    remove: () => rm(dir, { recursive: true, force: true }),
  };
}
