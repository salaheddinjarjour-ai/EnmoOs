import { z } from "zod";
import { ProjectHealth, ProjectStatus, ProjectTrack } from "../enums";
import { Id, IsoDate, IsoDateTime, NamedRef, listResponse } from "./common";

/*
 * Projects: what ENMO has agreed (or is agreeing) to do for a client, followed from the first
 * offer to the support that comes after, or month by month for a monthly service. Separate from
 * the client's own page (its "client project" in EnmoLab) and from campaigns, which are the
 * Arsenal's work. A project's to-dos are team tasks linked to it (TeamTask.projectId).
 */

export const PROJECT_NAME_MAX_LENGTH = 200;
export const PROJECT_TEXT_MAX_LENGTH = 300;
export const PROJECT_DESCRIPTION_MAX_LENGTH = 10_000;
export const PROJECT_NOTE_MAX_LENGTH = 5_000;
/** "Soon" on the boards and Home: a next step within this many days. */
export const PROJECT_SOON_DAYS = 14;

export interface ProjectStage {
  key: string;
  label: string;
  /** What has to be true to move on from it; "" for the last stage of a system project. */
  gate: string;
}

/** Each track's stages, in order. A monthly service goes back to its first stage every month. */
export const PROJECT_STAGES: Readonly<Record<ProjectTrack, readonly ProjectStage[]>> = {
  SYSTEM: [
    { key: "offer", label: "Offer and contact", gate: "The client accepts the offer" },
    {
      key: "agree",
      label: "Agreement and signing",
      gate: "The contract is signed and the start date is set",
    },
    {
      key: "discover",
      label: "Analysis and requirements",
      gate: "The client approves the requirements",
    },
    { key: "build", label: "Development", gate: "A trial version is ready" },
    { key: "trial", label: "Trial and changes", gate: "The client approves the final version" },
    { key: "deliver", label: "Delivery and training", gate: "The client signs off the delivery" },
    { key: "support", label: "Operation and support", gate: "" },
  ],
  MONTHLY: [
    { key: "plan", label: "Month plan", gate: "The client approves the plan" },
    { key: "produce", label: "Content production", gate: "The content is ready for review" },
    { key: "review", label: "Client review", gate: "The client approves" },
    { key: "publish", label: "Publishing", gate: "All of the month's content is published" },
    {
      key: "report",
      label: "Report and results",
      gate: "The report reaches the client, and next month's plan starts",
    },
  ],
};

export const PROJECT_TRACK_LABEL: Readonly<Record<ProjectTrack, string>> = {
  SYSTEM: "System project",
  MONTHLY: "Monthly service",
};

export const PROJECT_STATUS_LABEL: Readonly<Record<ProjectStatus, string>> = {
  RUNNING: "Running",
  WAITING_START: "Waiting to start",
  WAITING_CLIENT: "Waiting on the client",
  PAUSED: "Paused",
  DONE: "Done",
};

export const PROJECT_HEALTH_LABEL: Readonly<Record<ProjectHealth, string>> = {
  GOOD: "Good",
  ATTENTION: "Needs attention",
  AT_RISK: "At risk",
};

/** Whether `stage` is one of the track's stages. */
export function isProjectStage(track: ProjectTrack, stage: string): boolean {
  return PROJECT_STAGES[track].some((candidate) => candidate.key === stage);
}

/**
 * The stage after `stage`: the next one, the first again for a monthly service at its last, and
 * null for a system project in support (it has nowhere further to go).
 */
export function nextProjectStage(track: ProjectTrack, stage: string): ProjectStage | null {
  const stages = PROJECT_STAGES[track];
  const index = stages.findIndex((candidate) => candidate.key === stage);
  if (index === -1) return stages[0]!;
  if (index + 1 < stages.length) return stages[index + 1]!;
  return track === "MONTHLY" ? stages[0]! : null;
}

