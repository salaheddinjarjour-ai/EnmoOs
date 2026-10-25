// Hostinger's entry file for api.enmo.marketing (docs/HOSTINGER.md). Applies any pending Prisma
// migrations, points FFMPEG_PATH at the bundled ffmpeg, then boots the API. A Hostinger web app is
// a single process with no separate background worker, so the queue consumers and schedulers run
// inside it (EMBEDDED_WORKER=true).
import { spawnSync } from "node:child_process";
import { chmodSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { useBundledFfmpeg } from "./ffmpeg.mjs";

process.setSourceMapsEnabled(true);

// Hostinger's install can leave Prisma's downloaded engine binaries without the execute bit, and
// migrate deploy then fails with EACCES. Restore it before spawning them.
const enginesDir = path.join(import.meta.dirname, "node_modules/@prisma/engines");
try {
  for (const name of readdirSync(enginesDir)) {
    if (/^(schema-engine|query-engine|migration-engine)/.test(name)) {
      chmodSync(path.join(enginesDir, name), 0o755);
    }
  }
} catch (error) {
  console.warn(`could not mark Prisma engines executable: ${error.message}`);
}

const prismaDir = path.dirname(createRequire(import.meta.url).resolve("prisma/package.json"));
const migrate = spawnSync(
  process.execPath,
  [path.join(prismaDir, "build/index.js"), "migrate", "deploy"],
  {
    cwd: import.meta.dirname,
    stdio: "inherit",
  },
);
if (migrate.status !== 0) {
  console.error(
    `prisma migrate deploy failed (${migrate.status ?? migrate.signal}); the API was not started`,
  );
  process.exit(1);
}

// Before the server reads its config: FFMPEG_PATH, unless set, becomes the ffmpeg npm installed
// from ffmpeg-static. Without a working one the API boots as before, and the log says why.
const ffmpeg = useBundledFfmpeg({ dir: import.meta.dirname });
if (ffmpeg.ffmpegPath) console.log(ffmpeg.message);
else console.warn(ffmpeg.message);

await import("./dist/server.js");
