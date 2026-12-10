import { describe, expect, it } from "vitest";
import { buildApp } from "../app";
import { loadConfig, TEST_TOKEN_ENC_KEY } from "../config";
import { createDeps } from "../deps";
import { seesTouch } from "./client-access";

/*
 * Every route an Editor can call says which client projects it touches (plugins/client-access.ts):
 * the app is built here without a database, so a route added without saying fails this test, not
 * only the server's start. The checks themselves are tested against the database in
 * test/integration/client-access.test.ts.
 */

const config = loadConfig({
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  // Never reached: routes are only declared.
  DATABASE_URL: "postgresql://nobody:nothing@127.0.0.1:1/none",
  REDIS_URL: "redis://127.0.0.1:1",
  BULLMQ_PREFIX: "client-access-test",
  SCHEDULERS_ENABLED: "false",
  APP_ORIGINS: "http://app.enmo.test",
  LLM_PROVIDER: "mock",
  VISUAL_PROVIDER: "mock",
  PUBLISH_MODE: "dry-run",
  STORAGE_DRIVER: "local",
  TOKEN_ENC_KEY: TEST_TOKEN_ENC_KEY,
});

describe("the routes an Editor can call", () => {
  it("each say which client projects they touch", async () => {
    const app = await buildApp(createDeps(config));
    await app.ready();
    const rules = new Map(
      app.clientAccessRules.map((rule) => [`${rule.method} ${rule.url}`, rule.rule]),
    );
    expect([...rules.values()]).not.toContain("missing");
    // The row in the address is read whatever the rest of the path is.
    expect(rules.get("GET /v1/campaigns/:id/agent-runs")).toBe("address");
    expect(rules.get("GET /v1/design/artifacts/:id/file")).toBe("address");
    expect(rules.get("GET /v1/clients/:id/skill")).toBe("address");
    // Lists narrow themselves; a route about nobody's client says so.
    expect(rules.get("GET /v1/clients")).toBe("scoped");
    expect(rules.get("GET /v1/events")).toBe("scoped");
    expect(rules.get("GET /v1/auth/me")).toBe("none");
    // A route only managers and admins call isn't listed: they see every project.
    expect(rules.has("POST /v1/clients/:id/archive")).toBe(false);
    await app.close().catch(() => undefined);
  }, 60_000);
});

describe("seesTouch", () => {
  const scope = { all: false, ids: new Set(["c1"]) } as const;

  it("lets through rows of the person's projects, and rows of nobody's that are theirs", () => {
    expect(seesTouch(scope, { clientId: "c1", what: "Post" }, "u1")).toBe(true);
    expect(seesTouch(scope, { clientId: "c2", what: "Post" }, "u1")).toBe(false);
    expect(seesTouch(scope, { clientId: null, people: ["u1"], what: "Task" }, "u1")).toBe(true);
    expect(seesTouch(scope, { clientId: null, people: [null, "u2"], what: "Task" }, "u1")).toBe(
      false,
    );
    // A task given to them in another project is still theirs.
    expect(seesTouch(scope, { clientId: "c2", people: ["u1"], what: "Task" }, "u1")).toBe(true);
    expect(seesTouch({ all: true }, { clientId: "c9", what: "Post" }, "u1")).toBe(true);
  });
});
