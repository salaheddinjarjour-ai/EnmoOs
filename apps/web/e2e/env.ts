/* Constants shared by playwright.config.ts and the specs (e.g. `import { E2E_ADMIN } from "./env"`). */

/** A port from the environment, or the default; a value that is not a port is refused. */
function port(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} must be a port number, not "${raw}"`);
  }
  return value;
}

/** E2E_API_PORT / E2E_WEB_PORT move the suite off 4100 / 3100, so two worktrees can run it at once. */
export const API_PORT = port("E2E_API_PORT", 4100);
export const WEB_PORT = port("E2E_WEB_PORT", 3100);
export const API_URL = `http://localhost:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

/**
 * The Design workspace: the API's gateway listens on the port above the API's, in front of the
 * fake OpenDesign (e2e/fake-design.ts) that phase12.design starts on the port above that.
 */
export const DESIGN_GATEWAY_PORT = API_PORT + 1;
export const DESIGN_GATEWAY_ORIGIN = `http://localhost:${DESIGN_GATEWAY_PORT}`;
export const DESIGN_DAEMON_PORT = API_PORT + 2;
export const DESIGN_DAEMON_URL = `http://127.0.0.1:${DESIGN_DAEMON_PORT}`;

/** Created on API boot from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD (the database starts empty). */
export const E2E_ADMIN = { email: "admin@enmo.test", password: "enmo-admin-pass-123" } as const;

/**
 * The API's PIPELINE_ACTIONS: the whole pipeline (the Strategist's angles and hooks for the
 * campaign, then per post copy, the Visual Director's masters, the Adapter's platform variants and
 * Manager QA). E2E_PIPELINE_ACTIONS narrows it, e.g. write,qa to replay the Phase 2 story alone.
 */
export const PIPELINE_ACTIONS =
  process.env.E2E_PIPELINE_ACTIONS ?? "strategy,write,direct,adapt,qa";
