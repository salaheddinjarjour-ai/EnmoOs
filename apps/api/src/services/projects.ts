import type { DbTransaction, Prisma } from "@enmo/db";
import {
  PROJECT_STAGES,
  ProjectChange,
  isProjectStage,
  projectStageStatus,
  projectStageStatuses,
  type ProjectStageStatus,
  type CreateProjectNoteRequest,
  type CreateProjectRequest,
  type ProjectDto,
  type ProjectListResponse,
  type ProjectNoteDto,
  type ProjectNoteKind,
  type ProjectNoteListResponse,
  type ProjectTrack,
  type UpdateProjectRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { forbidden, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { activeClient } from "./results";
import { ANYONE, type Viewer } from "./client-access";

/*
 * Projects: what ENMO is doing for a client, followed stage by stage (a system project from the
 * offer to support; a monthly service around its month). Anyone on the team adds and moves them;
 * a stage, status, health, owner, client or track change leaves a line in the project's history,
 * next to the notes people write. Deleting takes a project off the boards (archivedAt) so it can
 * be undone, and only its author or a manager may do it. Its tasks are team tasks with its id.
 */

/** The most history one project shows. */
const NOTES_MAX = 500;

const OPEN_TASK = { archivedAt: null, status: { not: "DONE" } } satisfies Prisma.TeamTaskWhereInput;

const INCLUDE = {
  client: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { tasks: { where: { archivedAt: null } } } },
} satisfies Prisma.ProjectInclude;

type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof INCLUDE }>;

const isoDay = (date: Date | null) => date?.toISOString().slice(0, 10) ?? null;
const dayOf = (day: string | null) => (day === null ? null : new Date(`${day}T00:00:00Z`));

