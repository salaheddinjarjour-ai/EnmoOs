"use client";

import { rich, richPlural, t } from "@/i18n";
import {
  ProjectTrack,
  type ClientListItem,
  type ProjectDto,
  type ProjectHealth,
  type ProjectStatus,
} from "@enmo/shared";
import { PROJECT_HEALTH_LABEL, PROJECT_TRACK_LABEL } from "@/i18n/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { localDay } from "@/components/tasks/tasks-model";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { UserText } from "@/components/ui/UserText";
import { useClients } from "@/hooks/useClients";
import { useCreateProject, useProjects, useUpdateProject } from "@/hooks/useProjects";
import { useTeamDirectory } from "@/hooks/useTeam";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { commaList } from "@/lib/comma-list";
import { ProjectPanel } from "./ProjectPanel";
import {
  PROJECT_VIEWS,
  byNextDate,
  clientGroups,
  clientOf,
  columnsOf,
  filterProjects,
  nextDateLabel,
  stageLabel,
  statusOf,
  summaryOf,
  type ProjectView,
} from "./projects-model";

/*
 * Projects: what ENMO is doing for each client, stage by stage. Two boards (system projects and
 * monthly services), every project by its next date, and the projects by client. The view, the
 * search and "My projects" live in the address; a project opens in its panel (?p=).
 */

const STATUS_TONE: Readonly<Record<ProjectStatus, BadgeTone>> = {
  RUNNING: "positive",
  WAITING_START: "muted",
  WAITING_CLIENT: "warning",
  PAUSED: "negative",
  DONE: "positive",
};

/** The project's status in its stage's own words; an end without the work going ahead is muted. */
function StatusBadge({ project }: { project: ProjectDto }) {
  const { label, lost } = statusOf(project);
  return <Badge tone={lost ? "muted" : STATUS_TONE[project.status]}>{label}</Badge>;
}

const HEALTH_DOT: Readonly<Record<ProjectHealth, string>> = {
  GOOD: "bg-enmo",
  ATTENTION: "bg-amber-400",
  AT_RISK: "bg-red-500",
};

