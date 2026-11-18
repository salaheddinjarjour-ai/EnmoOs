import { InvalidAgentInput } from "@enmo/agents";
import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import type { Deps } from "../deps";
import type { Logger } from "../lib/logger";
import { closeRedis, createWorkerConnection } from "./connection";
import { WORKER_SETTINGS, queueConcurrency, type QueueName } from "./queues";
import { activeQueues, processorFor, processors, type ProcessorRegistry } from "./registry";
import { recordSystemEvent } from "../services/health/system-events";
import { registerSchedulers, restoreMissingSchedulers, SCHEDULER_CHECK_MS } from "./schedulers";

/*
 * Starts the queue consumers, either in the worker process or inside the API
 * (EMBEDDED_WORKER=true): one BullMQ Worker per queue that has processors in registry.ts and is
 * named in WORKER_QUEUES (every queue by default; a render worker takes `media` alone), sharing
 * one worker connection (BullMQ duplicates it for each worker's blocking fetch), on the prefix of
 * deps.queues so producers and consumers always agree. Once the workers are up, the tick
 * schedulers are registered (schedulers.ts; skipped when SCHEDULERS_ENABLED=false, as in tests,
 * which run the ticks directly). close() lets active jobs finish, then drops the connection.
 */

export interface WorkerRuntime {
  close(): Promise<void>;
}

export interface StartWorkersOptions {
  /** Defaults to registry.ts; tests pass their own processors. */
  registry?: ProcessorRegistry;
  /** Defaults to SCHEDULERS_ENABLED. */
  schedulers?: boolean;
}

/**
 * The queues this process consumes: those with a processor (registry.ts), narrowed to the ones
 * WORKER_QUEUES names, in queue order. A queue consumed nowhere keeps its jobs waiting.
 */
export function queuesToConsume(
  registry: ProcessorRegistry,
  workerQueues: readonly QueueName[],
): QueueName[] {
  return activeQueues(registry).filter((queue) => workerQueues.includes(queue));
}

export async function startWorkers(
  deps: Deps,
  options: StartWorkersOptions = {},
): Promise<WorkerRuntime> {
  const registry = options.registry ?? processors;
  const queues = queuesToConsume(registry, deps.config.WORKER_QUEUES);
  if (queues.length === 0) return idleRuntime(deps.logger, deps.config.WORKER_QUEUES);

  const connection = createWorkerConnection(deps.config.REDIS_URL, deps.logger);
  const workers = queues.map((queue) => createWorker(deps, registry, queue, connection));
  let keeper: NodeJS.Timeout | undefined;
  const close = () => {
    clearInterval(keeper);
    return closeWorkers(workers, connection, deps.logger);
  };
  try {
    await Promise.all(workers.map((worker) => worker.waitUntilReady()));
    // The ticks run on the ops queue, so only a runtime consuming it schedules them.
    if ((options.schedulers ?? deps.config.SCHEDULERS_ENABLED) && queues.includes("ops")) {
      await registerSchedulers(deps.queues, deps.config, deps.logger);
      // ...and keeps them: a Redis that loses its keys gets them back within minutes.
      keeper = setInterval(() => void keepSchedulers(deps), SCHEDULER_CHECK_MS);
      keeper.unref();
    }
  } catch (error) {
    await close();
    throw error;
  }
  deps.logger.info({ queues, prefix: deps.queues.prefix }, "queue workers started");

  let closing: Promise<void> | undefined;
  return { close: () => (closing ??= close()) };
}

function createWorker(
  deps: Deps,
  registry: ProcessorRegistry,
  queue: QueueName,
  connection: Redis,
): Worker {
  const logger = deps.logger.child({ queue });
  const worker = new Worker(queue, (job: Job) => runJob(deps, registry, queue, job), {
    connection,
    prefix: deps.queues.prefix,
    concurrency: queueConcurrency(deps.config, queue),
    drainDelay: deps.config.BULLMQ_DRAIN_DELAY_SEC,
    ...WORKER_SETTINGS,
  });
  worker.on("error", (error: Error) => logger.warn({ err: error }, "queue worker error"));
  worker.on("failed", (job: Job | undefined, error: Error) => {
    logger.warn(
      { err: error, jobId: job?.id, job: job?.name, attemptsMade: job?.attemptsMade },
      "job failed",
    );
    if (job && failedForGood(job, error)) void recordFailedJob(deps, queue, job, error);
  });
  return worker;
}

