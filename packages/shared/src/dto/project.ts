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

/**
 * A status a project can have in one stage: the list changes with the stage, so offering the
 * client a price and building the system don't share the same choices. Each one counts as one of
 * the five ProjectStatus values, which the boards, Home, and late and soon go by.
 */
export interface ProjectStageStatus {
  /** "<stage>.<name>": unique across every stage of both tracks. */
  key: string;
  label: string;
  status: ProjectStatus;
  /** Ended without the work going ahead (an offer turned down, a cancelled project). */
  lost?: true;
}

export interface ProjectStage {
  key: string;
  label: string;
  /** What has to be true to move on from it; "" for the last stage of a system project. */
  gate: string;
  /**
   * Its statuses, in the order they usually come. The first is where the stage starts: a project
   * moved into the stage gets it. Every stage has one of each ProjectStatus.
   */
  statuses: readonly ProjectStageStatus[];
}

const option = (
  stage: string,
  name: string,
  label: string,
  status: ProjectStatus,
): ProjectStageStatus => ({ key: `${stage}.${name}`, label, status });
const notStarted = (stage: string) =>
  option(stage, "not-started", "Not started yet", "WAITING_START");
const onHold = (stage: string) => option(stage, "on-hold", "On hold", "PAUSED");
const ended = (stage: string, label: string): ProjectStageStatus => ({
  ...option(stage, "lost", label, "DONE"),
  lost: true,
});

