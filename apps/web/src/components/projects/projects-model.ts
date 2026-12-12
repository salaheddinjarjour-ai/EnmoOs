import { t } from "@/i18n";
import {
  PROJECT_SOON_DAYS,
  ProjectHealth,
  ProjectStatus,
  ProjectTrack,
  type ProjectDto,
  type ProjectNoteDto,
  type ProjectStage,
} from "@enmo/shared";
import {
  PROJECT_HEALTH_LABEL,
  PROJECT_STAGES,
  PROJECT_STATUS_LABEL,
  findProjectStageStatus,
  projectStageStatus,
} from "@/i18n/shared";
import { formatDay, localDay } from "@/components/tasks/tasks-model";

/*
 * The Projects screen's logic, kept apart from React: which projects a search and "mine" show,
 * the stage columns of a track, what is late or due soon, the summary line, the client groups,
 * and the sentence each line of a project's history says.
 */

export type ProjectView = "system" | "monthly" | "list" | "clients";

export const PROJECT_VIEWS: readonly { id: ProjectView; label: string }[] = [
  { id: "system", label: t("System projects") },
  { id: "monthly", label: t("Monthly services") },
  { id: "list", label: t("All projects") },
  { id: "clients", label: t("By client") },
];

/** The client it is for: the ENMO client's name, or the prospect's. */
export function clientOf(project: Pick<ProjectDto, "client" | "clientName">): string {
  return project.client?.name ?? project.clientName;
}

