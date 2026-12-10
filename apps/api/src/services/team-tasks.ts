import type { DbTransaction, Prisma, TeamTaskStatus } from "@enmo/db";
import {
  TeamTaskChange,
  type CreateTeamTaskCommentRequest,
  type CreateTeamTaskRequest,
  type MoveTeamTaskRequest,
  type TeamTaskActivityDto,
  type TeamTaskActivityKind,
  type TeamTaskActivityResponse,
  type TeamTaskCardDto,
  type TeamTaskListQuery,
  type TeamTaskListResponse,
  type UpdateTeamTaskRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { forbidden, notFound } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { activeClient } from "./results";
import { ANYONE, type Viewer } from "./client-access";

/*
 * Team tasks: the team's own board of who does what, by when. Anyone on the team adds a task,
 * gives it to one or more active teammates, moves it between columns and comments on it; every change but
 * the description leaves a line in the task's history. Deleting a task takes it off the board
 * (archivedAt) so the deletion can be undone, and only the task's author or a manager may do it.
 * Every change tells open boards over realtime (`entity.updated`, teamTask).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** The most history one task shows; a task is not a chat room. */
const ACTIVITY_MAX = 500;
/** Below this gap between neighbours a column is renumbered before a card goes between them. */
const MIN_GAP = 1e-6;

const INCLUDE = {
  assignee: { select: { id: true, name: true } },
  assignees: {
    orderBy: { position: "asc" },
    select: { user: { select: { id: true, name: true } } },
  },
  client: { select: { id: true, name: true } },
  project: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { activity: { where: { kind: "comment" } } } },
} satisfies Prisma.TeamTaskInclude;

type TaskRow = Prisma.TeamTaskGetPayload<{ include: typeof INCLUDE }>;

const isoDay = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const dayOf = (day: string | null) => (day === null ? null : new Date(`${day}T00:00:00Z`));

/**
 * Everyone the task is given to, in order. A task written only through `assigneeId` (by an API
 * from before several assignees, while both run during a deploy) still shows its one person.
 */
function assigneesOf(row: TaskRow): { id: string; name: string }[] {
  if (row.assignees.length > 0) return row.assignees.map(({ user }) => user);
  return row.assignee ? [row.assignee] : [];
}

