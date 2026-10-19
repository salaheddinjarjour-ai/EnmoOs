// Hostinger's entry file for api.enmo.marketing (docs/HOSTINGER.md). Applies any pending Prisma
// migrations, then boots the API. A Hostinger web app is a single process with no separate
// background worker, so the queue consumers and schedulers run inside it (EMBEDDED_WORKER=true).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

process.setSourceMapsEnabled(true);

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

await import("./dist/server.js");