export function ProjectsScreen() {
  const { user: me } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const projects = useProjects();
  const team = useTeamDirectory();
  const clients = useClients();
  const update = useUpdateProject();
  const [creating, setCreating] = useState(false);
  const [deleted, setDeleted] = useState<ProjectDto | null>(null);

  const viewParam = params.get("view");
  const view: ProjectView = PROJECT_VIEWS.some((v) => v.id === viewParam)
    ? (viewParam as ProjectView)
    : "system";
  const search = params.get("q") ?? "";
  const mine = params.get("mine") === "1";
  const openId = params.get("p");

  const setParams = (next: Record<string, string | null>) => {
    const query = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) {
      if (value) query.set(key, value);
      else query.delete(key);
    }
    const qs = query.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const today = localDay();
  const all = projects.data ?? [];
  const shown = filterProjects(all, { search, mine }, me.id);
  const summary = summaryOf(shown, today);
  const open = all.find((project) => project.id === openId) ?? null;
  const clientList = (clients.data ?? []).map(({ id, name }) => ({ id, name }));
  const counts: Record<ProjectView, number> = {
    system: shown.filter((p) => p.track === "SYSTEM").length,
    monthly: shown.filter((p) => p.track === "MONTHLY").length,
    list: shown.length,
    clients: new Set(shown.map(clientOf)).size,
  };

  const undoDelete = () => {
    if (!deleted) return;
    update.mutate(
      { id: deleted.id, archived: false },
      {
        onSuccess: () => {
          toast.success(t("P-{number} is back", { number: deleted.number }));
          setDeleted(null);
        },
        onError: (error) => toast.error(t("It couldn't come back"), errorMessage(error)),
      },
    );
  };

  return (
    <>
      <PageHeader
        title={t("Projects")}
        description={t(
          "What we're doing for each client, from the first offer to support, or month by month.",
        )}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            {t("+ New project")}
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div
          role="tablist"
          aria-label={t("Views##tabs")}
          className="chip-row gap-1 border-b border-line"
        >
          {PROJECT_VIEWS.map((option) => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={view === option.id}
              onClick={() => setParams({ view: option.id === "system" ? null : option.id })}
              className={cx(
                "-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors duration-200 pointer-coarse:min-h-11",
                view === option.id
                  ? "border-enmo font-medium text-paper"
                  : "border-transparent text-steel hover:text-paper",
              )}
            >
              {option.label}
              <span className="ms-1.5 font-mono text-[11px] text-steel">{counts[option.id]}</span>
            </button>
          ))}
        </div>
        <span className="flex-1 max-sm:hidden" />
        <Button
          variant={mine ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={mine}
          onClick={() => setParams({ mine: mine ? null : "1" })}
          className="max-sm:order-1 max-sm:h-11 max-sm:border max-sm:border-line-strong"
        >
          {t("My projects")}
        </Button>
        <Input
          label={t("Search projects")}
          labelHidden
          type="search"
          value={search}
          onChange={(e) => setParams({ q: e.target.value || null })}
          placeholder={t("Search a project or client")}
          className="w-60 max-sm:flex-1"
        />
      </div>

      {deleted ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-2.5 text-sm"
        >
          <span className="text-paper">
            {rich("Deleted P-{number} “{deleted}”.", {
              number: deleted.number,
              deleted: <UserText>{deleted.name}</UserText>,
            })}
          </span>
          <span className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={undoDelete} disabled={update.isPending}>
              {t("Undo")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setDeleted(null)}>
              {t("Dismiss")}
            </Button>
          </span>
        </div>
      ) : null}

      {projects.isPending ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-60 rounded-2xl" />
          ))}
        </div>
      ) : projects.isError ? (
        <FormAlert>{errorMessage(projects.error)}</FormAlert>
      ) : all.length === 0 ? (
        <EmptyState
          title={t("No projects yet")}
          description={t(
            "Add the first one: a system you're building for a client, or a monthly service.",
          )}
          action={
            <Button variant="primary" onClick={() => setCreating(true)}>
              {t("+ Add the first project")}
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-4 chip-row gap-2 text-sm whitespace-nowrap">
            <Chip>
              {richPlural(
                summary.active,
                { one: "<b>{count}</b> active", other: "<b>{count}</b> active" },
                { b: strong() },
              )}
            </Chip>
            <Chip>
              {richPlural(
                summary.soon,
                {
                  one: "<b>{count}</b> next steps in the next two weeks",
                  other: "<b>{count}</b> next steps in the next two weeks",
                },
                { b: strong() },
              )}
            </Chip>
            <Chip>
              {richPlural(
                summary.late,
                { one: "<b>{count}</b> late", other: "<b>{count}</b> late" },
                { b: strong(summary.late > 0) },
              )}
            </Chip>
          </div>

          {(search || mine) && shown.length === 0 ? (
            <p className="text-sm text-steel">{t("No projects match.")}</p>
          ) : view === "system" || view === "monthly" ? (
            <Board
              projects={shown}
              track={view === "system" ? "SYSTEM" : "MONTHLY"}
              today={today}
              onOpen={(id) => setParams({ p: id })}
            />
          ) : view === "list" ? (
            <Table projects={shown} today={today} onOpen={(id) => setParams({ p: id })} />
          ) : (
            <ByClient projects={shown} onOpen={(id) => setParams({ p: id })} />
          )}
        </>
      )}

      <ProjectPanel
        project={open}
        onClose={() => setParams({ p: null })}
        me={me}
        team={team.data ?? []}
        clients={clientList}
        onDeleted={(project) => setDeleted(project)}
      />

      <NewProject
        open={creating}
        onClose={() => setCreating(false)}
        track={view === "monthly" ? "MONTHLY" : "SYSTEM"}
        meId={me.id}
        clients={clientList}
        onCreated={(project) => {
          setCreating(false);
          setParams({
            p: project.id,
            view:
              project.track === "MONTHLY"
                ? "monthly"
                : view === "monthly"
                  ? null
                  : (params.get("view") ?? null),
          });
        }}
      />
    </>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-line bg-panel px-3 py-1 text-steel">
      {children}
    </span>
  );
}

/** The number in a chip's line: red when it counts something late. */
const strong = (late = false) =>
  function Strong(count: ReactNode) {
    return (
      <b className={cx("font-semibold text-paper tabular-nums", late && "text-red-400")}>{count}</b>
    );
  };

