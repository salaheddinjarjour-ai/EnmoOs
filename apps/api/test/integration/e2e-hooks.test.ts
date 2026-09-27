import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/app";
import { createDeps, type Deps } from "../../src/deps";
import { DAY_MS, OffsetClock } from "../../src/lib/clock";
import type { ApiApp } from "../../src/types";
import { browserHeaders, buildTestApp, createTempStorageDir, testConfig } from "../helpers/app";
import { createTeam, type Team } from "../helpers/route-fixtures";

/*
 * The browser-test hooks (routes/e2e-hooks.ts) that let Playwright move the API through weeks: the
 * API clock's offset, and tick.metrics and tick.analyst run by name on that clock. They exist only
 * with ENMO_E2E=1 outside production.
 */

let app: ApiApp;
let deps: Deps;
let clock: OffsetClock;
let team: Team;
let removeStorage: () => Promise<void>;
const previousE2e = process.env.ENMO_E2E;

beforeAll(async () => {
  process.env.ENMO_E2E = "1";
  const storage = await createTempStorageDir();
  removeStorage = () => storage.remove();
  clock = new OffsetClock();
  deps = createDeps(testConfig({ STORAGE_LOCAL_DIR: storage.path }), { clock });
  app = await buildApp(deps);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await deps.close();
  await removeStorage();
  if (previousE2e === undefined) delete process.env.ENMO_E2E;
  else process.env.ENMO_E2E = previousE2e;
});

const send = (method: "GET" | "POST", url: string, cookie: string, payload?: object) =>
  app.inject({
    method,
    url,
    headers: browserHeaders(cookie),
    ...(payload ? { payload } : {}),
  });

describe("the API clock hook", () => {
  it("moves the clock routes, workers and ticks read, and only for an admin", async () => {
    team = await createTeam();
    const start = await send("GET", "/v1/e2e/clock", team.cookies.admin);
    expect(start.statusCode, start.body).toBe(200);
    expect(start.json()).toMatchObject({ offsetMs: 0 });

    const week = await send("POST", "/v1/e2e/clock", team.cookies.admin, { advanceMs: 7 * DAY_MS });
    expect(week.statusCode, week.body).toBe(200);
    expect(week.json()).toMatchObject({ offsetMs: 7 * DAY_MS });
    expect(clock.now().getTime() - Date.now()).toBeGreaterThan(7 * DAY_MS - 60_000);

    const twoWeeks = await send("POST", "/v1/e2e/clock", team.cookies.admin, {
      advanceMs: 7 * DAY_MS,
    });
    expect(twoWeeks.json()).toMatchObject({ offsetMs: 14 * DAY_MS });

    const reset = await send("POST", "/v1/e2e/clock", team.cookies.admin, { offsetMs: 0 });
    expect(reset.json()).toMatchObject({ offsetMs: 0 });

    const both = await send("POST", "/v1/e2e/clock", team.cookies.admin, {
      offsetMs: 0,
      advanceMs: DAY_MS,
    });
    expect(both.statusCode).toBe(400);
    const backwards = await send("POST", "/v1/e2e/clock", team.cookies.admin, { offsetMs: -1 });
    expect(backwards.statusCode).toBe(400);

    const manager = await send("POST", "/v1/e2e/clock", team.cookies.manager, { offsetMs: 0 });
    expect(manager.statusCode).toBe(403);
  });
});

describe("the named tick hook", () => {
  it("runs tick.metrics and tick.analyst on the API clock and answers their reports", async () => {
    team = await createTeam();
    for (const name of ["metrics", "analyst"] as const) {
      const response = await send("POST", `/v1/e2e/ticks/${name}`, team.cookies.manager);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ tick: `tick.${name}` });
    }
    const unknown = await send("POST", "/v1/e2e/ticks/sweeper", team.cookies.manager);
    expect(unknown.statusCode).toBe(400);
    const editor = await send("POST", "/v1/e2e/ticks/metrics", team.cookies.editor);
    expect(editor.statusCode).toBe(403);
  });
});

describe("an API on another clock", () => {
  it("refuses to move a clock the hooks can't move", async () => {
    const other = await buildTestApp();
    try {
      team = await createTeam();
      const response = await other.app.inject({
        method: "POST",
        url: "/v1/e2e/clock",
        headers: browserHeaders(team.cookies.admin),
        payload: { offsetMs: DAY_MS },
      });
      expect(response.statusCode, response.body).toBe(409);
    } finally {
      await other.close();
    }
  });
});
