import { readFileSync } from "node:fs";
import { IsoDateTime } from "@enmo/shared";
import { z } from "zod";
import type { Config } from "../config";
import { JOB, JOB_QUEUE } from "../jobs/queues";
import { processorFor, processors } from "../jobs/registry";
import { DAY_MS, OffsetClock, type Clock } from "../lib/clock";
import { conflict } from "../lib/errors";
import { requireCap } from "../plugins/rbac";
import type { SiteFetcher, SiteFetchResult } from "../lib/safe-fetch";
import { publishTick } from "../publishing/publish-service";
import type { RouteModule } from "../types";

/*
 * Browser-test hooks for apps/web/e2e, and nothing else. They exist only in a server started with
 * ENMO_E2E=1 (the Playwright API, see apps/web/playwright.config.ts) and never in production; in
 * any other process this module registers no route at all, so the RBAC matrix never sees one, and
 * the API keeps the system clock.
 *
 *   POST /e2e/ticks/publish {at?}      publish.retry  runs tick.publish as if the clock read `at`
 *                                                     (default: now) and answers its report
 *   GET  /e2e/clock                    users.manage   the API clock: {now, offsetMs}
 *   POST /e2e/clock {offsetMs|advanceMs}
 *                                      users.manage   moves the API clock (routes, the embedded
 *                                                     worker, every tick) to run offsetMs ahead of
 *                                                     the real one, or advanceMs further ahead
 *   POST /e2e/ticks/:name              analyst.run    runs tick.metrics or tick.analyst now, on the
 *                                                     API clock, and answers its report
 *
 * The Playwright API runs on the real clock and a slot is at least half an hour out, so without
 * these a browser test could never watch a post go live, its metrics come in a day and a week
 * later, or the Monday Analyst learn from it. The API's own e2e suites move a FakeClock instead.
 */

export function e2eHooksEnabled(
  env: Readonly<Record<string, string | undefined>>,
  config: Pick<Config, "NODE_ENV">,
): boolean {
  return env.ENMO_E2E === "1" && config.NODE_ENV !== "production";
}

/**
 * The clock server.ts gives a browser-test API: one POST /e2e/clock can move. Undefined wherever
 * the hooks are off (production above all), which keeps the system clock.
 */
export function e2eClock(
  env: Readonly<Record<string, string | undefined>>,
  config: Pick<Config, "NODE_ENV">,
): OffsetClock | undefined {
  return e2eHooksEnabled(env, config) ? new OffsetClock() : undefined;
}

/** The website a browser test gives a client: answered from the API's own fixture, no network. */
export const E2E_SITE_URL = "https://qahwa.example/";

/**
 * The site fetcher of a browser-test API: E2E_SITE_URL (and its style sheet) come from
 * test/fixtures/site, every other address goes through `real`, the guarded fetcher. Undefined
 * wherever the hooks are off (production above all), which keeps the real fetcher alone.
 */
export function e2eSiteFetcher(
  env: Readonly<Record<string, string | undefined>>,
  config: Pick<Config, "NODE_ENV">,
  real: SiteFetcher,
): SiteFetcher | undefined {
  if (!e2eHooksEnabled(env, config)) return undefined;
  const fixture = (name: string) =>
    readFileSync(new URL(`../../test/fixtures/site/${name}`, import.meta.url));
  const answer = (url: string, name: string, contentType: string): SiteFetchResult => ({
    url,
    contentType,
    charset: "utf-8",
    kind: contentType === "text/css" ? "css" : "html",
    body: fixture(name),
    redirects: 0,
  });
  return {
    fetch: (url, options) => {
      if (url === E2E_SITE_URL) return Promise.resolve(answer(url, "qahwa.html", "text/html"));
      if (url.startsWith(E2E_SITE_URL) && url.endsWith(".css")) {
        return Promise.resolve(answer(url, "qahwa.css", "text/css"));
      }
      return real.fetch(url, options);
    },
  };
}

const TickPublishBody = z.object({ at: IsoDateTime.optional() });

const TickPublishResponse = z.object({
  queued: z.int().nonnegative(),
  redriven: z.int().nonnegative(),
  stalled: z.int().nonnegative(),
  rescheduled: z.int().nonnegative(),
});

/** A browser test moves through weeks, never years; the clock never runs behind the real one. */
const MAX_OFFSET_MS = 366 * DAY_MS;
const OffsetMs = z.int().min(0).max(MAX_OFFSET_MS);

const ClockBody = z
  .object({ offsetMs: OffsetMs.optional(), advanceMs: OffsetMs.optional() })
  .refine(
    (body) => (body.offsetMs === undefined) !== (body.advanceMs === undefined),
    "Send exactly one of offsetMs and advanceMs",
  );

const ClockResponse = z.object({ now: IsoDateTime, offsetMs: z.int() });

/** The ticks a browser test runs by name, beside tick.publish's own hook above. */
const NAMED_TICKS = { metrics: JOB.tickMetrics, analyst: JOB.tickAnalyst } as const;
const TickParams = z.object({ name: z.enum(["metrics", "analyst"]) });
const TickResponse = z.object({ tick: z.string(), result: z.unknown() });

export const e2eHooksRoutes: RouteModule = (app) => {
  const { deps } = app;
  if (!e2eHooksEnabled(process.env, deps.config)) return;

  const offsetClock = (): OffsetClock => {
    if (deps.clock instanceof OffsetClock) return deps.clock;
    throw conflict("This API runs on a clock the hooks can't move (start it with ENMO_E2E=1)");
  };
  const clockState = (clock: OffsetClock) => ({
    now: clock.now().toISOString(),
    offsetMs: clock.offsetMs,
  });

  app.post(
    "/e2e/ticks/publish",
    {
      onRequest: requireCap("publish.retry"),
      schema: { body: TickPublishBody, response: { 200: TickPublishResponse } },
    },
    (request) => {
      const at = request.body.at ? new Date(request.body.at) : deps.clock.now();
      const clock: Clock = { now: () => at };
      return publishTick({ ...deps, clock });
    },
  );

  app.get(
    "/e2e/clock",
    { onRequest: requireCap("users.manage"), schema: { response: { 200: ClockResponse } } },
    () => clockState(offsetClock()),
  );

  app.post(
    "/e2e/clock",
    {
      onRequest: requireCap("users.manage"),
      schema: { body: ClockBody, response: { 200: ClockResponse } },
    },
    (request) => {
      const clock = offsetClock();
      const offset = request.body.offsetMs ?? clock.offsetMs + (request.body.advanceMs ?? 0);
      clock.setOffset(Math.min(offset, MAX_OFFSET_MS));
      deps.logger.warn({ offsetMs: clock.offsetMs }, "e2e hook moved the API clock");
      return clockState(clock);
    },
  );

  app.post(
    "/e2e/ticks/:name",
    {
      onRequest: requireCap("analyst.run"),
      schema: { params: TickParams, response: { 200: TickResponse } },
    },
    async (request) => {
      const tick = NAMED_TICKS[request.params.name];
      const processor = processorFor(processors, JOB_QUEUE[tick], tick);
      if (!processor) throw new Error(`No processor is registered for ${tick}`);
      const result = await processor(
        {
          id: `${tick}-e2e-${Date.now()}`,
          name: tick,
          data: {},
          attemptsMade: 0,
          opts: { attempts: 1 },
        },
        deps,
      );
      return { tick, result: result ?? null };
    },
  );
};
