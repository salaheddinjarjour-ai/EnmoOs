import { t, tPlural, apart } from "@/i18n";
import type {
  AgentName,
  AgentRunSummaryDto,
  AgentTaskDto,
  PipelineAction,
  RunOutcome,
  TaskStatus,
} from "@enmo/shared";
import { attemptKey, type LiveAttempt } from "@/lib/agent-stream";

/*
 * What the activity drawer lists for one agent, as plain data (tested without a browser). A piece
 * of work is one runAgent call (a stream): its attempts are the stored AgentRun rows and the ones
 * still being written. Tasks of the agent that haven't produced a call yet are listed as queued
 * or waiting work, so an agent at 0/8 still shows what it is about to do.
 */

export type WorkState = "live" | "waiting" | "queued" | "done" | "retrying" | "stopped" | "failed";

export type AttemptView =
  | {
      kind: "stored";
      key: string;
      attempt: number;
      run: AgentRunSummaryDto;
      live: LiveAttempt | null;
    }
  | { kind: "live"; key: string; attempt: number; live: LiveAttempt };

export interface WorkItem {
  id: string;
  agent: AgentName;
  /** The agent action (write, direct, review, intake, …). */
  action: string;
  postRef: string | null;
  taskId: string | null;
  state: WorkState;
  attempts: AttemptView[];
  /** When it started (its first attempt), or null for queued work. */
  startedAt: string | null;
}

/** The runner action an orchestration step runs (AgentTask.action is the plan's step name). */
const RUN_ACTION: Readonly<Record<PipelineAction, string>> = {
  strategy: "plan",
  write: "write",
  direct: "direct",
  adapt: "adapt",
  qa: "qa",
};

export const ACTION_LABEL: Readonly<Record<string, string>> = {
  "MANAGER.intake": t("Reading the brief"),
  "MANAGER.plan": t("Planning the campaign"),
  "MANAGER.qa": t("Checking the post"),
  "STRATEGIST.plan": t("Setting the strategy"),
  "COPYWRITER.write": t("Writing the copy"),
  "VISUAL_DIRECTOR.direct": t("Directing the shots"),
  "VISUAL_DIRECTOR.review": t("Reviewing a take"),
  "ADAPTER.adapt": t("Cutting for each platform"),
  "PUBLISHER.schedule": t("Picking publish times"),
  "ANALYST.weekly": t("Reading the week's results"),
  "ANALYST.report": t("Writing the report summary"),
  "MANAGER.onboard": t("Reading the client's material"),
};

export function actionLabel(agent: AgentName, action: string): string {
  return ACTION_LABEL[`${agent}.${action}`] ?? action;
}

export const OUTCOME_LABEL: Readonly<Record<RunOutcome, string>> = {
  OK: t("Accepted##attempt"),
  INVALID_OUTPUT: t("Sent back"),
  REFUSED: t("Refused"),
  TRUNCATED: t("Cut off"),
  API_ERROR: t("Call failed"),
};

const STOPPED: ReadonlySet<TaskStatus> = new Set(["ESCALATED", "FAILED", "BLOCKED_BUDGET"]);

function stateOf(item: Omit<WorkItem, "state">, task: AgentTaskDto | undefined): WorkState {
  const last = item.attempts.at(-1);
  if (last?.kind === "live" && !last.live.ended) return "live";
  // The task's status speaks for its own call only (a take review rides on the direct task).
  if (task && RUN_ACTION[task.action] === item.action) {
    if (STOPPED.has(task.status)) return "stopped";
    if (task.status === "SUCCEEDED" || task.status === "CANCELLED") {
      // A task stays SUCCEEDED while its visuals are reviewed: judge this call by its attempts.
      if (!last || outcomeOf(last) === "OK") return "done";
    }
    if (task.status === "WAITING" && (!last || outcomeOf(last) === "OK")) return "waiting";
    if ((task.status === "PENDING" || task.status === "QUEUED") && !last) return "queued";
  }
  if (!last) return "queued";
  const outcome = outcomeOf(last);
  if (outcome === "OK") return "done";
  // A failed call ends its run: a rejected request escalates, and a job retry is a new call.
  if (outcome === "API_ERROR") return "failed";
  // A contract retry comes right after a failed attempt; the last of three stops.
  return last.attempt >= 3 || outcome === "REFUSED" ? "stopped" : "retrying";
}

/** What an attempt's issues are headed with: why it was sent back, or why its call failed. */
export function issuesLabel(outcome: RunOutcome | null): string {
  return outcome === "API_ERROR" ? t("Why the call failed") : t("Sent back because");
}

export function outcomeOf(view: AttemptView): RunOutcome | null {
  return view.kind === "stored" ? view.run.outcome : view.live.outcome;
}

/** Which WorkItem each stored run belongs to; rows from before streams group by task and attempt. */
function groupKeyOf(run: AgentRunSummaryDto, previous: Map<string, string>): string {
  if (run.streamId) return run.streamId;
  const lane = `${run.taskId ?? "none"}:${run.agent}.${run.action}`;
  const open = previous.get(lane);
  if (run.attempt > 1 && open) return open;
  const key = `run:${run.id}`;
  previous.set(lane, key);
  return key;
}

