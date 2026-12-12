"use client";

import { rich, t } from "@/i18n";
import {
  ProjectHealth,
  ProjectTrack,
  TEAM_TASK_DONE_DAYS_DEFAULT,
  type ClientListItem,
  type ProjectDto,
  type TeamMember,
  type UpdateProjectRequest,
} from "@enmo/shared";
import {
  PROJECT_HEALTH_LABEL,
  PROJECT_STAGES,
  PROJECT_STATUS_LABEL,
  PROJECT_TRACK_LABEL,
  nextProjectStage,
  projectStageStatus,
  projectStageStatuses,
} from "@/i18n/shared";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { Avatar } from "@/components/tasks/TaskCard";
import { taskHref } from "@/components/tasks/task-lists";
import { assigneesOf, dueInfo, localDay, namesOf } from "@/components/tasks/tasks-model";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { cx } from "@/components/ui/cx";
import { Dialog } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { UserText } from "@/components/ui/UserText";
import { RelativeTime } from "@/components/ui/time";
import {
  useAddProjectNote,
  useAddProjectTask,
  useProjectNotes,
  useUpdateProject,
} from "@/hooks/useProjects";
import { useMoveTeamTask, useTeamTasks } from "@/hooks/useTeamTasks";
import { WhatsAppLink } from "@/components/whatsapp/WhatsAppLink";
import { errorMessage } from "@/lib/api";
import { appOrigin, projectMessage } from "@/lib/whatsapp";
import { clientOf, noteSentence } from "./projects-model";

/*
 * One project's window: its stage with the way to the next one, where it stands, its tasks on the
 * team's board, who it is for, and its notes and history. Every field saves when it changes, as
 * the team's tracking sheet did; "Saved" says so, and a refused change says why.
 */

export interface ProjectPanelProps {
  project: ProjectDto | null;
  onClose: () => void;
  me: { id: string; role: string };
  team: readonly TeamMember[];
  clients: readonly Pick<ClientListItem, "id" | "name">[];
  onDeleted: (project: ProjectDto) => void;
}

export function ProjectPanel(props: ProjectPanelProps) {
  const { project, onClose } = props;
  return (
    <Dialog
      open={project !== null}
      onClose={onClose}
      title={project ? `P-${project.number}` : t("Project")}
      size="lg"
    >
      {project ? <PanelBody key={project.id} {...props} project={project} /> : null}
    </Dialog>
  );
}

