import { intlLocale, t, tList } from "@/i18n";
import {
  TEAM_TASK_STATUSES,
  TeamTaskPriority,
  TeamTaskStatus,
  type TeamTaskActivityDto,
  type TeamTaskCardDto,
} from "@enmo/shared";
import { TEAM_TASK_PRIORITY_LABEL, TEAM_TASK_STATUS_LABEL } from "@/i18n/shared";

/*
 * The Tasks board's logic, kept apart from React: which cards a filter shows, the columns in
 * order, how a due date reads, where a dragged card lands before the server answers, and the
 * sentence each line of a task's history says.
 */

/**
 * Everyone a task is given to, in order. A task from an API before several assignees has only
 * `assignee`.
 */
export function assigneesOf(
  task: Pick<TeamTaskCardDto, "assignee" | "assignees">,
): { id: string; name: string }[] {
  if (task.assignees.length > 0) return task.assignees;
  return task.assignee ? [task.assignee] : [];
}

/** Whether the task is (also) given to this person. */
export function isAssignedTo(
  task: Pick<TeamTaskCardDto, "assignee" | "assignees">,
  userId: string,
): boolean {
  return assigneesOf(task).some((person) => person.id === userId);
}

/** "Sara", "Sara and Omar", "Sara, Omar and Lina". */
export function namesOf(people: readonly { name: string }[]): string {
  return tList(people.map((person) => person.name));
}

/** Whose tasks the board shows. */
export type TaskView = "everyone" | "mine" | "created";

export const TASK_VIEWS: readonly { id: TaskView; label: string }[] = [
  { id: "everyone", label: t("Everyone") },
  { id: "mine", label: t("My tasks") },
  { id: "created", label: t("Assigned by me") },
];

export interface TaskFilters {
  view: TaskView;
  /** A teammate's id, "none" for unassigned tasks, or null for anyone. */
  assigneeId: string | null;
  clientId: string | null;
  search: string;
}

export const NO_FILTERS: TaskFilters = {
  view: "everyone",
  assigneeId: null,
  clientId: null,
  search: "",
};

export function isFiltered(filters: TaskFilters): boolean {
  return (
    filters.view !== "everyone" ||
    filters.assigneeId !== null ||
    filters.clientId !== null ||
    filters.search.trim() !== ""
  );
}

