import { AGENT_LABEL, type AgentName, type TaskStatus, type TeamTaskDto } from "@enmo/shared";
import { campaignViewHref } from "@/components/campaign/campaign-view-model";

/*
 * The Team's "Current work" (full experience plan, milestone 8), from recorded state only: the
 * campaigns whose agents have tasks in hand, read from the live task list (GET /team/activity).
 * A campaign's own status can't say it: nothing moves a campaign out of PRODUCING once its plan is
 * approved. Each task is said for what it is: running (an agent at work), queued (waiting its
 * turn), waiting (on a render), escalated or stopped by its budget (both need a person). A row
 * that needs a person comes first. A client archived since is left out. Pure, so it is
 * unit-tested.
 */

/** The anchor of the section, for "View current work". */
export const CURRENT_WORK_ID = "current-work";

export const CURRENT_WORK_EMPTY =
  "No agent is working on a campaign right now. A campaign shows here while its agents have tasks in hand, from the moment its plan is approved.";

/** How often Current work reads the task list again (the Map, when open, reads it every 1.5 s). */
export const CURRENT_WORK_POLL_MS = 15_000;

/** A task in hand: anything not yet finished, including what stopped for a person. */
const IN_HAND: ReadonlySet<TaskStatus> = new Set([
  "QUEUED",
  "RUNNING",
  "WAITING",
  "ESCALATED",
  "BLOCKED_BUDGET",
]);

export interface CurrentWorkRow {
  id: string;
  name: string;
  clientName: string | null;
  /** The agents running a task on it now, in the order they started. */
  working: AgentName[];
  /** Tasks queued, waiting their turn. */
  queued: number;
  /** Tasks waiting on a render. */
  rendering: number;
  /** Tasks escalated to a person. */
  escalated: number;
  /** Tasks stopped by the campaign's budget. */
  blocked: number;
  /** When an agent last moved on it (the newest change among its tasks in hand). */
  lastActivity: string;
  agentsHref: string;
  activityHref: string;
}

/** Whether a row has a task only a person can move on. */
export function needsSomeone(row: Pick<CurrentWorkRow, "escalated" | "blocked">): boolean {
  return row.escalated > 0 || row.blocked > 0;
}

export function currentWork(
  tasks: readonly TeamTaskDto[],
  /** The clients that are not archived. */
  activeClients: ReadonlySet<string>,
): CurrentWorkRow[] {
  const rows = new Map<string, CurrentWorkRow>();
  const order = [...tasks].sort(
    (a, b) => Date.parse(a.startedAt ?? a.updatedAt) - Date.parse(b.startedAt ?? b.updatedAt),
  );
  for (const task of order) {
    if (!IN_HAND.has(task.status)) continue;
    if (task.clientId !== null && !activeClients.has(task.clientId)) continue;
    const row = rows.get(task.campaignId) ?? {
      id: task.campaignId,
      name: task.campaignName,
      clientName: task.clientName,
      working: [],
      queued: 0,
      rendering: 0,
      escalated: 0,
      blocked: 0,
      lastActivity: task.updatedAt,
      agentsHref: campaignViewHref(task.campaignId, "agents"),
      activityHref: campaignViewHref(task.campaignId, "activity"),
    };
    switch (task.status) {
      case "RUNNING":
        if (!row.working.includes(task.agent)) row.working.push(task.agent);
        break;
      case "QUEUED":
        row.queued += 1;
        break;
      case "WAITING":
        row.rendering += 1;
        break;
      case "ESCALATED":
        row.escalated += 1;
        break;
      case "BLOCKED_BUDGET":
        row.blocked += 1;
        break;
      // Not in hand (filtered out above): finished, failed, called off, or not yet ready.
      case "PENDING":
      case "SUCCEEDED":
      case "FAILED":
      case "CANCELLED":
        break;
    }
    if (Date.parse(task.updatedAt) > Date.parse(row.lastActivity))
      row.lastActivity = task.updatedAt;
    rows.set(task.campaignId, row);
  }
  return [...rows.values()].sort(
    (a, b) =>
      Number(needsSomeone(b)) - Number(needsSomeone(a)) ||
      Date.parse(b.lastActivity) - Date.parse(a.lastActivity),
  );
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * "Copywriter and Visual Director at work · 2 tasks waiting their turn · 1 waiting on a render",
 * and what needs a person: "1 task escalated, needs someone", "1 task stopped by its budget, needs
 * someone".
 */
export function workLine(
  row: Pick<CurrentWorkRow, "working" | "queued" | "rendering" | "escalated" | "blocked">,
): string {
  const names = row.working.map((agent) => AGENT_LABEL[agent]);
  return [
    names.length === 0
      ? null
      : names.length === 1
        ? `${names[0]} at work`
        : `${names.slice(0, -1).join(", ")} and ${names.at(-1)} at work`,
    row.queued > 0
      ? `${count(row.queued, "task", "tasks")} waiting ${row.queued === 1 ? "its" : "their"} turn`
      : null,
    row.rendering > 0 ? `${count(row.rendering, "task", "tasks")} waiting on a render` : null,
    row.escalated > 0 ? `${count(row.escalated, "task", "tasks")} escalated, needs someone` : null,
    row.blocked > 0
      ? `${count(row.blocked, "task", "tasks")} stopped by its budget, needs someone`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