function PanelBody({
  project,
  onClose,
  me,
  team,
  clients,
  onDeleted,
}: ProjectPanelProps & { project: ProjectDto }) {
  const update = useUpdateProject();
  const [saved, setSaved] = useState<"saved" | "error" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const save = (patch: UpdateProjectRequest) =>
    update.mutate(
      { id: project.id, ...patch },
      { onSuccess: () => setSaved("saved"), onError: () => setSaved("error") },
    );

  const stages = PROJECT_STAGES[project.track];
  const index = stages.findIndex((stage) => stage.key === project.stage);
  const current = stages[index] ?? stages[0]!;
  const next = nextProjectStage(project.track, project.stage);
  const chosenStatus = projectStageStatus(
    project.track,
    project.stage,
    project.stageStatus,
    project.status,
  );
  const mayDelete = me.role !== "EDITOR" || project.createdBy?.id === me.id;
  const people = team.filter((member) => member.isActive || member.id === project.owner?.id);

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-col gap-1">
        <SaveOnBlur
          label={t("Project name")}
          labelHidden
          value={project.name}
          onSave={(name) => name && save({ name })}
          inputClassName="text-lg font-semibold"
        />
        <p className="px-1 text-xs text-steel">
          <UserText>{clientOf(project) || t("No client yet")}</UserText> ·{" "}
          {PROJECT_TRACK_LABEL[project.track]}
        </p>
      </div>

      <Section title={t("Stage")}>
        <ol className="flex flex-wrap gap-1.5" aria-label={t("Stages")}>
          {stages.map((stage, i) => (
            <li key={stage.key}>
              <button
                type="button"
                onClick={() => stage.key !== project.stage && save({ stage: stage.key })}
                aria-current={i === index ? "step" : undefined}
                className={cx(
                  "rounded-full border px-3 py-1 text-xs transition-colors duration-200",
                  i === index
                    ? "border-paper bg-paper font-semibold text-void"
                    : i < index
                      ? "border-line bg-raised text-paper"
                      : "border-line text-steel hover:text-paper",
                )}
              >
                {stage.label}
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {next ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => save({ stage: next.key })}
              disabled={update.isPending}
            >
              {t("Move to “{stage}”", { stage: next.label })}
            </Button>
          ) : null}
          {current.gate ? (
            <span className="text-xs text-steel">
              {t("Moves on when: {gate}", { gate: current.gate })}
            </span>
          ) : null}
        </div>
      </Section>

      <Section title={t("Where it stands")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* The stage's own statuses: making an offer and building a system aren't alike. A
              project from before them shows its general status until someone picks one. */}
          <Select
            label={t("Status")}
            value={chosenStatus?.key ?? ""}
            options={[
              ...(chosenStatus ? [] : [{ value: "", label: PROJECT_STATUS_LABEL[project.status] }]),
              ...projectStageStatuses(project.track, project.stage).map((status) => ({
                value: status.key,
                label: status.label,
              })),
            ]}
            onChange={(e) => e.target.value && save({ stageStatus: e.target.value })}
          />
          <Select
            label={t("Health##project")}
            value={project.health}
            options={ProjectHealth.options.map((h) => ({
              value: h,
              label: PROJECT_HEALTH_LABEL[h],
            }))}
            onChange={(e) => save({ health: e.target.value as ProjectHealth })}
          />
          <Select
            label={t("Owner")}
            value={project.owner?.id ?? ""}
            options={[
              { value: "", label: t("No owner") },
              ...people.map((m) => ({
                value: m.id,
                label: m.id === me.id ? t("{name} (me)", { name: m.name }) : m.name,
              })),
            ]}
            onChange={(e) => save({ ownerId: e.target.value || null })}
          />
          <SaveOnBlur
            label={t("Next step")}
            value={project.nextStep}
            onSave={(nextStep) => save({ nextStep })}
          />
          <DateField
            label={t("Next step date")}
            value={project.nextDate}
            onSave={(nextDate) => save({ nextDate })}
          />
          <DateField
            label={t("Delivery date")}
            value={project.dueDate}
            onSave={(dueDate) => save({ dueDate })}
          />
        </div>
        {project.owner && project.owner.id !== me.id ? (
          <div className="mt-3">
            <WhatsAppLink
              phone={team.find((member) => member.id === project.owner?.id)?.phone}
              name={project.owner.name}
              text={projectMessage(project, project.owner, appOrigin())}
            >
              {rich("Send to {owner} on WhatsApp", { owner: project.owner.name })}
            </WhatsAppLink>
          </div>
        ) : null}
      </Section>

      <Tasks project={project} me={me} />

      <Section title={t("Project and client")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("ENMO client")}
            value={project.client?.id ?? ""}
            options={[
              { value: "", label: t("Not in ENMO yet (a prospect)") },
              ...clients.map((c) => ({ value: c.id, label: c.name })),
            ]}
            onChange={(e) => save({ clientId: e.target.value || null })}
          />
          {project.client ? null : (
            <SaveOnBlur
              label={t("Prospect's name")}
              value={project.clientName}
              onSave={(clientName) => save({ clientName })}
            />
          )}
          <Select
            label={t("Kind")}
            value={project.track}
            options={ProjectTrack.options.map((t) => ({ value: t, label: PROJECT_TRACK_LABEL[t] }))}
            onChange={(e) => save({ track: e.target.value as ProjectTrack })}
            hint={t("Changing it starts the project at that kind's first stage")}
          />
          <DateField
            label={t("Start date")}
            value={project.startDate}
            onSave={(startDate) => save({ startDate })}
          />
          <SaveOnBlur
            label={t("Contact person")}
            value={project.contactName}
            onSave={(contactName) => save({ contactName })}
          />
          <SaveOnBlur
            label={t("Phone")}
            type="tel"
            dir="ltr"
            value={project.contactPhone}
            onSave={(contactPhone) => save({ contactPhone })}
          />
          <SaveOnBlur
            label={t("E-mail")}
            type="email"
            dir="ltr"
            value={project.contactEmail}
            onSave={(contactEmail) => save({ contactEmail })}
          />
          <SaveOnBlur
            label={t("Description")}
            multiline
            value={project.description}
            onSave={(description) => save({ description })}
            className="sm:col-span-2"
          />
        </div>
      </Section>

      <Notes project={project} me={me} />

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p aria-live="polite" className="text-xs">
          {saved === "saved" ? (
            <span className="text-enmo">{t("Saved")}</span>
          ) : saved === "error" ? (
            <span className="text-red-300">
              {t("Not saved: {reason}", { reason: errorMessage(update.error) })}
            </span>
          ) : (
            <span className="text-steel">
              {rich("Added by {createdBy} · {time}", {
                createdBy: project.createdBy?.name ?? t("a former teammate"),
                time: <RelativeTime iso={project.createdAt} />,
              })}
            </span>
          )}
        </p>
        <div className="flex gap-2">
          {mayDelete ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
              {t("Delete project")}
            </Button>
          ) : null}
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t("Close")}
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          // Wait on the request itself: the list drops the project on success, which closes this
          // panel before a mutate() callback could run, and the Undo bar would never appear.
          void update.mutateAsync({ id: project.id, archived: true }).then(
            () => {
              setConfirmDelete(false);
              onDeleted(project);
              onClose();
            },
            () => undefined, // the dialog shows the error
          );
        }}
        title={t("Delete P-{number}?", { number: project.number })}
        description={t(
          "“{project}” comes off the boards. Its tasks stay on the team's board. You can bring it back from the message that follows.",
          { project: project.name },
        )}
        confirmLabel={t("Delete project")}
        tone="danger"
        pending={update.isPending}
        error={update.isError ? errorMessage(update.error) : null}
      />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-3 text-xs font-medium tracking-wide text-steel">{title}</h3>
      {children}
    </section>
  );
}

