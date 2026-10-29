import { cp, mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";

/*
 * Renders an EnmoTalkingHead reel: tsx scripts/render-talking-head.ts <props.json> <assets dir> <out.mp4>
 * The assets dir holds the files the props name (the graded edit, the speaker with alpha, the
 * soundtrack, the stills) and the logo SVGs; the brand fonts are added.
 * With STILLS="30,340,700" it renders those frames as PNGs next to <out> instead, for a check;
 * with FRAMES="0-60" it renders only that range of the video.
 */

const [propsFile, assetsDir, out] = process.argv.slice(2);
if (!propsFile || !assetsDir || !out) {
  throw new Error("usage: tsx scripts/render-talking-head.ts <props.json> <assets dir> <out.mp4>");
}
const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, "..");
const fontsDir = path.resolve(packageDir, "../providers/fonts");
const require = createRequire(path.resolve(packageDir, "../providers/package.json"));
type RenderFn = (options: Record<string, unknown>) => Promise<unknown>;
// @remotion/renderer is a dependency of @enmo/providers (the API renders with it), not of this package.
const { renderMedia, renderStill, selectComposition } = require("@remotion/renderer") as {
  renderMedia: RenderFn;
  renderStill: RenderFn;
  selectComposition: RenderFn;
};

const publicDir = path.join(path.dirname(out), "public");
await mkdir(publicDir, { recursive: true });
await cp(fontsDir, publicDir, { recursive: true });
await cp(assetsDir, publicDir, { recursive: true });
const inputProps = JSON.parse(await readFile(propsFile, "utf8")) as Record<string, unknown>;
const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE ?? null;

const serveUrl = await bundle({
  entryPoint: path.join(packageDir, "src/remotion.ts"),
  publicDir,
  rootDir: packageDir,
  enableCaching: false,
});
const composition = await selectComposition({
  serveUrl,
  id: "EnmoTalkingHead",
  inputProps,
  browserExecutable,
});

const stills = (process.env.STILLS ?? "")
  .split(",")
  .filter(Boolean)
  .map((frame) => Number(frame));
if (stills.length > 0) {
  for (const frame of stills) {
    const output = out.replace(/\.mp4$/, `-${String(frame).padStart(3, "0")}.png`);
    await renderStill({ composition, serveUrl, frame, output, inputProps, browserExecutable });
    console.log(`still ${output}`);
  }
} else {
  let shown = -1;
  const range = process.env.FRAMES?.split("-").map(Number);
  if (range && (range.length !== 2 || range.some((n) => !Number.isInteger(n) || n < 0))) {
    throw new Error(`FRAMES must be "<first>-<last>", not "${process.env.FRAMES}"`);
  }
  await renderMedia({
    frameRange: range ?? null,
    composition,
    serveUrl,
    codec: "h264",
    crf: 17,
    audioCodec: "aac",
    audioBitrate: "320k",
    outputLocation: out,
    inputProps,
    browserExecutable,
    concurrency: 4,
    onProgress: ({ progress }: { progress: number }) => {
      const step = Math.floor(progress * 10);
      if (step > shown) {
        shown = step;
        console.log(`rendering ${step * 10}%`);
      }
    },
  });
  console.log(`rendered ${out}`);
}