function ProjectCardButton({
  project,
  today,
  onOpen,
}: {
  project: ProjectDto;
  today: string;
  onOpen: () => void;
}) {
  const next = nextDateLabel(project, today);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-col gap-1.5 rounded-xl border border-line bg-panel p-3 text-start transition-colors duration-200 hover:border-line-strong"
    >
      <span className="text-sm leading-snug font-medium break-words text-paper">
        <UserText>{project.name}</UserText>
      </span>
      <span className="text-xs text-steel">
        <UserText>{clientOf(project) || t("No client yet")}</UserText>
      </span>
      {project.nextStep ? (
        <span className="text-xs leading-relaxed text-paper/85">
          <UserText>{project.nextStep}</UserText>
        </span>
      ) : null}
      <span className="mt-1 flex items-center gap-2 text-[11px] text-steel">
        <span
          aria-label={PROJECT_HEALTH_LABEL[project.health]}
          title={PROJECT_HEALTH_LABEL[project.health]}
          className={cx("size-2 flex-none rounded-full", HEALTH_DOT[project.health])}
        />
        {next ? (
          <span className={next.late ? "font-semibold text-red-400" : undefined}>{next.label}</span>
        ) : (
          <span>{t("No date")}</span>
        )}
        <span className="flex-1" />
        <StatusBadge project={project} />
      </span>
      {project.taskCount > 0 ? (
        <span className="text-[11px] text-steel">
          {t("{open} of {total} tasks open", {
            open: project.openTaskCount,
            total: project.taskCount,
          })}
        </span>
      ) : null}
    </button>
  );
}

function Board({
  projects,
  track,
  today,
  onOpen,
}: {
  projects: readonly ProjectDto[];
  track: ProjectTrack;
  today: string;
  onOpen: (id: string) => void;
}) {
  return (
    // A phone swipes from stage to stage, one at a time with the next one peeking in.
    <div className="grid auto-cols-[minmax(230px,1fr)] grid-flow-col gap-3 overflow-x-auto overscroll-x-contain pb-2 max-sm:-mx-4 max-sm:snap-x max-sm:snap-mandatory max-sm:scrollbar-none max-sm:auto-cols-[84%] max-sm:items-start max-sm:px-4 max-sm:[&>section]:snap-center">
      {columnsOf(projects, track).map(({ stage, index, projects: list }) => (
        <section
          key={stage.key}
          aria-label={commaList([stage.label, String(list.length)])}
          className="flex min-h-40 flex-col gap-2 rounded-2xl border border-line bg-raised/40 p-2.5"
        >
          <header className="flex items-center gap-2 px-1 pt-1">
            <span className="flex size-5 flex-none items-center justify-center rounded-full border border-line text-[11px] text-steel">
              {index + 1}
            </span>
            <h2 className="text-sm font-semibold text-paper">{stage.label}</h2>
            <span className="ms-auto font-mono text-xs text-steel">{list.length}</span>
          </header>
          {stage.gate ? (
            <p className="px-1 text-[11px] leading-relaxed text-steel">
              {t("Moves on when: {gate}", { gate: stage.gate })}
            </p>
          ) : null}
          {list.length === 0 ? (
            <p className="py-4 text-center text-xs text-steel">{t("Empty")}</p>
          ) : (
            list.map((project) => (
              <ProjectCardButton
                key={project.id}
                project={project}
                today={today}
                onOpen={() => onOpen(project.id)}
              />
            ))
          )}
        </section>
      ))}
    </div>
  );
}

