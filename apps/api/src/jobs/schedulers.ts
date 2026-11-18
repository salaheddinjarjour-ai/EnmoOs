import type { RepeatOptions } from "bullmq";
import type { Config } from "../config";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../lib/clock";
import type { Logger } from "../lib/logger";
import { JOB, JOB_OPTIONS, JOB_QUEUE, type JobQueues, type TickJobName } from "./queues";

/*
 * The scheduler ticks (DESIGN §D "Queues and schedulers"), registered with upsertJobScheduler on
 * worker boot unless SCHEDULERS_ENABLED=false (tests call the tick processors directly). Upserting
 * is idempotent, so every worker process may register them; the scheduler id is the job name, so
 * a changed interval (or ANALYST_CRON) replaces the old schedule instead of adding a second one.
 */

export interface TickSchedule {
  name: TickJobName;
  repeat: Omit<RepeatOptions, "key">;
}

/** Every tick and when it runs; tick.analyst follows ANALYST_CRON, read in UTC. */
export function tickSchedules(config: Pick<Config, "ANALYST_CRON">): TickSchedule[] {
  return [
    { name: JOB.tickSweeper, repeat: { every: 5 * MINUTE_MS } },
    { name: JOB.tickPrune, repeat: { every: DAY_MS } },
    { name: JOB.tickPublish, repeat: { every: MINUTE_MS } },
    { name: JOB.tickTokens, repeat: { every: HOUR_MS } },
    { name: JOB.tickMetrics, repeat: { every: HOUR_MS } },
    { name: JOB.tickAnalyst, repeat: { pattern: config.ANALYST_CRON, tz: "UTC" } },
    // Phase 2: daily at 05:00 UTC; the processor decides whether a month just ended.
    { name: JOB.tickReports, repeat: { pattern: "0 5 * * *", tz: "UTC" } },
  ];
}

export async function registerSchedulers(
  queues: JobQueues,
  config: Pick<Config, "ANALYST_CRON">,
  logger: Logger,
): Promise<void> {
  const schedules = tickSchedules(config);
  for (const { name, repeat } of schedules) {
    await queues.queue(JOB_QUEUE[name]).upsertJobScheduler(name, repeat, {
      name,
      data: {},
      opts: { ...JOB_OPTIONS[name] },
    });
  }
  logger.info({ schedulers: schedules.map(({ name }) => name) }, "job schedulers registered");
}

/** How often a running worker checks that Redis still holds every scheduler. */
export const SCHEDULER_CHECK_MS = 5 * MINUTE_MS;

/**
 * Registers the schedulers Redis no longer holds, and only those (audit C9). Registration used to
 * happen at boot alone, so a Redis that lost its keys (a flush, an eviction, a restore) left
 * publishing and every watchdog stopped until the next restart. The ones still there are not
 * upserted again: that would restart their interval each time, and a daily tick would never come
 * due. Returns the names it put back.
 */
export async function restoreMissingSchedulers(
  queues: JobQueues,
  config: Pick<Config, "ANALYST_CRON">,
): Promise<TickJobName[]> {
  const held = new Map<string, Set<string>>();
  const restored: TickJobName[] = [];
  for (const { name, repeat } of tickSchedules(config)) {
    const queueName = JOB_QUEUE[name];
    let keys = held.get(queueName);
    if (!keys) {
      const schedulers = await queues.queue(queueName).getJobSchedulers();
      keys = new Set(schedulers.map((scheduler) => scheduler.key));
      held.set(queueName, keys);
    }
    if (keys.has(name)) continue;
    await queues.queue(queueName).upsertJobScheduler(name, repeat, {
      name,
      data: {},
      opts: { ...JOB_OPTIONS[name] },
    });
    restored.push(name);
  }
  return restored;
}
