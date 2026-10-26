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