export const ProjectDto = z.object({
  id: Id,
  /** The short number the team says out loud ("P-7"). */
  number: z.int().positive(),
  name: z.string(),
  track: ProjectTrack,
  /** A key of PROJECT_STAGES[track]. */
  stage: z.string(),
  status: ProjectStatus,
  health: ProjectHealth,
  /** The ENMO client it is for, when it is one; else `clientName` names the prospect. */
  client: NamedRef.nullable(),
  /** A prospect's name, for a project whose client isn't in ENMO yet; "" when `client` is set. */
  clientName: z.string(),
  /** Who is responsible for moving it on. */
  owner: NamedRef.nullable(),
  nextStep: z.string(),
  /** Calendar days (YYYY-MM-DD), with no time or time zone. */
  nextDate: IsoDate.nullable(),
  dueDate: IsoDate.nullable(),
  startDate: IsoDate.nullable(),
  contactName: z.string(),
  contactPhone: z.string(),
  contactEmail: z.string(),
  description: z.string(),
  /** Its tasks on the team's board that aren't done, and all of them. */
  openTaskCount: z.int().nonnegative(),
  taskCount: z.int().nonnegative(),
  createdBy: NamedRef.nullable(),
  archivedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type ProjectDto = z.infer<typeof ProjectDto>;

/** GET /v1/projects: every project that isn't deleted, newest first. */
export const ProjectListResponse = listResponse(ProjectDto);
export type ProjectListResponse = z.infer<typeof ProjectListResponse>;

const Name = z
  .string()
  .trim()
  .min(1, "Give the project a name")
  .max(PROJECT_NAME_MAX_LENGTH, `Keep the name under ${PROJECT_NAME_MAX_LENGTH} characters`);
const Text = z.string().trim().max(PROJECT_TEXT_MAX_LENGTH);
const Email = z
  .string()
  .trim()
  .max(254)
  .refine((value) => value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), "Check the e-mail");

/**
 * POST /v1/projects → ProjectDto. A name and a track; the client is an ENMO client (`clientId`)
 * or a prospect's name (`clientName`). It starts at the track's first stage unless told.
 */
export const CreateProjectRequest = z.object({
  name: Name,
  track: ProjectTrack.default("SYSTEM"),
  stage: z.string().optional(),
  clientId: Id.nullable().default(null),
  clientName: Text.default(""),
  ownerId: Id.nullable().default(null),
  status: ProjectStatus.default("WAITING_START"),
  health: ProjectHealth.default("GOOD"),
  nextStep: Text.default(""),
  nextDate: IsoDate.nullable().default(null),
  dueDate: IsoDate.nullable().default(null),
  startDate: IsoDate.nullable().default(null),
  contactName: Text.default(""),
  contactPhone: Text.default(""),
  contactEmail: Email.default(""),
  description: z.string().trim().max(PROJECT_DESCRIPTION_MAX_LENGTH).default(""),
});
export type CreateProjectRequest = z.infer<typeof CreateProjectRequest>;
export type CreateProjectInput = z.input<typeof CreateProjectRequest>;

/**
 * PATCH /v1/projects/:id → ProjectDto. Any subset. Changing the track starts it at that track's
 * first stage unless a stage of it comes too. `archived` deletes it (or brings it back), which only
 * its author or a manager may do.
 */
export const UpdateProjectRequest = z
  .object({
    name: Name,
    track: ProjectTrack,
    stage: z.string(),
    clientId: Id.nullable(),
    clientName: Text,
    ownerId: Id.nullable(),
    status: ProjectStatus,
    health: ProjectHealth,
    nextStep: Text,
    nextDate: IsoDate.nullable(),
    dueDate: IsoDate.nullable(),
    startDate: IsoDate.nullable(),
    contactName: Text,
    contactPhone: Text,
    contactEmail: Email,
    description: z.string().trim().max(PROJECT_DESCRIPTION_MAX_LENGTH),
    archived: z.boolean(),
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: "Change at least one field",
  });
export type UpdateProjectRequest = z.infer<typeof UpdateProjectRequest>;

/* ── History ── */

export const ProjectNoteKind = z.enum([
  "note",
  "created",
  "stage",
  "status",
  "health",
  "owner",
  "client",
  "track",
]);
export type ProjectNoteKind = z.infer<typeof ProjectNoteKind>;

/** A change as stored: before and after (stage keys, enum codes, or names at the time). */
export const ProjectChange = z.object({
  from: z.string().nullable(),
  to: z.string().nullable(),
});
export type ProjectChange = z.infer<typeof ProjectChange>;

export const ProjectNoteDto = z.object({
  id: Id,
  kind: ProjectNoteKind,
  actor: NamedRef.nullable(),
  /** A note's words; "" for a change. */
  text: z.string(),
  change: ProjectChange.nullable(),
  createdAt: IsoDateTime,
});
export type ProjectNoteDto = z.infer<typeof ProjectNoteDto>;

/** GET /v1/projects/:id/notes: newest first. */
export const ProjectNoteListResponse = listResponse(ProjectNoteDto);
export type ProjectNoteListResponse = z.infer<typeof ProjectNoteListResponse>;

/** POST /v1/projects/:id/notes → ProjectNoteDto: a meeting's outcome, an agreement, a note. */
export const CreateProjectNoteRequest = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write the note first")
    .max(PROJECT_NOTE_MAX_LENGTH, `Keep it under ${PROJECT_NOTE_MAX_LENGTH} characters`),
});
export type CreateProjectNoteRequest = z.infer<typeof CreateProjectNoteRequest>;