function Table({
  projects,
  today,
  onOpen,
}: {
  projects: readonly ProjectDto[];
  today: string;
  onOpen: (id: string) => void;
}) {
  const rows = [...projects].sort(byNextDate);
  return (
    <>
      {/* Seven columns don't fit a phone: the same projects in the same order, as cards. */}
      <ul className="flex flex-col gap-2.5 md:hidden">
        {rows.map((project) => (
          <li key={project.id}>
            <ProjectCardButton project={project} today={today} onOpen={() => onOpen(project.id)} />
          </li>
        ))}
      </ul>
      <div className="overflow-x-auto rounded-2xl border border-line bg-panel max-md:hidden">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="text-start text-xs text-steel">
              {[
                t("Project"),
                t("Kind"),
                t("Stage"),
                t("Status"),
                t("Next step"),
                t("Date"),
                t("Delivery"),
              ].map((h) => (
                <th
                  key={h}
                  scope="col"
                  className="border-b border-line px-4 py-2.5 text-start font-medium"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((project) => {
              const next = nextDateLabel(project, today);
              return (
                <tr key={project.id} className="border-b border-line last:border-0 hover:bg-raised">
                  <td className="px-4 py-3 align-top">
                    <button
                      type="button"
                      onClick={() => onOpen(project.id)}
                      className="text-start font-medium text-paper underline-offset-2 hover:underline"
                    >
                      <UserText>{project.name}</UserText>
                    </button>
                    <span className="block text-xs text-steel">
                      <UserText>{clientOf(project) || t("No client yet")}</UserText>
                    </span>
                  </td>
                  <td className="px-4 py-3 align-top text-steel">
                    {PROJECT_TRACK_LABEL[project.track]}
                  </td>
                  <td className="px-4 py-3 align-top">{stageLabel(project)}</td>
                  <td className="px-4 py-3 align-top">
                    <StatusBadge project={project} />
                  </td>
                  <td className="px-4 py-3 align-top">
                    {project.nextStep ? <UserText>{project.nextStep}</UserText> : "—"}
                  </td>
                  <td
                    className={cx(
                      "px-4 py-3 align-top whitespace-nowrap",
                      next?.late && "font-semibold text-red-400",
                    )}
                  >
                    {next?.label ?? "—"}
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    {project.dueDate ?? "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ByClient({
  projects,
  onOpen,
}: {
  projects: readonly ProjectDto[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {clientGroups(projects).map((group) => (
        <section
          key={group.name}
          aria-label={group.name}
          className="flex flex-col gap-3 rounded-2xl border border-line bg-panel p-4"
        >
          <h2 className="text-base font-semibold text-paper">
            <UserText>{group.name}</UserText>
          </h2>
          <div className="text-xs leading-relaxed text-steel">
            {group.contact ? (
              <>
                {group.contact.name ? (
                  <div>
                    <UserText>{group.contact.name}</UserText>
                  </div>
                ) : null}
                {group.contact.phone ? (
                  <div dir="ltr" className="text-end">
                    {group.contact.phone}
                  </div>
                ) : null}
                {group.contact.email ? (
                  <div dir="ltr" className="text-end">
                    {group.contact.email}
                  </div>
                ) : null}
              </>
            ) : (
              t("No contact on record")
            )}
          </div>
          <ul className="flex flex-col gap-1.5">
            {group.projects.map((project) => (
              <li key={project.id}>
                <button
                  type="button"
                  onClick={() => onOpen(project.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-start text-sm hover:border-line-strong"
                >
                  <span className="min-w-0 truncate text-paper">
                    <UserText>{project.name}</UserText>
                  </span>
                  <Badge tone={STATUS_TONE[project.status]}>{stageLabel(project)}</Badge>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function NewProject({
  open,
  onClose,
  track: startTrack,
  meId,
  clients,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  track: ProjectTrack;
  meId: string;
  clients: readonly Pick<ClientListItem, "id" | "name">[];
  onCreated: (project: ProjectDto) => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("New project")}
      description={t("A name and who it's for. The rest can wait.")}
    >
      {open ? (
        <NewProjectForm
          startTrack={startTrack}
          meId={meId}
          clients={clients}
          onClose={onClose}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}

function NewProjectForm({
  startTrack,
  meId,
  clients,
  onClose,
  onCreated,
}: {
  startTrack: ProjectTrack;
  meId: string;
  clients: readonly Pick<ClientListItem, "id" | "name">[];
  onClose: () => void;
  onCreated: (project: ProjectDto) => void;
}) {
  const create = useCreateProject();
  const [name, setName] = useState("");
  const [track, setTrack] = useState<ProjectTrack>(startTrack);
  const [clientId, setClientId] = useState("");
  const [clientName, setClientName] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    create.mutate(
      {
        name: name.trim(),
        track,
        clientId: clientId || null,
        clientName: clientId ? "" : clientName.trim(),
        ownerId: meId,
      },
      { onSuccess: onCreated },
    );
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Input
        label={t("Project name")}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t("e.g. Ordering system for Barada")}
        // The one field it needs.
        autoFocus
        required
      />
      <Select
        label={t("Kind")}
        value={track}
        options={ProjectTrack.options.map((t) => ({ value: t, label: PROJECT_TRACK_LABEL[t] }))}
        onChange={(e) => setTrack(e.target.value as ProjectTrack)}
      />
      <Select
        label={t("Client")}
        value={clientId}
        options={[
          { value: "", label: t("Not in ENMO yet (a prospect)") },
          ...clients.map((c) => ({ value: c.id, label: c.name })),
        ]}
        onChange={(e) => setClientId(e.target.value)}
      />
      {clientId ? null : (
        <Input
          label={t("Prospect's name")}
          value={clientName}
          onChange={(e) => setClientName(e.target.value)}
          placeholder={t("Who it's for")}
          hint={t("Link it to the ENMO client once they're added")}
        />
      )}
      {create.isError ? <FormAlert>{errorMessage(create.error)}</FormAlert> : null}
      <DialogActions>
        <Button type="button" variant="secondary" onClick={onClose}>
          {t("Cancel")}
        </Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || create.isPending}>
          {create.isPending ? t("Adding…") : t("Add project")}
        </Button>
      </DialogActions>
    </form>
  );
}