/** "Sara", "Sara and Omar", "Sara, Omar and Lina"; null for nobody (a history line's value). */
function namesOf(people: readonly { name: string }[]): string | null {
  const names = people.map(({ name }) => name);
  if (names.length === 0) return null;
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The people a request names: `assigneeIds`, else the one `assigneeId` of an older app. */
function requestedAssignees(body: {
  assigneeIds?: string[];
  assigneeId?: string | null;
}): string[] | undefined {
  if (body.assigneeIds !== undefined && (body.assigneeIds.length > 0 || body.assigneeId == null)) {
    return body.assigneeIds;
  }
  if (body.assigneeId === undefined) return undefined;
  return body.assigneeId === null ? [] : [body.assigneeId];
}

export function toTeamTaskCardDto(row: TaskRow): TeamTaskCardDto {
  return {
    id: row.id,
    number: row.number,
    title: row.title,
    description: row.description,
    status: row.status,
    position: row.position,
    priority: row.priority,
    dueDate: isoDay(row.dueDate),
    assignee: assigneesOf(row)[0] ?? null,
    assignees: assigneesOf(row),
    client: row.client,
    project: row.project,
    createdBy: row.createdBy,
    commentCount: row._count.activity,
    completedAt: row.completedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findTask(deps: Deps, id: string, { archived = false } = {}): Promise<TaskRow> {
  const row = await deps.prisma.teamTask.findFirst({
    where: { id, ...(archived ? {} : { archivedAt: null }) },
    include: INCLUDE,
  });
  if (!row) throw notFound("Task");
  return row;
}

/**
 * The teammates a task can go to, in the order asked. Each must be active, except someone the task
 * already has (`keep`): taking another person on doesn't drop a teammate who has since left.
 */
async function assigneesFor(
  deps: Deps,
  userIds: readonly string[],
  keep: readonly string[] = [],
): Promise<{ id: string; name: string }[]> {
  if (userIds.length === 0) return [];
  const users = await deps.prisma.user.findMany({
    where: { id: { in: [...userIds] } },
    select: { id: true, name: true, isActive: true },
  });
  return userIds.map((id) => {
    const user = users.find((candidate) => candidate.id === id);
    if (!user || (!user.isActive && !keep.includes(id))) throw notFound("Teammate");
    return { id: user.id, name: user.name };
  });
}

/** The rows that give a task to `people`, first one first. */
const assigneeRows = (people: readonly { id: string }[]) =>
  people.map((person, position) => ({ userId: person.id, position }));

/** A project that isn't deleted, for a task to be a step of; null for none. */
async function project(deps: Deps, projectId: string | null) {
  if (projectId === null) return null;
  const row = await deps.prisma.project.findFirst({
    where: { id: projectId, archivedAt: null },
    select: { id: true, name: true },
  });
  if (!row) throw notFound("Project");
  return row;
}

async function client(deps: Deps, clientId: string | null) {
  if (clientId === null) return null;
  const { id, name } = await activeClient(deps, clientId);
  return { id, name };
}

function changeOf(kind: TeamTaskActivityKind, from: string | null, to: string | null) {
  return { kind, data: { from, to } satisfies TeamTaskChange };
}

async function record(
  tx: DbTransaction,
  taskId: string,
  actorId: string,
  entries: readonly { kind: TeamTaskActivityKind; text?: string; data?: TeamTaskChange }[],
) {
  if (entries.length === 0) return;
  await tx.teamTaskActivity.createMany({
    data: entries.map((entry) => ({
      taskId,
      actorId,
      kind: entry.kind,
      text: entry.text ?? "",
      ...(entry.data ? { data: entry.data } : {}),
    })),
  });
}

async function published(deps: Deps, row: TaskRow): Promise<TeamTaskCardDto> {
  await entityUpdated(deps, "teamTask", row);
  return toTeamTaskCardDto(row);
}

/* ── Reading ── */

/** The board: open tasks, and those finished in the last `doneDays` days, in column order. */
export async function listTeamTasks(
  deps: Deps,
  query: TeamTaskListQuery,
  viewer: Viewer = ANYONE,
): Promise<TeamTaskListResponse> {
  const cutoff = new Date(deps.clock.now().getTime() - query.doneDays * DAY_MS);
  const mine = tasksOf(viewer);
  const [rows, olderDoneCount] = await Promise.all([
    deps.prisma.teamTask.findMany({
      where: {
        archivedAt: null,
        AND: [{ OR: [{ status: { not: "DONE" } }, { completedAt: { gte: cutoff } }] }, mine],
      },
      include: INCLUDE,
      orderBy: [{ position: "asc" }, { createdAt: "desc" }, { id: "asc" }],
    }),
    deps.prisma.teamTask.count({
      where: { archivedAt: null, status: "DONE", completedAt: { lt: cutoff }, ...mine },
    }),
  ]);
  return { items: rows.map(toTeamTaskCardDto), olderDoneCount };
}

/**
 * The tasks someone limited to their own client projects sees: those of their projects, and any
 * given to them or made by them, whatever project they are about.
 */
function tasksOf(viewer: Viewer): Prisma.TeamTaskWhereInput {
  if (viewer.scope.all) return {};
  const me = viewer.userId;
  return {
    OR: [
      { clientId: { in: [...viewer.scope.ids] } },
      { createdById: me },
      { assigneeId: me },
      { assignees: { some: { userId: me } } },
    ],
  };
}

/* ── Changing ── */

/** The smallest position in a column, so a new card can go above it. */
async function topOf(db: DbTransaction, status: TeamTaskStatus): Promise<number> {
  const top = await db.teamTask.findFirst({
    where: { status, archivedAt: null },
    orderBy: { position: "asc" },
    select: { position: true },
  });
  return top ? top.position - 1 : 0;
}

export async function createTeamTask(
  deps: Deps,
  user: ServiceUser,
  body: CreateTeamTaskRequest,
): Promise<TeamTaskCardDto> {
  const [people] = await Promise.all([
    assigneesFor(deps, requestedAssignees(body) ?? []),
    client(deps, body.clientId),
    project(deps, body.projectId),
  ]);
  const row = await deps.prisma.$transaction(async (tx) => {
    const created = await tx.teamTask.create({
      data: {
        title: body.title,
        description: body.description,
        status: body.status,
        position: await topOf(tx, body.status),
        priority: body.priority,
        dueDate: dayOf(body.dueDate),
        assigneeId: people[0]?.id ?? null,
        assignees: { create: assigneeRows(people) },
        clientId: body.clientId,
        projectId: body.projectId,
        createdById: user.id,
        completedAt: body.status === "DONE" ? deps.clock.now() : null,
      },
      include: INCLUDE,
    });
    await record(tx, created.id, user.id, [{ kind: "created" }]);
    return created;
  });
  return published(deps, row);
}

/** A manager, or whoever added the task, may delete it (and bring it back). */
function mayDelete(user: ServiceUser, task: TaskRow): boolean {
  return user.role !== "EDITOR" || task.createdById === user.id;
}

export async function updateTeamTask(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: UpdateTeamTaskRequest,
): Promise<TeamTaskCardDto> {
  // Bringing a deleted task back is the one change that may name an archived task.
  const current = await findTask(deps, id, { archived: body.archived === false });
  if (body.archived !== undefined && !mayDelete(user, current)) {
    throw forbidden("Only the person who added this task, or a manager, can delete it");
  }
  const currentPeople = assigneesOf(current);
  const currentIds = currentPeople.map(({ id }) => id);
  const askedIds = requestedAssignees(body);
  const nextPeople =
    askedIds === undefined || askedIds.join() === currentIds.join()
      ? undefined
      : await assigneesFor(deps, askedIds, currentIds);
  const nextProject =
    body.projectId === undefined || body.projectId === current.projectId
      ? undefined
      : await project(deps, body.projectId);
  const nextClient =
    body.clientId === undefined || body.clientId === current.clientId
      ? undefined
      : await client(deps, body.clientId);

  const entries: { kind: TeamTaskActivityKind; data: TeamTaskChange }[] = [];
  if (body.title !== undefined && body.title !== current.title) {
    entries.push(changeOf("title", current.title, body.title));
  }
  if (body.priority !== undefined && body.priority !== current.priority) {
    entries.push(changeOf("priority", current.priority, body.priority));
  }
  if (body.dueDate !== undefined && body.dueDate !== isoDay(current.dueDate)) {
    entries.push(changeOf("due", isoDay(current.dueDate), body.dueDate));
  }
  if (nextPeople !== undefined) {
    entries.push(changeOf("assignee", namesOf(currentPeople), namesOf(nextPeople)));
  }
  if (nextClient !== undefined) {
    entries.push(changeOf("client", current.client?.name ?? null, nextClient?.name ?? null));
  }

  const row = await deps.prisma.$transaction(async (tx) => {
    const updated = await tx.teamTask.update({
      where: { id: current.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.priority !== undefined ? { priority: body.priority } : {}),
        ...(body.dueDate !== undefined ? { dueDate: dayOf(body.dueDate) } : {}),
        ...(nextPeople !== undefined
          ? {
              assigneeId: nextPeople[0]?.id ?? null,
              assignees: { deleteMany: {}, create: assigneeRows(nextPeople) },
            }
          : {}),
        ...(nextClient !== undefined ? { clientId: nextClient?.id ?? null } : {}),
        ...(nextProject !== undefined ? { projectId: nextProject?.id ?? null } : {}),
        ...(body.archived !== undefined
          ? { archivedAt: body.archived ? (current.archivedAt ?? deps.clock.now()) : null }
          : {}),
      },
      include: INCLUDE,
    });
    await record(tx, current.id, user.id, entries);
    return updated;
  });
  return published(deps, row);
}

/** Positions 0, 1, 2… down a column, when cards have been squeezed too close together. */
async function renumber(tx: DbTransaction, status: TeamTaskStatus) {
  const column = await tx.teamTask.findMany({
    where: { status, archivedAt: null },
    orderBy: [{ position: "asc" }, { createdAt: "desc" }, { id: "asc" }],
    select: { id: true },
  });
  for (const [index, { id }] of column.entries()) {
    await tx.teamTask.update({ where: { id }, data: { position: index } });
  }
}

/** Where a card goes: just above `beforeId` in the column, or at its bottom. */
async function positionFor(
  tx: DbTransaction,
  taskId: string,
  status: TeamTaskStatus,
  beforeId: string | null,
  renumbered = false,
): Promise<number> {
  const others = { status, archivedAt: null, id: { not: taskId } };
  if (beforeId === null) {
    const last = await tx.teamTask.findFirst({
      where: others,
      orderBy: { position: "desc" },
      select: { position: true },
    });
    return last ? last.position + 1 : 0;
  }
  const before = await tx.teamTask.findFirst({
    where: { ...others, id: beforeId },
    select: { position: true },
  });
  if (!before || beforeId === taskId) throw notFound("Task to place it above");
  const above = await tx.teamTask.findFirst({
    where: { ...others, position: { lt: before.position } },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  if (!above) return before.position - 1;
  if (before.position - above.position < MIN_GAP && !renumbered) {
    await renumber(tx, status);
    return positionFor(tx, taskId, status, beforeId, true);
  }
  return (above.position + before.position) / 2;
}

export async function moveTeamTask(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: MoveTeamTaskRequest,
): Promise<TeamTaskCardDto> {
  const current = await findTask(deps, id);
  const row = await deps.prisma.$transaction(async (tx) => {
    const position = await positionFor(tx, current.id, body.status, body.beforeId);
    const moved = current.status !== body.status;
    const updated = await tx.teamTask.update({
      where: { id: current.id },
      data: {
        status: body.status,
        position,
        ...(moved ? { completedAt: body.status === "DONE" ? deps.clock.now() : null } : {}),
      },
      include: INCLUDE,
    });
    if (moved) {
      await record(tx, current.id, user.id, [changeOf("status", current.status, body.status)]);
    }
    return updated;
  });
  return published(deps, row);
}

/* ── History and comments ── */

const ACTIVITY_INCLUDE = {
  actor: { select: { id: true, name: true } },
} satisfies Prisma.TeamTaskActivityInclude;

type ActivityRow = Prisma.TeamTaskActivityGetPayload<{ include: typeof ACTIVITY_INCLUDE }>;

function toActivityDto(row: ActivityRow): TeamTaskActivityDto {
  return {
    id: row.id,
    kind: row.kind as TeamTaskActivityKind,
    actor: row.actor,
    text: row.text,
    change:
      row.kind === "comment" || row.kind === "created"
        ? null
        : parseStored(TeamTaskChange.nullable(), row.data, `TeamTaskActivity ${row.id}.data`),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listTeamTaskActivity(
  deps: Deps,
  id: string,
): Promise<TeamTaskActivityResponse> {
  const task = await findTask(deps, id, { archived: true });
  const rows = await deps.prisma.teamTaskActivity.findMany({
    where: { taskId: task.id },
    include: ACTIVITY_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: ACTIVITY_MAX,
  });
  return { items: rows.reverse().map(toActivityDto) };
}

export async function commentOnTeamTask(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: CreateTeamTaskCommentRequest,
): Promise<TeamTaskActivityDto> {
  const task = await findTask(deps, id);
  const row = await deps.prisma.teamTaskActivity.create({
    data: { taskId: task.id, actorId: user.id, kind: "comment", text: body.text },
    include: ACTIVITY_INCLUDE,
  });
  await entityUpdated(deps, "teamTask", task);
  return toActivityDto(row);
}