/** A text field that saves when the person leaves it, if it changed. */
function SaveOnBlur({
  label,
  labelHidden,
  value,
  onSave,
  multiline,
  type,
  dir,
  className,
  inputClassName,
}: {
  label: string;
  labelHidden?: boolean;
  value: string;
  onSave: (value: string) => void;
  multiline?: boolean;
  type?: string;
  dir?: "ltr";
  className?: string;
  inputClassName?: string;
}) {
  const [text, setText] = useState(value);
  // A teammate's change arriving over realtime replaces what the field shows.
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(value);
  }
  const commit = () => {
    const trimmed = text.trim();
    if (trimmed !== value) onSave(trimmed);
  };
  return multiline ? (
    <Textarea
      label={label}
      labelHidden={labelHidden}
      value={text}
      rows={3}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      className={className}
    />
  ) : (
    <Input
      label={label}
      labelHidden={labelHidden}
      value={text}
      type={type}
      dir={dir}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className={className}
      inputClassName={inputClassName}
    />
  );
}

function DateField({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string | null;
  onSave: (value: string | null) => void;
}) {
  return (
    <Input
      label={label}
      type="date"
      value={value ?? ""}
      onChange={(e) => onSave(e.target.value || null)}
    />
  );
}

/* ── Tasks ── */

