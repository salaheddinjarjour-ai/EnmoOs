import { execFile } from "node:child_process";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { bundle } from "@remotion/bundler";
import { MUSIC_BEDS } from "@enmo/shared";
import { assemblePublicDir } from "../src/bundle";
import {
  DESIGNED_COMPOSITION_ID,
  designedCaptions,
  designedSheetFrames,
  designedTimeline,
  type DesignedProps,
} from "../src/designed/props";
import { SAMPLE_DESIGNED_PROPS } from "../src/designed/sample";

/*
 * Renders the sample EnmoDesigned reel for a look: tsx scripts/render-designed.ts <out.mp4>
 * The bundle gets the brand fonts and the music beds as its public directory (as the real build
 * does), the sample plays the pulse bed, and the MP4 is measured with ffmpeg (ebur128 over the whole
 * file, volumedetect over the last half second). With STILLS=1 the contact-sheet frames
 * (designedSheetFrames) and every cut's frame are rendered as PNGs next to <out> instead, so the
 * captions, the kashida, the emphasis colours and the end card can be checked by eye.
 */

const run = promisify(execFile);
const FFMPEG = "/usr/bin/ffmpeg";

const [out] = process.argv.slice(2) as [string];
if (!out) throw new Error("usage: tsx scripts/render-designed.ts <out.mp4>");
const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, "..");
const require = createRequire(path.resolve(packageDir, "../providers/package.json"));
type RenderFn = (options: Record<string, unknown>) => Promise<unknown>;
// @remotion/renderer is a dependency of @enmo/providers (the API renders with it), not of this package.
const { renderMedia, renderStill, selectComposition } = require("@remotion/renderer") as {
  renderMedia: RenderFn;
  renderStill: RenderFn;
  selectComposition: (options: Record<string, unknown>) => Promise<{
    durationInFrames: number;
    fps: number;
    width: number;
    height: number;
  }>;
};

const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE ?? null;
await mkdir(path.dirname(out), { recursive: true });

const publicDir = await assemblePublicDir();
const bundleDir = path.join(path.dirname(out), "bundle");
await rm(bundleDir, { recursive: true, force: true });
const serveUrl = await bundle({
  entryPoint: path.join(packageDir, "src/remotion.ts"),
  outDir: bundleDir,
  publicDir,
  rootDir: packageDir,
  enableCaching: false,
});
await rm(publicDir, { recursive: true, force: true });

// Public files are served under /public in a render; staticFile() would say the same.
const bed = MUSIC_BEDS[SAMPLE_DESIGNED_PROPS.spec.music.bed];
const music = await stat(path.join(serveUrl, "public", "music", bed.file)).catch(() => null);
const inputProps: DesignedProps = {
  ...SAMPLE_DESIGNED_PROPS,
  musicSrc: music ? `/public/music/${bed.file}` : null,
};
if (!music) console.warn("no music bed in the bundle: rendering silent");

const composition = await selectComposition({
  serveUrl,
  id: DESIGNED_COMPOSITION_ID,
  inputProps,
  browserExecutable,
  logLevel: "error",
});
console.log(
  `${DESIGNED_COMPOSITION_ID}: ${composition.width}×${composition.height}, ${composition.durationInFrames} frames at ${composition.fps} fps`,
);

const timeline = designedTimeline(inputProps);
const captions = designedCaptions(inputProps);
console.log(
  `cuts at frames ${timeline.scenes.map((scene) => scene.from).join(", ")}; hit at ${timeline.hitFrame}`,
);
for (const card of captions.cards) {
  console.log(
    `card scene ${card.sceneIndex + 1}/${card.cardIndex + 1}: frames ${card.from}–${card.to}, typed by ${card.typedAt}, bottom ${card.bottom}px`,
  );
}

if (process.env.STILLS) {
  const frames = new Set<number>(designedSheetFrames(inputProps).map((tile) => tile.frame));
  for (const scene of timeline.scenes) frames.add(scene.from);
  frames.add(timeline.hitFrame);
  frames.add(timeline.hitFrame + 2);
  for (const frame of [...frames].sort((a, b) => a - b)) {
    const output = out.replace(/\.mp4$/, `-${String(frame).padStart(3, "0")}.png`);
    await renderStill({
      composition,
      serveUrl,
      frame,
      output,
      inputProps,
      browserExecutable,
      logLevel: "error",
    });
    console.log(`still ${output}`);
  }
} else {
  let shown = -1;
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    crf: 18,
    audioCodec: "aac",
    pixelFormat: "yuv420p",
    colorSpace: "bt709",
    outputLocation: out,
    inputProps,
    browserExecutable,
    concurrency: 2,
    logLevel: "error",
    onProgress: ({ progress }: { progress: number }) => {
      const step = Math.floor(progress * 10);
      if (step > shown) {
        shown = step;
        console.log(`rendering ${step * 10}%`);
      }
    },
  });
  console.log(`rendered ${out}`);

  const { stderr: loudness } = await run(FFMPEG, [
    "-hide_banner",
    "-nostats",
    "-i",
    out,
    "-af",
    "ebur128=framelog=quiet",
    "-f",
    "null",
    "-",
  ]);
  const integrated = /I:\s*(-?[\d.]+)\s*LUFS/.exec(loudness)?.[1] ?? "?";
  const seconds = composition.durationInFrames / composition.fps;
  const { stderr: tail } = await run(FFMPEG, [
    "-hide_banner",
    "-nostats",
    "-ss",
    String(seconds - 0.5),
    "-i",
    out,
    "-af",
    "volumedetect",
    "-f",
    "null",
    "-",
  ]);
  const tailMax = /max_volume:\s*(-?[\d.]+|-inf)\s*dB/.exec(tail)?.[1] ?? "?";
  const { stderr: probe } = await run(FFMPEG, ["-hide_banner", "-i", out]).catch(
    (error: { stderr?: string }) => ({ stderr: error.stderr ?? "" }),
  );
  const duration = /Duration:\s*([\d:.]+)/.exec(probe)?.[1] ?? "?";
  const report = [
    `file: ${out}`,
    `duration: ${duration} (${seconds.toFixed(2)} s planned)`,
    `integrated loudness: ${integrated} LUFS`,
    `last 0.5 s max volume: ${tailMax} dB`,
    `music hit frame: ${timeline.hitFrame} (${(timeline.hitFrame / composition.fps).toFixed(2)} s)`,
  ].join("\n");
  console.log(report);
  await writeFile(out.replace(/\.mp4$/, "-report.txt"), `${report}\n`);
}

console.log(`bundle kept at ${bundleDir} (${(await readdir(bundleDir)).length} entries)`);
