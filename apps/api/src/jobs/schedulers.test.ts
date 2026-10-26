import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ANALYST_CRON } from "../config";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../lib/clock";
import { createLogger } from "../lib/logger";
import type { JobQueues } from "./queues";
import { registerSchedulers, tickSchedules } from "./schedulers";

describe("registerSchedulers", () => {
  it("upserts every tick on the ops queue at its DESIGN §D interval", async () => {
    const upsertJobScheduler = vi.fn(() => Promise.resolve({}));
    const queue = vi.fn(() => ({ upsertJobScheduler }));
    const queues = { queue } as unknown as JobQueues;

    await registerSchedulers(
      queues,
      { ANALYST_CRON: DEFAULT_ANALYST_CRON },
      createLogger({ level: "silent", name: "schedulers-test" }),
    );

    expect(queue.mock.calls.map((call) => call as unknown[])).toEqual(
      Array.from({ length: 7 }, () => ["ops"]),
    );
    const template = (name: string) => ({ name, data: {}, opts: { attempts: 1 } });
    expect(upsertJobScheduler.mock.calls).toEqual([
      ["tick.sweeper", { every: 5 * MINUTE_MS }, template("tick.sweeper")],
      ["tick.prune", { every: DAY_MS }, template("tick.prune")],
      ["tick.publish", { every: MINUTE_MS }, template("tick.publish")],
      ["tick.tokens", { every: HOUR_MS }, template("tick.tokens")],
      ["tick.metrics", { every: HOUR_MS }, template("tick.metrics")],
      ["tick.analyst", { pattern: "0 6 * * 1", tz: "UTC" }, template("tick.analyst")],
      ["tick.reports", { pattern: "0 5 * * *", tz: "UTC" }, template("tick.reports")],
    ]);
  });

  it("runs the weekly Analyst on ANALYST_CRON, read in UTC", () => {
    const analyst = tickSchedules({ ANALYST_CRON: "30 7 * * 2" }).find(
      (schedule) => schedule.name === "tick.analyst",
    );
    expect(analyst?.repeat).toEqual({ pattern: "30 7 * * 2", tz: "UTC" });
  });
});