export function filterTasks(
  tasks: readonly TeamTaskCardDto[],
  filters: TaskFilters,
  meId: string,
): TeamTaskCardDto[] {
  const words = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return tasks.filter((task) => {
    if (filters.view === "mine" && !isAssignedTo(task, meId)) return false;
    if (filters.view === "created" && task.createdBy?.id !== meId) return false;
    if (filters.assigneeId === "none" && assigneesOf(task).length > 0) return false;
    if (
      filters.assigneeId !== null &&
      filters.assigneeId !== "none" &&
      !isAssignedTo(task, filters.assigneeId)
    ) {
      return false;
    }
    if (filters.clientId !== null && task.client?.id !== filters.clientId) return false;
    if (words.length === 0) return true;
    // "#12" is a task's number: that task only, not #120 or a title that mentions it.
    const numbers = words.filter((word) => /^#\d+$/.test(word));
    if (numbers.some((word) => Number(word.slice(1)) !== task.number)) return false;
    const others = words.filter((word) => !numbers.includes(word));
    if (others.length === 0) return true;
    const haystack = [
      `#${task.number}`,
      task.title,
      task.description,
      ...assigneesOf(task).map((person) => person.name),
      task.client?.name ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return others.every((word) => haystack.includes(word));
  });
}

export interface TaskColumn {
  status: TeamTaskStatus;
  label: string;
  tasks: TeamTaskCardDto[];
}

/** The four columns, left to right, each in position order (then newest first). */
export function columnsOf(tasks: readonly TeamTaskCardDto[]): TaskColumn[] {
  return TEAM_TASK_STATUSES.map((status) => ({
    status,
    label: TEAM_TASK_STATUS_LABEL[status],
    tasks: tasks
      .filter((task) => task.status === status)
      .sort(
        (a, b) =>
          a.position - b.position ||
          b.createdAt.localeCompare(a.createdAt) ||
          a.id.localeCompare(b.id),
      ),
  }));
}

/** Open tasks given to this person: the count beside Tasks in the menu. */
export function openTasksFor(tasks: readonly TeamTaskCardDto[], userId: string): number {
  return tasks.filter((task) => task.status !== "DONE" && isAssignedTo(task, userId)).length;
}

/* ── Due dates ── */

export type DueTone = "overdue" | "today" | "soon" | "later" | "done";

export interface DueInfo {
  label: string;
  tone: DueTone;
}

/** Today as YYYY-MM-DD in the browser's own time zone. */
export function localDay(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

const SHORT_DAY = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const SHORT_DAY_YEAR = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const WEEKDAY = new Intl.DateTimeFormat(intlLocale("en-GB"), { weekday: "long", timeZone: "UTC" });

/** "12 Nov", or "12 Nov 2027" outside this year. */
export function formatDay(day: string, today: string = localDay()): string {
  const date = new Date(`${day}T00:00:00Z`);
  return (day.slice(0, 4) === today.slice(0, 4) ? SHORT_DAY : SHORT_DAY_YEAR).format(date);
}

/**
 * How a due date reads on a card: "Overdue · 3 Nov", "Today", "Tomorrow", "Friday" within the
 * week, else the date. A finished task's date is only a date.
 */
export function dueInfo(
  dueDate: string,
  status: TeamTaskStatus,
  today: string = localDay(),
): DueInfo {
  if (status === "DONE") return { label: formatDay(dueDate, today), tone: "done" };
  const days = daysBetween(today, dueDate);
  if (days < 0)
    return { label: t("Overdue · {day}", { day: formatDay(dueDate, today) }), tone: "overdue" };
  if (days === 0) return { label: t("Today"), tone: "today" };
  if (days === 1) return { label: t("Tomorrow"), tone: "soon" };
  if (days < 7) return { label: WEEKDAY.format(new Date(`${dueDate}T00:00:00Z`)), tone: "soon" };
  return { label: formatDay(dueDate, today), tone: "later" };
}

/* ── Moving a card before the server answers ── */

/**
 * The board as it will look once `taskId` sits in `status`, just above `beforeId` (or at the
 * bottom): the same rule the API applies, so the card doesn't jump when the answer arrives.
 */
export function applyMove(
  tasks: readonly TeamTaskCardDto[],
  taskId: string,
  status: TeamTaskStatus,
  beforeId: string | null,
  now: Date = new Date(),
): TeamTaskCardDto[] {
  const moving = tasks.find((task) => task.id === taskId);
  if (!moving) return [...tasks];
  const column = columnsOf(tasks.filter((task) => task.id !== taskId)).find(
    (candidate) => candidate.status === status,
  )!.tasks;
  const index = beforeId === null ? -1 : column.findIndex((task) => task.id === beforeId);
  let position: number;
  if (index === -1) {
    position = column.length > 0 ? column.at(-1)!.position + 1 : 0;
  } else if (index === 0) {
    position = column[0]!.position - 1;
  } else {
    position = (column[index - 1]!.position + column[index]!.position) / 2;
  }
  const completedAt =
    moving.status === status ? moving.completedAt : status === "DONE" ? now.toISOString() : null;
  return tasks.map((task) =>
    task.id === taskId ? { ...task, status, position, completedAt } : task,
  );
}

/* ── History ── */

const valueOf = (kind: TeamTaskActivityDto["kind"], value: string | null): string => {
  if (value === null) return "";
  if (kind === "status") {
    return TeamTaskStatus.safeParse(value).success
      ? TEAM_TASK_STATUS_LABEL[value as TeamTaskStatus]
      : value;
  }
  if (kind === "priority") {
    return TeamTaskPriority.safeParse(value).success
      ? TEAM_TASK_PRIORITY_LABEL[value as TeamTaskPriority]
      : value;
  }
  if (kind === "due") return formatDay(value);
  return value;
};

/**
 * What one line of history says after the person's name: "moved this to Done". In Arabic a verb
 * would have to agree with the person, so there it names what was done ("ليان: نقل المهمة …").
 */
export function activitySentence(entry: TeamTaskActivityDto): string {
  const from = valueOf(entry.kind, entry.change?.from ?? null);
  const to = valueOf(entry.kind, entry.change?.to ?? null);
  switch (entry.kind) {
    case "comment":
      return t("commented");
    case "created":
      return t("added this task");
    case "status":
      return t("moved this to {to}", { to });
    case "assignee":
      if (to) return t("gave this to {to}", { to });
      return from ? t("took {from} off this", { from }) : t("took the assignee off this");
    case "due":
      return to ? t("set the due date to {to}", { to }) : t("removed the due date");
    case "priority":
      return to ? t("set the priority to {to}", { to }) : t("removed the priority");
    case "title":
      return t("renamed this from “{from}”", { from });
    case "client":
      if (to) return t("linked this to {to}", { to });
      return from ? t("unlinked {from}", { from }) : t("unlinked the client");
  }
}

/* ── Heads-up when a teammate gives you a task ── */

/** The viewer's open tasks: the ids a later board is compared with. */
export function myOpenTaskIds(tasks: readonly TeamTaskCardDto[], meId: string): Set<string> {
  return new Set(
    tasks
      .filter((task) => task.status !== "DONE" && isAssignedTo(task, meId))
      .map((task) => task.id),
  );
}

/**
 * Open tasks someone else gave the viewer since `before` was taken: the ones to announce. A task
 * the viewer added for themself, or took themself, says nothing.
 */
export function newlyGivenToMe(
  before: ReadonlySet<string>,
  tasks: readonly TeamTaskCardDto[],
  meId: string,
): TeamTaskCardDto[] {
  return tasks.filter(
    (task) =>
      task.status !== "DONE" &&
      isAssignedTo(task, meId) &&
      task.createdBy?.id !== meId &&
      !before.has(task.id),
  );
}