export function filterProjects(
  projects: readonly ProjectDto[],
  { search, mine }: { search: string; mine: boolean },
  meId: string,
): ProjectDto[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return projects.filter((project) => {
    if (mine && project.owner?.id !== meId) return false;
    if (words.length === 0) return true;
    const haystack = [`p-${project.number}`, project.name, clientOf(project), project.nextStep]
      .join(" ")
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

const active = (project: Pick<ProjectDto, "status">) => project.status !== "DONE";

/** Its next step's date is past and it isn't done. */
export function isLate(project: Pick<ProjectDto, "nextDate" | "status">, today: string): boolean {
  return active(project) && project.nextDate !== null && project.nextDate < today;
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Its next step falls between today and PROJECT_SOON_DAYS from now. */
export function isSoon(project: Pick<ProjectDto, "nextDate" | "status">, today: string): boolean {
  return (
    active(project) &&
    project.nextDate !== null &&
    project.nextDate >= today &&
    project.nextDate <= addDays(today, PROJECT_SOON_DAYS)
  );
}

export interface ProjectSummary {
  active: number;
  soon: number;
  late: number;
}

export function summaryOf(projects: readonly ProjectDto[], today: string): ProjectSummary {
  return {
    active: projects.filter(active).length,
    soon: projects.filter((project) => isSoon(project, today)).length,
    late: projects.filter((project) => isLate(project, today)).length,
  };
}

/** Soonest next step first; projects without one last, newest of those first. */
export function byNextDate(a: ProjectDto, b: ProjectDto): number {
  return (
    (a.nextDate ?? "9999-12-31").localeCompare(b.nextDate ?? "9999-12-31") ||
    b.createdAt.localeCompare(a.createdAt)
  );
}

export interface StageColumn {
  stage: ProjectStage;
  index: number;
  projects: ProjectDto[];
}

/** A track's stages as columns, each with its projects by next date. */
export function columnsOf(projects: readonly ProjectDto[], track: ProjectTrack): StageColumn[] {
  return PROJECT_STAGES[track].map((stage, index) => ({
    stage,
    index,
    projects: projects
      .filter((project) => project.track === track && project.stage === stage.key)
      .sort(byNextDate),
  }));
}

export function stageLabel(project: Pick<ProjectDto, "track" | "stage">): string {
  return PROJECT_STAGES[project.track].find((stage) => stage.key === project.stage)?.label ?? "—";
}

/**
 * What a project's status says: its stage's own, or one of the five for a stage without it.
 * `lost` is an end without the work going ahead (an offer turned down, a cancelled project).
 */
export function statusOf(project: Pick<ProjectDto, "track" | "stage" | "stageStatus" | "status">): {
  label: string;
  lost: boolean;
} {
  const own = projectStageStatus(project.track, project.stage, project.stageStatus, project.status);
  return { label: own?.label ?? PROJECT_STATUS_LABEL[project.status], lost: own?.lost === true };
}

export interface ClientGroup {
  name: string;
  contact: { name: string; phone: string; email: string } | null;
  projects: ProjectDto[];
}

/** Projects by the client they are for, clients by name; each with the first contact on record. */
export function clientGroups(projects: readonly ProjectDto[]): ClientGroup[] {
  const groups = new Map<string, ProjectDto[]>();
  for (const project of projects) {
    const name = clientOf(project) || t("No client");
    groups.set(name, [...(groups.get(name) ?? []), project]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, list]) => {
      const withContact = list.find((p) => p.contactName || p.contactPhone || p.contactEmail);
      return {
        name,
        contact: withContact
          ? {
              name: withContact.contactName,
              phone: withContact.contactPhone,
              email: withContact.contactEmail,
            }
          : null,
        projects: [...list].sort(byNextDate),
      };
    });
}

/** Projects the person owns that are late or due soon, most urgent first: Home's list. */
export function projectsNeedingMe(
  projects: readonly ProjectDto[],
  meId: string,
  today: string,
): ProjectDto[] {
  return projects
    .filter((p) => p.owner?.id === meId && (isLate(p, today) || isSoon(p, today)))
    .sort(byNextDate);
}

/** "12 Nov", plus whether it is late. */
export function nextDateLabel(
  project: Pick<ProjectDto, "nextDate" | "status">,
  today: string = localDay(),
): { label: string; late: boolean } | null {
  if (!project.nextDate) return null;
  const late = isLate(project, today);
  const day = formatDay(project.nextDate, today);
  return { label: late ? t("{day} · Late", { day }) : day, late };
}

/* ── History ── */

const valueOf = (note: ProjectNoteDto, value: string | null, track: ProjectTrack): string => {
  if (value === null) return "";
  switch (note.kind) {
    case "stage":
      return (
        [...PROJECT_STAGES.SYSTEM, ...PROJECT_STAGES.MONTHLY].find((stage) => stage.key === value)
          ?.label ??
        PROJECT_STAGES[track].find((stage) => stage.key === value)?.label ??
        value
      );
    case "status":
      // A stage's own status since they have them; one of the five before.
      return ProjectStatus.safeParse(value).success
        ? PROJECT_STATUS_LABEL[value as ProjectStatus]
        : (findProjectStageStatus(value)?.label ?? value);
    case "health":
      return ProjectHealth.safeParse(value).success
        ? PROJECT_HEALTH_LABEL[value as ProjectHealth]
        : value;
    case "track":
    case "note":
    case "created":
    case "owner":
    case "client":
      return value;
  }
};

/** What a change of a project's kind is called, by the kind it became. */
const MADE: Readonly<Record<ProjectTrack, string>> = {
  SYSTEM: t("made this a system project"),
  MONTHLY: t("made this a monthly service"),
};

/**
 * What one line of history says after the person's name: "moved this to Development". In Arabic it
 * names what was done instead, as in activitySentence (tasks-model).
 */
export function noteSentence(note: ProjectNoteDto, track: ProjectTrack = "SYSTEM"): string {
  const from = valueOf(note, note.change?.from ?? null, track);
  const to = valueOf(note, note.change?.to ?? null, track);
  switch (note.kind) {
    case "note":
      return t("wrote a note");
    case "created":
      return t("added this project");
    case "stage":
      return t("moved this from “{from}” to “{to}”", { from, to });
    case "status":
      return t("set the status to {to}", { to });
    case "health":
      return t("set the health to {to}", { to });
    case "owner":
      if (to) return t("made {to} the owner", { to });
      return from ? t("took {from} off this##project", { from }) : t("took the owner off this");
    case "client":
      return to ? t("set the client to {to}", { to }) : t("removed the client");
    case "track":
      return ProjectTrack.safeParse(to).success
        ? MADE[to as ProjectTrack]
        : t("changed the kind of project");
  }
}