function Tasks({ project, me }: { project: ProjectDto; me: { id: string } }) {
  const board = useTeamTasks(TEAM_TASK_DONE_DAYS_DEFAULT);
  const move = useMoveTeamTask(TEAM_TASK_DONE_DAYS_DEFAULT);
  const add = useAddProjectTask();
  const [title, setTitle] = useState("");
  const today = localDay();
  const tasks = (board.data?.items ?? [])
    .filter((task) => task.project?.id === project.id)
    .sort(
      (a, b) => Number(a.status === "DONE") - Number(b.status === "DONE") || a.number - b.number,
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    add.mutate(
      { projectId: project.id, title: trimmed, assigneeIds: [project.owner?.id ?? me.id] },
      { onSuccess: () => setTitle("") },
    );
  };

  return (
    <Section title={t("Tasks")}>
      {board.isPending ? (
        <p className="text-xs text-steel">{t("Loading…")}</p>
      ) : tasks.length === 0 ? (
        <p className="text-sm text-steel">
          {t("No tasks yet. They also show on the Tasks board.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {tasks.map((task) => {
            const done = task.status === "DONE";
            const due = task.dueDate ? dueInfo(task.dueDate, task.status, today) : null;
            return (
              <li
                key={task.id}
                className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-raised"
              >
                <input
                  type="checkbox"
                  checked={done}
                  aria-label={
                    done
                      ? t("Reopen: {task}", { task: task.title })
                      : t("Mark done: {task}", { task: task.title })
                  }
                  onChange={() =>
                    move.mutate({ id: task.id, status: done ? "TODO" : "DONE", beforeId: null })
                  }
                  className="size-4 accent-[var(--color-enmo)]"
                />
                <Link
                  href={taskHref(task)}
                  title={t("Open it on the Tasks board")}
                  className={cx(
                    "min-w-0 flex-1 text-sm break-words hover:underline",
                    done ? "text-steel line-through" : "text-paper",
                  )}
                >
                  <UserText>{task.title}</UserText>
                </Link>
                {due ? (
                  <Badge tone={due.tone === "overdue" ? "negative" : "muted"}>{due.label}</Badge>
                ) : null}
                {assigneesOf(task).length > 0 ? (
                  <span title={namesOf(assigneesOf(task))} className="flex -space-x-1.5">
                    {assigneesOf(task)
                      .slice(0, 3)
                      .map((person) => (
                        <Avatar key={person.id} name={person.name} className="ring-2 ring-panel" />
                      ))}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <Input
          label={t("New task for this project")}
          labelHidden
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("Add a task (it goes to the owner)")}
          className="flex-1"
        />
        <Button
          type="submit"
          size="md"
          variant="secondary"
          disabled={!title.trim() || add.isPending}
        >
          {t("Add")}
        </Button>
      </form>
      {add.isError ? <FormAlert className="mt-2">{errorMessage(add.error)}</FormAlert> : null}
    </Section>
  );
}

/* ── Notes and history ── */

function Notes({ project, me }: { project: ProjectDto; me: { id: string } }) {
  const notes = useProjectNotes(project.id);
  const add = useAddProjectNote();
  const [text, setText] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    add.mutate({ id: project.id, text: trimmed }, { onSuccess: () => setText("") });
  };
  return (
    <Section title={t("Notes and history")}>
      <form onSubmit={submit} className="flex flex-col gap-2">
        <Textarea
          label={t("Add a note")}
          labelHidden
          value={text}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e);
          }}
          placeholder={t("A meeting's outcome, an agreement with the client, anything to remember")}
        />
        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={!text.trim() || add.isPending}
          >
            {add.isPending ? t("Adding…") : t("Add note")}
          </Button>
        </div>
      </form>
      {add.isError ? <FormAlert className="mt-2">{errorMessage(add.error)}</FormAlert> : null}
      {notes.isPending ? (
        <p className="mt-3 text-xs text-steel">{t("Loading…")}</p>
      ) : notes.isError ? (
        <FormAlert className="mt-3">{errorMessage(notes.error)}</FormAlert>
      ) : (
        <ol className="mt-4 flex flex-col gap-3">
          {notes.data.map((note) => (
            <li
              key={note.id}
              className={cx(
                "border-s-2 ps-3",
                note.kind === "stage" ? "border-enmo" : "border-line",
              )}
            >
              <p className="text-xs text-steel">
                {rich("{person} {did}", {
                  person: (
                    <span className="font-medium text-paper">
                      {note.actor?.id === me.id
                        ? t("You")
                        : (note.actor?.name ?? t("A former teammate"))}
                    </span>
                  ),
                  did: noteSentence(note, project.track),
                })}{" "}
                · <RelativeTime iso={note.createdAt} />
              </p>
              {note.kind === "note" ? (
                <p className="mt-1 rounded-lg bg-raised px-3 py-2 text-sm whitespace-pre-wrap break-words text-paper">
                  <UserText>{note.text}</UserText>
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