async function runJob(
  deps: Deps,
  registry: ProcessorRegistry,
  queue: QueueName,
  job: Job,
): Promise<unknown> {
  const processor = processorFor(registry, queue, job.name);
  if (!processor) {
    // Retrying cannot make a processor appear; fail the job for good.
    throw new UnrecoverableError(
      `No processor is registered for ${job.name} on the ${queue} queue`,
    );
  }
  try {
    return await processor(job, deps);
  } catch (error) {
    throw asUnrecoverable(error);
  }
}

/** Whether this failure was the job's last: out of attempts, or one no retry can help. */
export function failedForGood(job: Pick<Job, "attemptsMade" | "opts">, error: Error): boolean {
  return error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1);
}

/**
 * A job that failed for good, kept where an Admin can read it (it was a log line only). The row
 * names the job and the error's class, never the job's data or the error's words: a provider's
 * error can quote what it was sent. The words are in the log and, for agent and media jobs, in
 * the queue report for as long as BullMQ keeps the job.
 */
async function recordFailedJob(
  deps: Deps,
  queue: QueueName,
  job: Job,
  error: Error,
): Promise<void> {
  const attempts = `${job.attemptsMade} attempt${job.attemptsMade === 1 ? "" : "s"}`;
  await recordSystemEvent(deps, {
    kind: "job.failed",
    level: "error",
    source: job.name,
    message: `${job.name} failed for good after ${attempts} (${error.name}).`,
    data: {
      queue,
      job: job.name,
      jobId: String(job.id ?? ""),
      attempts: job.attemptsMade,
      error: error.name,
    },
  });
}

/** One check that Redis still holds every scheduler; never throws (it runs on a timer). */
export async function keepSchedulers(deps: Deps): Promise<void> {
  try {
    const restored = await restoreMissingSchedulers(deps.queues, deps.config);
    if (restored.length === 0) return;
    deps.logger.warn(
      { schedulers: restored },
      "job schedulers were missing and were registered again",
    );
    const one = restored.length === 1;
    await recordSystemEvent(deps, {
      kind: "schedulers.restored",
      level: "warn",
      message: `Redis no longer held ${restored.length} timed job${one ? "" : "s"} (${restored.join(", ")}); ${one ? "it was" : "they were"} registered again.`,
      data: { schedulers: restored.join(",") },
    });
  } catch (error) {
    deps.logger.warn({ err: error }, "could not check the job schedulers");
  }
}

/**
 * An agent input its contract rejects is an orchestrator bug: the processor has already told
 * people, and rebuilding the input from the same rows on a retry would fail the same way.
 */
export function asUnrecoverable(error: unknown): unknown {
  return error instanceof InvalidAgentInput ? new UnrecoverableError(error.message) : error;
}

async function closeWorkers(workers: Worker[], connection: Redis, logger: Logger): Promise<void> {
  // Worker.close() lets active jobs finish; shutdown.ts bounds how long that may take.
  const results = await Promise.allSettled(workers.map((worker) => worker.close()));
  for (const result of results) {
    if (result.status === "rejected")
      logger.warn({ err: result.reason }, "error while closing a queue worker");
  }
  await closeRedis(connection);
}

function idleRuntime(logger: Logger, workerQueues: readonly QueueName[]): Promise<WorkerRuntime> {
  logger.info(
    { workerQueues },
    "worker idle: no queue to consume (WORKER_QUEUES names none with processors)",
  );
  // Nothing else holds the event loop open; a standalone worker process must not exit.
  const keepAlive = setInterval(() => undefined, 2 ** 30);
  return Promise.resolve({
    close: () => {
      clearInterval(keepAlive);
      return Promise.resolve();
    },
  });
}
