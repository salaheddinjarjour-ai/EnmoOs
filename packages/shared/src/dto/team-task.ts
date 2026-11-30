import { z } from "zod";
import { TeamTaskPriority, TeamTaskStatus } from "../enums";
import { Id, IsoDate, IsoDateTime, NamedRef, listResponse } from "./common";

/*
 * Team tasks: the team's own board of who does what, by when. Anyone on the team adds a task,
 * gives it to a teammate (or themself), and moves it across the columns as it goes. Separate from
 * the agents' tasks (AgentTask), which the Manager plans and the Arsenal works through.
 */

export const TEAM_TASK_TITLE_MAX_LENGTH = 200;
export const TEAM_TASK_DESCRIPTION_MAX_LENGTH = 10_000;
export const TEAM_TASK_COMMENT_MAX_LENGTH = 2_000;
/** Done tasks stay on the board this many days after they were finished, unless asked for more. */
export const TEAM_TASK_DONE_DAYS_DEFAULT = 30;
export const TEAM_TASK_DONE_DAYS_MAX = 365;
/** The most people one task can be given to. */
export const TEAM_TASK_ASSIGNEES_MAX = 5;

/** The board's columns, left to right. */
export const TEAM_TASK_STATUSES = TeamTaskStatus.options;

export const TEAM_TASK_STATUS_LABEL: Readonly<Record<TeamTaskStatus, string>> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  WAITING: "Waiting for approval",
  DONE: "Done",
};

/** One line under a column's name, so nobody has to guess what goes there. */
export const TEAM_TASK_STATUS_HINT: Readonly<Record<TeamTaskStatus, string>> = {
  TODO: "Not started yet",
  IN_PROGRESS: "Someone is on it",
  WAITING: "Done, waiting for someone to approve it",
  DONE: "Finished",
};

/** Most urgent first. */
export const TEAM_TASK_PRIORITIES = [...TeamTaskPriority.options].reverse();

export const TEAM_TASK_PRIORITY_LABEL: Readonly<Record<TeamTaskPriority, string>> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

