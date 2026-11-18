import type { QueueDto, QueueFailedJobDto, QueueReportDto, SchedulerDto } from "@enmo/shared";
import type { Deps } from "../../deps";
import { QUEUE_NAMES, TICK_JOB_NAMES, type QueueName } from "../../jobs/queues";
import { scrub } from "./scrub";

/*
 * The work queues as BullMQ itself records them (audit D3): how much waits, runs and has failed
 * per queue, the newest jobs that failed for good on the agents and media queues, and whether each
 * timed job is still registered. Queue state lives only in Redis and nothing showed it before.
 *
 * A job is shown by its name, id, attempts and scrubbed failure reason: never its data, which can
 * hold what a person typed. The ops queue (publishing and the timed jobs) is counted only.
 */

/** The queues whose failed jobs are listed. */
const READABLE: ReadonlySet<QueueName> = new Set(["agents", "media"]);
const FAILED_JOBS_SHOWN = 20;

async function describeQueue(deps: Pick<Deps, "queues">, name: QueueName): Promise<QueueDto> {
  const queue = deps.queues.queue(name);
  const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed");
  let failed: QueueFailedJobDto[] = [];
  if (READABLE.has(name)) {
    const jobs = await queue.getJobs(["failed"], 0, FAILED_JOBS_SHOWN - 1);
    failed = jobs.flatMap((job): QueueFailedJobDto[] =>
      job
        ? [
            {
              id: String(job.id ?? ""),
              name: job.name,
              reason: scrub(job.failedReason ?? "no reason was recorded"),
              attempts: job.attemptsMade,
              failedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
            },
          ]
        : [],
    );
  }
  return {
    name,
    counts: {
      waiting: counts.waiting ?? 0,
      active: counts.active ?? 0,
      delayed: counts.delayed ?? 0,
      failed: counts.failed ?? 0,
    },
    failed,
  };
}

/** The timed jobs Redis still holds, by scheduler id (which is the job's name). */
export async function registeredSchedulers(
  deps: Pick<Deps, "queues">,
): Promise<Map<string, number | null>> {
  const schedulers = await deps.queues.queue("ops").getJobSchedulers();
  return new Map(
    schedulers.map((scheduler) => [
      scheduler.key,
      typeof scheduler.next === "number" ? scheduler.next : null,
    ]),
  );
}

export async function describeQueues(deps: Pick<Deps, "queues">): Promise<QueueReportDto> {
  const [queues, registered] = await Promise.all([
    Promise.all(QUEUE_NAMES.map((name) => describeQueue(deps, name))),
    registeredSchedulers(deps),
  ]);
  const schedulers = TICK_JOB_NAMES.map((name): SchedulerDto => {
    const next = registered.get(name);
    return {
      name,
      registered: registered.has(name),
      next: typeof next === "number" ? new Date(next).toISOString() : null,
    };
  });
  return { queues, schedulers };
}
