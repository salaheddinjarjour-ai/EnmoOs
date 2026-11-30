import type { TeamTaskCardDto, TeamTaskPriority, TeamTaskStatus } from "@enmo/shared";
import { isAssignedTo, localDay } from "./tasks-model";

/*
 * Short lists of the board's tasks for other screens (Home's "Your tasks", a client's page): the
 * open ones, the most pressing first. Pure, so it is unit-tested.
 */

/** Urgent first; a task nobody gave a priority comes after the low ones. */
const PRIORITY_ORDER: Readonly<Record<TeamTaskPriority, number>> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};
const NO_PRIORITY = 4;

/** In progress before waiting before not started, when nothing else decides. */
const STATUS_ORDER: Readonly<Record<TeamTaskStatus, number>> = {
  IN_PROGRESS: 0,
  WAITING: 1,
  TODO: 2,
  DONE: 3,
};

/** A date no due date comes after, so undated tasks sort last among equals. */
const NO_DUE = "9999-12-31";

export interface TaskShortlist {
  items: TeamTaskCardDto[];
  /** Every open task that matched, of which `items` are the first. */
  total: number;
}

/**
 * The open tasks given to `assigneeId` and/or about `clientId` (each only when set), the most
 * pressing first: what is due today or overdue (earliest first), then by priority (urgent first),
 * then by due date (undated last), then in progress, waiting, not started, then the oldest number.
 */
export function openTasks(
  tasks: readonly TeamTaskCardDto[],
  { assigneeId, clientId }: { assigneeId?: string; clientId?: string },
  limit: number,
  today: string = localDay(),
): TaskShortlist {
  const open = tasks.filter(
    (task) =>
      task.status !== "DONE" &&
      task.archivedAt === null &&
      (assigneeId === undefined || isAssignedTo(task, assigneeId)) &&
      (clientId === undefined || task.client?.id === clientId),
  );
  const pressing = (task: TeamTaskCardDto) => task.dueDate !== null && task.dueDate <= today;
  open.sort(
    (a, b) =>
      Number(pressing(b)) - Number(pressing(a)) ||
      (pressing(a) && pressing(b) ? a.dueDate!.localeCompare(b.dueDate!) : 0) ||
      (a.priority ? PRIORITY_ORDER[a.priority] : NO_PRIORITY) -
        (b.priority ? PRIORITY_ORDER[b.priority] : NO_PRIORITY) ||
      (a.dueDate ?? NO_DUE).localeCompare(b.dueDate ?? NO_DUE) ||
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      a.number - b.number,
  );
  return { items: open.slice(0, limit), total: open.length };
}

/** The board showing just this task: its search takes "#12" as task 12 only. */
export function taskHref(task: Pick<TeamTaskCardDto, "id" | "number">): string {
  return `/tasks?q=${encodeURIComponent(`#${task.number}`)}&task=${encodeURIComponent(task.id)}`;
}