/** Each track's stages, in order. A monthly service goes back to its first stage every month. */
export const PROJECT_STAGES: Readonly<Record<ProjectTrack, readonly ProjectStage[]>> = {
  SYSTEM: [
    {
      key: "offer",
      label: "Offer and contact",
      gate: "The client accepts the offer",
      statuses: [
        option("offer", "new", "New lead, not contacted yet", "WAITING_START"),
        option("offer", "contact", "In contact with the client", "RUNNING"),
        option("offer", "meeting", "Meeting booked", "RUNNING"),
        option("offer", "preparing", "Preparing the offer", "RUNNING"),
        option("offer", "sent", "Offer sent, waiting for an answer", "WAITING_CLIENT"),
        option("offer", "negotiating", "Negotiating the offer", "RUNNING"),
        onHold("offer"),
        ended("offer", "Not going ahead"),
      ],
    },
    {
      key: "agree",
      label: "Agreement and signing",
      gate: "The contract is signed and the start date is set",
      statuses: [
        notStarted("agree"),
        option("agree", "drafting", "Preparing the contract", "RUNNING"),
        option("agree", "sent", "Contract sent for signing", "WAITING_CLIENT"),
        option("agree", "changes", "Changing the contract for the client", "RUNNING"),
        option("agree", "payment", "Waiting for the first payment", "WAITING_CLIENT"),
        onHold("agree"),
        ended("agree", "Not signed"),
      ],
    },
    {
      key: "discover",
      label: "Analysis and requirements",
      gate: "The client approves the requirements",
      statuses: [
        notStarted("discover"),
        option("discover", "gathering", "Gathering the requirements", "RUNNING"),
        option("discover", "material", "Waiting for information from the client", "WAITING_CLIENT"),
        option("discover", "writing", "Writing the requirements", "RUNNING"),
        option("discover", "approval", "Requirements sent for approval", "WAITING_CLIENT"),
        onHold("discover"),
        ended("discover", "Project cancelled"),
      ],
    },
    {
      key: "build",
      label: "Development",
      gate: "A trial version is ready",
      statuses: [
        notStarted("build"),
        option("build", "design", "Designing", "RUNNING"),
        option("build", "developing", "In development", "RUNNING"),
        option(
          "build",
          "client",
          "Waiting for content or access from the client",
          "WAITING_CLIENT",
        ),
        option("build", "testing", "Testing it ourselves", "RUNNING"),
        onHold("build"),
        ended("build", "Project cancelled"),
      ],
    },
    {
      key: "trial",
      label: "Trial and changes",
      gate: "The client approves the final version",
      statuses: [
        notStarted("trial"),
        option("trial", "trying", "The client is trying it", "WAITING_CLIENT"),
        option("trial", "changes", "Making the client's changes", "RUNNING"),
        option("trial", "approval", "Waiting for the final approval", "WAITING_CLIENT"),
        onHold("trial"),
        ended("trial", "Project cancelled"),
      ],
    },
    {
      key: "deliver",
      label: "Delivery and training",
      gate: "The client signs off the delivery",
      statuses: [
        notStarted("deliver"),
        option("deliver", "preparing", "Preparing the delivery", "RUNNING"),
        option("deliver", "training", "Training the client's team", "RUNNING"),
        option("deliver", "sign-off", "Waiting for the client to sign off", "WAITING_CLIENT"),
        option("deliver", "payment", "Waiting for the last payment", "WAITING_CLIENT"),
        onHold("deliver"),
        ended("deliver", "Project cancelled"),
      ],
    },
    {
      key: "support",
      label: "Operation and support",
      gate: "",
      statuses: [
        notStarted("support"),
        option("support", "running", "Running smoothly", "RUNNING"),
        option("support", "request", "Working on a support request", "RUNNING"),
        option("support", "client", "Waiting on the client", "WAITING_CLIENT"),
        onHold("support"),
        option("support", "ended", "Support ended", "DONE"),
      ],
    },
  ],
  MONTHLY: [
    {
      key: "plan",
      label: "Month plan",
      gate: "The client approves the plan",
      statuses: [
        notStarted("plan"),
        option("plan", "writing", "Writing the plan", "RUNNING"),
        option("plan", "sent", "Plan sent for approval", "WAITING_CLIENT"),
        option("plan", "changes", "Changing the plan", "RUNNING"),
        onHold("plan"),
        option("plan", "ended", "Service ended", "DONE"),
      ],
    },
    {
      key: "produce",
      label: "Content production",
      gate: "The content is ready for review",
      statuses: [
        notStarted("produce"),
        option("produce", "shooting", "Shooting", "RUNNING"),
        option("produce", "editing", "Designing and editing", "RUNNING"),
        option("produce", "writing", "Writing the captions", "RUNNING"),
        option("produce", "material", "Waiting for material from the client", "WAITING_CLIENT"),
        onHold("produce"),
        option("produce", "ended", "Service ended", "DONE"),
      ],
    },
    {
      key: "review",
      label: "Client review",
      gate: "The client approves",
      statuses: [
        notStarted("review"),
        option("review", "sent", "Sent to the client", "WAITING_CLIENT"),
        option("review", "changes", "Making the client's changes", "RUNNING"),
        onHold("review"),
        option("review", "ended", "Service ended", "DONE"),
      ],
    },
    {
      key: "publish",
      label: "Publishing",
      gate: "All of the month's content is published",
      statuses: [
        notStarted("publish"),
        option("publish", "scheduling", "Scheduling the posts", "RUNNING"),
        option("publish", "publishing", "Posts going out", "RUNNING"),
        option("publish", "client", "Waiting on the client", "WAITING_CLIENT"),
        onHold("publish"),
        option("publish", "ended", "Service ended", "DONE"),
      ],
    },
    {
      key: "report",
      label: "Report and results",
      gate: "The report reaches the client, and next month's plan starts",
      statuses: [
        notStarted("report"),
        option("report", "writing", "Writing the report", "RUNNING"),
        option("report", "sent", "Report sent", "WAITING_CLIENT"),
        option("report", "meeting", "Going over the results with the client", "RUNNING"),
        onHold("report"),
        option("report", "ended", "Service ended", "DONE"),
      ],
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

/** The statuses of a track's stage; none for a stage the track doesn't have. */
export function projectStageStatuses(
  track: ProjectTrack,
  stage: string,
): readonly ProjectStageStatus[] {
  return PROJECT_STAGES[track].find((candidate) => candidate.key === stage)?.statuses ?? [];
}

/**
 * The status a project shows in its stage: the one chosen, while it is the stage's own and still
 * says what `status` says. Null otherwise: a project from before stages had their own statuses,
 * or one changed through `status` alone, shows its general status until someone picks one. No
 * guess: "Done" in the middle of a project isn't "Project cancelled".
 */
export function projectStageStatus(
  track: ProjectTrack,
  stage: string,
  stored: string | null,
  status: ProjectStatus,
): ProjectStageStatus | null {
  const found = projectStageStatuses(track, stage).find((candidate) => candidate.key === stored);
  return found?.status === status ? found : null;
}

/** A stage status by its key, in whichever stage it is (for history written in other stages). */
export function findProjectStageStatus(key: string): ProjectStageStatus | null {
  for (const stages of Object.values(PROJECT_STAGES)) {
    for (const stage of stages) {
      const found = stage.statuses.find((candidate) => candidate.key === key);
      if (found) return found;
    }
  }
  return null;
}

export const ProjectDto = z.object({
  id: Id,
  /** The short number the team says out loud ("P-7"). */
  number: z.int().positive(),
  name: z.string(),
  track: ProjectTrack,
  /** A key of PROJECT_STAGES[track]. */
  stage: z.string(),
  /** What it counts as on the boards and Home; follows `stageStatus`. */
  status: ProjectStatus,
  /** A key of its stage's `statuses`: what is happening in the stage. */
  stageStatus: z.string().nullable(),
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
  /** A status of its stage, which sets `status`. Without one: the stage's first, if of that kind. */
  stageStatus: z.string().optional(),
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
 * first stage unless a stage of it comes too. A new stage starts at its first status unless a
 * status comes too. `archived` deletes it (or brings it back), which only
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
    /** A status of the (new) stage; sets `status` too. */
    stageStatus: z.string(),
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

/**
 * A change as stored: before and after (stage keys, stage status keys or, before those, enum
 * codes, or names at the time).
 */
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
