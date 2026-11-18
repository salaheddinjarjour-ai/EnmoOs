import { buildApp } from "./app";
import { loadConfig } from "./config";
import { createDeps } from "./deps";
import { startDesignGateway, type DesignGatewayServer } from "./design/gateway-server";
import { startWorkers, type WorkerRuntime } from "./jobs/runtime";
import { createSiteFetcher } from "./lib/safe-fetch";
import { onShutdown } from "./lib/shutdown";
import { e2eClock, e2eSiteFetcher } from "./routes/e2e-hooks";
import { bootstrapSeedAdmin } from "./services/bootstrap";
import { recordStart } from "./services/health/system-events";

/* HTTP entrypoint: `node dist/server.js` (Render web service) or `pnpm dev` (tsx watch). */

const config = loadConfig();
// A browser-test API (ENMO_E2E=1, never production) runs on a clock its test hooks can move.
const clock = e2eClock(process.env, config);
// ...and reads one fixture website, so a browser test can onboard a client with a URL offline.
const siteFetcher = e2eSiteFetcher(process.env, config, createSiteFetcher());
const deps = createDeps(config, {
  ...(clock ? { clock } : {}),
  ...(siteFetcher ? { siteFetcher } : {}),
});
let worker: WorkerRuntime | undefined;
let designGateway: DesignGatewayServer | undefined;

try {
  const app = await buildApp(deps);
  await bootstrapSeedAdmin(deps);
  if (config.EMBEDDED_WORKER) worker = await startWorkers(deps);
  await app.listen({ host: config.HOST, port: config.PORT });
  // The Design workspace's own origin, when a daemon is configured (apps/api/src/design).
  if (config.OPEN_DESIGN_URL) designGateway = await startDesignGateway(deps);

  onShutdown(deps.logger, async () => {
    await designGateway?.close();
    await app.close();
    await worker?.close();
    await deps.close();
  });
  // This start, what the start file checked first, and any start that never got this far. Not
  // waited for: it is a record of the start, not a part of it, and it never rejects.
  void recordStart(deps);
} catch (error) {
  deps.logger.fatal({ err: error }, "API failed to start");
  await designGateway?.close();
  await worker?.close();
  await deps.close();
  process.exit(1);
}