function toProjectDto(row: ProjectRow, openTasks: number): ProjectDto {
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    track: row.track,
    stage: row.stage,
    status: row.status,
    stageStatus: projectStageStatus(row.track, row.stage, row.stageStatus, row.status)?.key ?? null,
    health: row.health,
    client: row.client,
    clientName: row.client ? "" : row.clientName,
    owner: row.owner,
    nextStep: row.nextStep,
    nextDate: isoDay(row.nextDate),
    dueDate: isoDay(row.dueDate),
    startDate: isoDay(row.startDate),
    contactName: row.contactName,
    contactPhone: row.contactPhone,
    contactEmail: row.contactEmail,
    description: row.description,
    openTaskCount: openTasks,
    taskCount: row._count.tasks,
    createdBy: row.createdBy,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Open (not done) tasks per project, for the projects given. */
async function openTaskCounts(deps: Deps, ids: readonly string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const groups = await deps.prisma.teamTask.groupBy({
    by: ["projectId"],
    where: { ...OPEN_TASK, projectId: { in: [...ids] } },
    _count: { _all: true },
  });
  return new Map(groups.map((group) => [group.projectId ?? "", group._count._all]));
}

async function toDto(deps: Deps, row: ProjectRow): Promise<ProjectDto> {
  const counts = await openTaskCounts(deps, [row.id]);
  return toProjectDto(row, counts.get(row.id) ?? 0);
}

async function findProject(deps: Deps, id: string, { archived = false } = {}) {
  const row = await deps.prisma.project.findFirst({
    where: { id, ...(archived ? {} : { archivedAt: null }) },
    include: INCLUDE,
  });
  if (!row) throw notFound("Project");
  return row;
}

async function owner(deps: Deps, userId: string | null) {
  if (userId === null) return null;
  const user = await deps.prisma.user.findFirst({
    where: { id: userId, isActive: true },
    select: { id: true, name: true },
  });
  if (!user) throw notFound("Teammate");
  return user;
}

async function client(deps: Deps, clientId: string | null) {
  if (clientId === null) return null;
  const { id, name } = await activeClient(deps, clientId);
  return { id, name };
}

function stageFor(track: ProjectTrack, stage: string | undefined): string {
  const first = PROJECT_STAGES[track][0]!.key;
  if (stage === undefined) return first;
  if (!isProjectStage(track, stage)) {
    throw unprocessable(`"${stage}" is not a stage of this kind of project`);
  }
  return stage;
}

/** The status asked for, which has to be one of the stage's own. */
function stageStatusIn(track: ProjectTrack, stage: string, key: string): ProjectStageStatus {
  const found = projectStageStatuses(track, stage).find((candidate) => candidate.key === key);
  if (!found) throw unprocessable(`"${key}" is not a status of this stage`);
  return found;
}

const change = (kind: ProjectNoteKind, from: string | null, to: string | null) => ({
  kind,
  data: { from, to } satisfies ProjectChange,
});

async function record(
  tx: DbTransaction,
  projectId: string,
  actorId: string,
  entries: readonly { kind: ProjectNoteKind; text?: string; data?: ProjectChange }[],
) {
  if (entries.length === 0) return;
  await tx.projectNote.createMany({
    data: entries.map((entry) => ({
      projectId,
      actorId,
      kind: entry.kind,
      text: entry.text ?? "",
      ...(entry.data ? { data: entry.data } : {}),
    })),
  });
}

async function published(deps: Deps, row: ProjectRow): Promise<ProjectDto> {
  await entityUpdated(deps, "project", row);
  return toDto(deps, row);
}

/* ── Reading ── */

export async function listProjects(
  deps: Deps,
  viewer: Viewer = ANYONE,
): Promise<ProjectListResponse> {
  const me = viewer.userId;
  const rows = await deps.prisma.project.findMany({
    // Someone limited to their own client projects sees those, and the ones they own or started.
    where: viewer.scope.all
      ? { archivedAt: null }
      : {
          archivedAt: null,
          OR: [{ clientId: { in: [...viewer.scope.ids] } }, { ownerId: me }, { createdById: me }],
        },
    include: INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
  const counts = await openTaskCounts(
    deps,
    rows.map((row) => row.id),
  );
  return { items: rows.map((row) => toProjectDto(row, counts.get(row.id) ?? 0)) };
}

/* ── Changing ── */

export async function createProject(
  deps: Deps,
  user: ServiceUser,
  body: CreateProjectRequest,
): Promise<ProjectDto> {
  const stage = stageFor(body.track, body.stage);
  // Where the stage starts, unless a status says otherwise.
  const first = projectStageStatuses(body.track, stage)[0];
  const chosen =
    body.stageStatus !== undefined
      ? stageStatusIn(body.track, stage, body.stageStatus)
      : first?.status === body.status
        ? first
        : null;
  await Promise.all([owner(deps, body.ownerId), client(deps, body.clientId)]);
  const row = await deps.prisma.$transaction(async (tx) => {
    const created = await tx.project.create({
      data: {
        name: body.name,
        track: body.track,
        stage,
        status: chosen?.status ?? body.status,
        stageStatus: chosen?.key ?? null,
        health: body.health,
        clientId: body.clientId,
        clientName: body.clientId ? "" : body.clientName,
        ownerId: body.ownerId,
        nextStep: body.nextStep,
        nextDate: dayOf(body.nextDate),
        dueDate: dayOf(body.dueDate),
        startDate: dayOf(body.startDate),
        contactName: body.contactName,
        contactPhone: body.contactPhone,
        contactEmail: body.contactEmail,
        description: body.description,
        createdById: user.id,
      },
      include: INCLUDE,
    });
    await record(tx, created.id, user.id, [{ kind: "created" }]);
    return created;
  });
  return published(deps, row);
}

/** A manager, or whoever added the project, may delete it (and bring it back). */
function mayDelete(user: ServiceUser, row: ProjectRow): boolean {
  return user.role !== "EDITOR" || row.createdById === user.id;
}

const clientLabel = (row: Pick<ProjectRow, "client" | "clientName">) =>
  row.client?.name ?? (row.clientName || null);

export async function updateProject(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: UpdateProjectRequest,
): Promise<ProjectDto> {
  const current = await findProject(deps, id, { archived: body.archived === false });
  if (body.archived !== undefined && !mayDelete(user, current)) {
    throw forbidden("Only the person who added this project, or a manager, can delete it");
  }

  const track = body.track ?? current.track;
  const trackChanged = track !== current.track;
  // A new track starts at its first stage unless a stage of it comes too.
  const stage =
    body.stage !== undefined || trackChanged ? stageFor(track, body.stage) : current.stage;
  const stageMoved = stage !== current.stage;

  // Statuses belong to stages: one asked for has to be the stage's, a kind alone (`status`) keeps
  // the one shown when it is of that kind (else the general status shows), and a new stage starts
  // at its first.
  const was = projectStageStatus(current.track, current.stage, current.stageStatus, current.status);
  let status = current.status;
  let stageStatus = current.stageStatus;
  if (body.stageStatus !== undefined) {
    const chosen = stageStatusIn(track, stage, body.stageStatus);
    status = chosen.status;
    stageStatus = chosen.key;
  } else if (body.status !== undefined) {
    status = body.status;
    stageStatus = !stageMoved && was?.status === body.status ? was.key : null;
  } else if (stageMoved) {
    const first = projectStageStatuses(track, stage)[0];
    if (first) {
      status = first.status;
      stageStatus = first.key;
    }
  }

  const nextOwner =
    body.ownerId === undefined || body.ownerId === current.ownerId
      ? undefined
      : await owner(deps, body.ownerId);
  const nextClient =
    body.clientId === undefined || body.clientId === current.clientId
      ? undefined
      : await client(deps, body.clientId);
  // The prospect's name applies only while no ENMO client is set.
  const clientId = nextClient === undefined ? current.clientId : (nextClient?.id ?? null);
  const clientName = clientId ? "" : (body.clientName ?? current.clientName);

  const entries: { kind: ProjectNoteKind; data: ProjectChange }[] = [];
  if (trackChanged) entries.push(change("track", current.track, track));
  if (stageMoved) entries.push(change("stage", current.stage, stage));
  // A status someone chose; the one a new stage starts at goes without saying.
  const shownBefore = was?.key ?? current.status;
  const shownAfter = projectStageStatus(track, stage, stageStatus, status)?.key ?? status;
  if ((body.stageStatus !== undefined || body.status !== undefined) && shownAfter !== shownBefore) {
    entries.push(change("status", shownBefore, shownAfter));
  }
  if (body.health !== undefined && body.health !== current.health) {
    entries.push(change("health", current.health, body.health));
  }
  if (nextOwner !== undefined) {
    entries.push(change("owner", current.owner?.name ?? null, nextOwner?.name ?? null));
  }
  const before = clientLabel(current);
  const after =
    nextClient !== undefined
      ? (nextClient?.name ?? (clientName || null))
      : clientId
        ? before
        : clientName || null;
  if (after !== before) entries.push(change("client", before, after));

  const row = await deps.prisma.$transaction(async (tx) => {
    const updated = await tx.project.update({
      where: { id: current.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        track,
        stage,
        status,
        stageStatus,
        ...(body.health !== undefined ? { health: body.health } : {}),
        clientId,
        clientName,
        ...(nextOwner !== undefined ? { ownerId: nextOwner?.id ?? null } : {}),
        ...(body.nextStep !== undefined ? { nextStep: body.nextStep } : {}),
        ...(body.nextDate !== undefined ? { nextDate: dayOf(body.nextDate) } : {}),
        ...(body.dueDate !== undefined ? { dueDate: dayOf(body.dueDate) } : {}),
        ...(body.startDate !== undefined ? { startDate: dayOf(body.startDate) } : {}),
        ...(body.contactName !== undefined ? { contactName: body.contactName } : {}),
        ...(body.contactPhone !== undefined ? { contactPhone: body.contactPhone } : {}),
        ...(body.contactEmail !== undefined ? { contactEmail: body.contactEmail } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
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

/* ── Notes and history ── */

const NOTE_INCLUDE = {
  actor: { select: { id: true, name: true } },
} satisfies Prisma.ProjectNoteInclude;

type NoteRow = Prisma.ProjectNoteGetPayload<{ include: typeof NOTE_INCLUDE }>;

function toNoteDto(row: NoteRow): ProjectNoteDto {
  return {
    id: row.id,
    kind: row.kind as ProjectNoteKind,
    actor: row.actor,
    text: row.text,
    change:
      row.kind === "note" || row.kind === "created"
        ? null
        : parseStored(ProjectChange.nullable(), row.data, `ProjectNote ${row.id}.data`),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listProjectNotes(deps: Deps, id: string): Promise<ProjectNoteListResponse> {
  const project = await findProject(deps, id, { archived: true });
  const rows = await deps.prisma.projectNote.findMany({
    where: { projectId: project.id },
    include: NOTE_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: NOTES_MAX,
  });
  return { items: rows.map(toNoteDto) };
}

export async function addProjectNote(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: CreateProjectNoteRequest,
): Promise<ProjectNoteDto> {
  const project = await findProject(deps, id);
  const row = await deps.prisma.projectNote.create({
    data: { projectId: project.id, actorId: user.id, kind: "note", text: body.text },
    include: NOTE_INCLUDE,
  });
  await entityUpdated(deps, "project", project);
  return toNoteDto(row);
}
