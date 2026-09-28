import { buildApp } from "./app";
import { loadConfig } from "./config";
import { createDeps } from "./deps";
import { startWorkers, type WorkerRuntime } from "./jobs/runtime";
import { onShutdown } from "./lib/shutdown";
import { e2eClock } from "./routes/e2e-hooks";
import { bootstrapSeedAdmin } from "./services/bootstrap";

/* HTTP entrypoint: `node dist/server.js` (Render web service) or `pnpm dev` (tsx watch). */

const config = loadConfig();
// A browser-test API (ENMO_E2E=1, never production) runs on a clock its test hooks can move.
const clock = e2eClock(process.env, config);
const deps = createDeps(config, clock ? { clock } : {});
let worker: WorkerRuntime | undefined;

try {
  const app = await buildApp(deps);
  await bootstrapSeedAdmin(deps);
  if (config.EMBEDDED_WORKER) worker = await startWorkers(deps);
  await app.listen({ host: config.HOST, port: config.PORT });

  onShutdown(deps.logger, async () => {
    await app.close();
    await worker?.close();
    await deps.close();
  });
} catch (error) {
  deps.logger.fatal({ err: error }, "API failed to start");
  await worker?.close();
  await deps.close();
  process.exit(1);
}