export function workItems(
  agent: AgentName,
  input: {
    tasks: readonly AgentTaskDto[];
    runs: readonly AgentRunSummaryDto[];
    live: readonly LiveAttempt[];
  },
): WorkItem[] {
  const tasksById = new Map(input.tasks.map((task) => [task.id, task]));
  const items = new Map<string, Omit<WorkItem, "state">>();
  const liveByKey = new Map(
    input.live.filter((live) => live.agent === agent).map((live) => [attemptKey(live), live]),
  );

  const itemFor = (
    id: string,
    seed: { action: string; postRef: string | null; taskId: string | null },
  ) => {
    let item = items.get(id);
    if (!item) {
      const task = seed.taskId ? tasksById.get(seed.taskId) : undefined;
      item = {
        id,
        agent,
        action: seed.action,
        postRef: seed.postRef ?? task?.postRef ?? null,
        taskId: seed.taskId,
        attempts: [],
        startedAt: null,
      };
      items.set(id, item);
    }
    return item;
  };

  const lanes = new Map<string, string>();
  for (const run of input.runs) {
    if (run.agent !== agent) continue;
    const item = itemFor(groupKeyOf(run, lanes), run);
    const key = run.streamId
      ? attemptKey({ streamId: run.streamId, attempt: run.attempt })
      : run.id;
    const live = liveByKey.get(key) ?? null;
    liveByKey.delete(key);
    item.attempts.push({ kind: "stored", key, attempt: run.attempt, run, live });
    item.startedAt ??= run.createdAt;
  }
  for (const [key, live] of liveByKey) {
    const item = itemFor(live.streamId, live);
    item.attempts.push({ kind: "live", key, attempt: live.attempt, live });
    if (!item.startedAt || live.startedAt < item.startedAt) item.startedAt = live.startedAt;
  }
  for (const item of items.values()) item.attempts.sort((a, b) => a.attempt - b.attempt);

  // The agent's tasks without a call yet: what it is about to do.
  const started = new Set([...items.values()].map((item) => item.taskId).filter(Boolean));
  for (const task of input.tasks) {
    if (task.agent !== agent || started.has(task.id) || task.status === "CANCELLED") continue;
    itemFor(`task:${task.id}`, {
      action: RUN_ACTION[task.action],
      postRef: task.postRef,
      taskId: task.id,
    });
  }

  const withState = [...items.values()].map((item): WorkItem => ({
    ...item,
    state: stateOf(item, item.taskId ? tasksById.get(item.taskId) : undefined),
  }));
  // Campaign-wide work first (the brief, the plan, the strategy), then post by post (p1, p2, …),
  // each in the order it started, queued work last.
  return withState.sort(
    (a, b) => postOrder(a.postRef) - postOrder(b.postRef) || compareStart(a.startedAt, b.startedAt),
  );
}

function postOrder(ref: string | null): number {
  if (ref === null) return -1;
  const number = /^p(\d+)$/.exec(ref)?.[1];
  return number === undefined ? Number.MAX_SAFE_INTEGER : Number(number);
}

function compareStart(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/**
 * The work to open on when the drawer is asked for one task (a recorded event's "Open the full
 * record"): the task's own call first, since a take review rides on the direct task it belongs
 * to. Null when the agent has no work for that task.
 */
export function selectionForTask(items: readonly WorkItem[], taskId: string): string | null {
  const mine = items.filter((item) => item.taskId === taskId);
  return (mine.find((item) => item.action !== "review") ?? mine[0])?.id ?? null;
}

/** What to open on: work being written now, else the latest that ran, else the first queued. */
export function defaultSelection(items: readonly WorkItem[]): string | null {
  const live = items.find((item) => item.state === "live");
  if (live) return live.id;
  const ran = items.findLast((item) => item.attempts.length > 0);
  return ran?.id ?? items[0]?.id ?? null;
}

/** "3 live · 5 done · 4 queued" */
export function summaryLine(items: readonly WorkItem[]): string {
  const count = (state: WorkState) => items.filter((item) => item.state === state).length;
  const parts: string[] = [];
  const live = count("live");
  if (live > 0) parts.push(t("{count} live", { count: live }));
  const retrying = count("retrying");
  if (retrying > 0) parts.push(t("{count} retrying", { count: retrying }));
  const waiting = count("waiting");
  if (waiting > 0) parts.push(t("{count} rendering", { count: waiting }));
  const done = count("done");
  if (done > 0) parts.push(t("{count} done", { count: done }));
  const stopped = count("stopped");
  if (stopped > 0)
    parts.push(tPlural(stopped, { one: "{count} needs a human", other: "{count} need a human" }));
  const failed = count("failed");
  if (failed > 0)
    parts.push(tPlural(failed, { one: "{count} call failed", other: "{count} calls failed" }));
  const queued = count("queued");
  if (queued > 0) parts.push(t("{count} queued", { count: queued }));
  return parts.map(apart).join(" · ") || t("Nothing yet");
}

/** The reply as data when it parses (a finished attempt), else null. */
export function parsedReply(text: string | null): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
