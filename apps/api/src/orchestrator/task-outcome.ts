import type { DbTransaction } from "@enmo/db";
import type { Deps } from "../deps";
import type { EventBatch } from "./events";
import { advance } from "./graph";
import { jsonOrDbNull } from "./messages";
import { reportProgress } from "./progress";
import type { TaskWithContext } from "./tasks";

/*
 * How a task.run runner ends a task that finished in one go (DESIGN §D "task.run"): its output is
 * stored as it becomes SUCCEEDED, inside the transaction that stores what the agent made, and once
 * that committed the thread hears about it and the graph moves on.
 */

/** Marks the task SUCCEEDED unless it left RUNNING meanwhile (e.g. its campaign was archived). */
export async function succeed(
  deps: Deps,
  tx: DbTransaction,
  taskId: string,
  output: unknown,
): Promise<boolean> {
  const { count } = await tx.agentTask.updateMany({
    where: { id: taskId, status: "RUNNING" },
    data: {
      status: "SUCCEEDED",
      output: jsonOrDbNull(output),
      error: null,
      finishedAt: deps.clock.now(),
    },
  });
  return count === 1;
}

/**
 * After the task's result committed: tell the thread, then queue what became ready. The graph
 * moves on whatever happens to the events; a failed recount still fails the job, so BullMQ's retry
 * recounts (it finds the task SUCCEEDED) and a settled batch is still announced.
 */
export async function finish(deps: Deps, task: TaskWithContext, events: EventBatch): Promise<void> {
  try {
    await events.publish(deps);
    await reportProgress(deps, task.graphId, [
      { taskId: task.id, agent: task.agent, postRef: task.post?.ref ?? null, state: "done" },
    ]);
  } finally {
    await advance(deps, task.graphId);
  }
}
