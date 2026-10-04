import { cp, mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";

/*
 * Renders an EnmoTalkingHead reel: tsx scripts/render-talking-head.ts <props.json> <assets dir> <out.mp4>
 * The assets dir holds the edit (props.video) and enmo-logo-white.svg; the brand fonts are added.
 */

const [propsFile, assetsDir, out] = process.argv.slice(2) as [string, string, string];
const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, "..");
const fontsDir = path.resolve(packageDir, "../providers/fonts");
const require = createRequire(path.resolve(packageDir, "../providers/package.json"));
type RenderFn = (options: Record<string, unknown>) => Promise<unknown>;
// @remotion/renderer is a dependency of @enmo/providers (the API renders with it), not of this package.
const { renderMedia, selectComposition } = require("@remotion/renderer") as {
  renderMedia: RenderFn;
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
let shown = -1;
await renderMedia({
  composition,
  serveUrl,
  codec: "h264",
  crf: 17,
  audioCodec: "aac",
  audioBitrate: "192k",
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