export const TeamTaskCardDto = z.object({
  id: Id,
  /** The short number the team says out loud ("#12"). */
  number: z.int().positive(),
  title: z.string(),
  description: z.string(),
  status: TeamTaskStatus,
  /** Smaller first within a column. */
  position: z.number(),
  priority: TeamTaskPriority.nullable(),
  /** A calendar day (YYYY-MM-DD), with no time or time zone. */
  dueDate: IsoDate.nullable(),
  /** The first of `assignees`, for an app from before tasks had several; use `assignees`. */
  assignee: NamedRef.nullable(),
  /**
   * Everyone the task is given to, in the order they were added. Optional so a response from an
   * API before several assignees still parses (use assigneesOf() on the web, which falls back).
   */
  assignees: z.array(NamedRef).default([]),
  client: NamedRef.nullable(),
  /** The project it is a step of; optional so a response from an API before projects still parses. */
  project: NamedRef.nullable().default(null),
  createdBy: NamedRef.nullable(),
  commentCount: z.int().nonnegative(),
  completedAt: IsoDateTime.nullable(),
  archivedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type TeamTaskCardDto = z.infer<typeof TeamTaskCardDto>;

/**
 * GET /v1/team-tasks: every task on the board, in column order. Finished tasks only from the last
 * `doneDays` days; `olderDoneCount` says how many older ones were left out.
 */
export const TeamTaskListQuery = z.object({
  doneDays: z.coerce
    .number()
    .int()
    .min(1)
    .max(TEAM_TASK_DONE_DAYS_MAX)
    .default(TEAM_TASK_DONE_DAYS_DEFAULT),
});
export type TeamTaskListQuery = z.infer<typeof TeamTaskListQuery>;

export const TeamTaskListResponse = z.object({
  items: z.array(TeamTaskCardDto),
  olderDoneCount: z.int().nonnegative(),
});
export type TeamTaskListResponse = z.infer<typeof TeamTaskListResponse>;

const TaskTitle = z
  .string()
  .trim()
  .min(1, "Give the task a title")
  .max(TEAM_TASK_TITLE_MAX_LENGTH, `Keep the title under ${TEAM_TASK_TITLE_MAX_LENGTH} characters`);
const TaskDescription = z.string().trim().max(TEAM_TASK_DESCRIPTION_MAX_LENGTH);
const AssigneeIds = z
  .array(Id)
  .max(TEAM_TASK_ASSIGNEES_MAX, `A task can go to ${TEAM_TASK_ASSIGNEES_MAX} people at most`)
  .refine((ids) => new Set(ids).size === ids.length, { message: "Someone is listed twice" });

/** POST /v1/team-tasks → TeamTaskCardDto. A new task goes to the top of its column. */
export const CreateTeamTaskRequest = z.object({
  title: TaskTitle,
  description: TaskDescription.default(""),
  status: TeamTaskStatus.default("TODO"),
  priority: TeamTaskPriority.nullable().default(null),
  dueDate: IsoDate.nullable().default(null),
  /** Active teammates it goes to, in order; empty leaves it for whoever picks it up. */
  assigneeIds: AssigneeIds.default([]),
  /** One teammate, from an app before several assignees; used only when `assigneeIds` is empty. */
  assigneeId: Id.nullable().default(null),
  /** An active client the task is about; null when it's general. */
  clientId: Id.nullable().default(null),
  /** A project the task is a step of; null when it stands alone. */
  projectId: Id.nullable().default(null),
});
export type CreateTeamTaskRequest = z.infer<typeof CreateTeamTaskRequest>;
export type CreateTeamTaskInput = z.input<typeof CreateTeamTaskRequest>;

/**
 * PATCH /v1/team-tasks/:id → TeamTaskCardDto. Any subset of the fields; `archived` deletes the task
 * from the board (or brings it back), which only its author or a manager may do.
 */
export const UpdateTeamTaskRequest = z
  .object({
    title: TaskTitle,
    description: TaskDescription,
    priority: TeamTaskPriority.nullable(),
    dueDate: IsoDate.nullable(),
    /** Everyone it goes to now, in order; [] for nobody. Wins over `assigneeId`. */
    assigneeIds: AssigneeIds,
    /** One teammate, from an app before several assignees. */
    assigneeId: Id.nullable(),
    clientId: Id.nullable(),
    projectId: Id.nullable(),
    archived: z.boolean(),
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Change at least one field",
  });
export type UpdateTeamTaskRequest = z.infer<typeof UpdateTeamTaskRequest>;

/**
 * POST /v1/team-tasks/:id/move → TeamTaskCardDto. Into a column, just above `beforeId` (a task in that
 * column), or at the bottom when `beforeId` is null.
 */
export const MoveTeamTaskRequest = z.object({
  status: TeamTaskStatus,
  beforeId: Id.nullable().default(null),
});
export type MoveTeamTaskRequest = z.infer<typeof MoveTeamTaskRequest>;
export type MoveTeamTaskInput = z.input<typeof MoveTeamTaskRequest>;

/* ── History ── */

export const TeamTaskActivityKind = z.enum([
  "comment",
  "created",
  "status",
  "assignee",
  "due",
  "priority",
  "title",
  "client",
]);
export type TeamTaskActivityKind = z.infer<typeof TeamTaskActivityKind>;

/**
 * What a change was, as stored: the value before and after. Statuses and priorities are their
 * codes, due dates YYYY-MM-DD, people and clients their names at the time (a rename later doesn't
 * rewrite history).
 */
export const TeamTaskChange = z.object({
  from: z.string().nullable(),
  to: z.string().nullable(),
});
export type TeamTaskChange = z.infer<typeof TeamTaskChange>;

export const TeamTaskActivityDto = z.object({
  id: Id,
  kind: TeamTaskActivityKind,
  actor: NamedRef.nullable(),
  /** A comment's words; "" for a change. */
  text: z.string(),
  change: TeamTaskChange.nullable(),
  createdAt: IsoDateTime,
});
export type TeamTaskActivityDto = z.infer<typeof TeamTaskActivityDto>;

/** GET /v1/team-tasks/:id/activity: oldest first. */
export const TeamTaskActivityResponse = listResponse(TeamTaskActivityDto);
export type TeamTaskActivityResponse = z.infer<typeof TeamTaskActivityResponse>;

/** POST /v1/team-tasks/:id/comments → TeamTaskActivityDto. */
export const CreateTeamTaskCommentRequest = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write the comment first")
    .max(TEAM_TASK_COMMENT_MAX_LENGTH, `Keep it under ${TEAM_TASK_COMMENT_MAX_LENGTH} characters`),
});
export type CreateTeamTaskCommentRequest = z.infer<typeof CreateTeamTaskCommentRequest>;
