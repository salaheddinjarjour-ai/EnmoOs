import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { bundleReel } from "../src/bundle";

/*
 * `pnpm --filter @enmo/motion build`: the Remotion bundle the API renders reels from
 * (packages/motion/build, gitignored; turbo caches it as this package's build output).
 */

async function sizeOf(dir: string): Promise<number> {
  let bytes = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) bytes += (await stat(path.join(entry.parentPath, entry.name))).size;
  }
  return bytes;
}

const started = performance.now();
let reported = -1;
const outDir = await bundleReel({
  onProgress: (percent) => {
    const step = Math.floor(percent / 25) * 25;
    if (step > reported) {
      reported = step;
      console.log(`bundling the reel: ${step}%`);
    }
  },
});
const seconds = ((performance.now() - started) / 1000).toFixed(1);
const megabytes = ((await sizeOf(outDir)) / 1024 / 1024).toFixed(1);
console.log(`Remotion bundle: ${outDir} (${megabytes} MB) in ${seconds}s`);
