"use client";

import { rich, t } from "@/i18n";
import {
  TEAM_TASK_ASSIGNEES_MAX,
  TEAM_TASK_DESCRIPTION_MAX_LENGTH,
  TEAM_TASK_PRIORITIES,
  TEAM_TASK_STATUSES,
  TEAM_TASK_TITLE_MAX_LENGTH,
  type ClientDto,
  type TeamMember,
  type TeamTaskCardDto,
  type TeamTaskPriority,
  type TeamTaskStatus,
  type UpdateTeamTaskRequest,
} from "@enmo/shared";
import { TEAM_TASK_PRIORITY_LABEL, TEAM_TASK_STATUS_LABEL } from "@/i18n/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { cx } from "@/components/ui/cx";
import { RelativeTime } from "@/components/ui/time";
import { WhatsAppLink } from "@/components/whatsapp/WhatsAppLink";
import {
  useCommentOnTeamTask,
  useCreateTeamTask,
  useTeamTaskActivity,
  useUpdateTeamTask,
} from "@/hooks/useTeamTasks";
import { errorMessage } from "@/lib/api";
import { appOrigin, taskMessage } from "@/lib/whatsapp";
import { Avatar } from "./TaskCard";
import { activitySentence, assigneesOf, localDay, namesOf } from "./tasks-model";

/*
 * One task's window: everything about it in one place. Adding a task asks for a title and,
 * optionally, the rest; an existing task saves its fields together with Save, moves column with
 * Status at once, and shows its history with a comment box under it. A task can go to several
 * people, and each of them can be sent it on WhatsApp from here.
 */

export interface TaskDraft {
  title: string;
  description: string;
  status: TeamTaskStatus;
  priority: TeamTaskPriority | "";
  dueDate: string;
  /** Everyone it goes to, in order. */
  assigneeIds: string[];
  clientId: string;
}

export function draftOf(task: TeamTaskCardDto): TaskDraft {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority ?? "",
    dueDate: task.dueDate ?? "",
    assigneeIds: assigneesOf(task).map((person) => person.id),
    clientId: task.client?.id ?? "",
  };
}

export const EMPTY_DRAFT: TaskDraft = {
  title: "",
  description: "",
  status: "TODO",
  priority: "",
  dueDate: "",
  assigneeIds: [],
  clientId: "",
};

/** What Save sends: only the fields that changed (status moves separately). */
export function changesOf(task: TeamTaskCardDto, draft: TaskDraft): UpdateTeamTaskRequest {
  const before = draftOf(task);
  const changes: UpdateTeamTaskRequest = {};
  if (draft.title.trim() !== before.title) changes.title = draft.title.trim();
  if (draft.description.trim() !== before.description)
    changes.description = draft.description.trim();
  if (draft.priority !== before.priority) changes.priority = draft.priority || null;
  if (draft.dueDate !== before.dueDate) changes.dueDate = draft.dueDate || null;
  if (draft.assigneeIds.join() !== before.assigneeIds.join())
    changes.assigneeIds = draft.assigneeIds;
  if (draft.clientId !== before.clientId) changes.clientId = draft.clientId || null;
  return changes;
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export interface TaskDialogProps {
  open: boolean;
  onClose: () => void;
  /** The task to show; null adds a new one. */
  task: TeamTaskCardDto | null;
  /** A new task's starting values (the column it was added from, the person filtered on). */
  initial?: Partial<TaskDraft>;
  me: { id: string; name: string; role: string };
  team: readonly TeamMember[];
  clients: readonly Pick<ClientDto, "id" | "name">[];
  onMove: (task: TeamTaskCardDto, status: TeamTaskStatus) => void;
  onDeleted: (task: TeamTaskCardDto) => void;
  /**
   * A task was just added. Given, the screen may keep the window open on it (to send it on
   * WhatsApp); without it the window closes.
   */
  onCreated?: (task: TeamTaskCardDto) => void;
  /** The task was added a moment ago: say so, and offer to send it to its people on WhatsApp. */
  justAdded?: boolean;
}

export function TaskDialog(props: TaskDialogProps) {
  const { open, onClose, task } = props;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={task ? `#${task.number}` : t("New task")}
      description={task ? undefined : t("Give it a title. Everything else can wait.")}
      size="lg"
    >
      {open ? <TaskForm key={task?.id ?? "new"} {...props} /> : null}
    </Dialog>
  );
}

function TaskForm({
  onClose,
  task,
  initial,
  me,
  team,
  clients,
  onMove,
  onDeleted,
  onCreated,
  justAdded = false,
}: TaskDialogProps) {
  const [draft, setDraft] = useState<TaskDraft>(() =>
    task ? draftOf(task) : { ...EMPTY_DRAFT, ...initial },
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const create = useCreateTeamTask();
  const update = useUpdateTeamTask();
  const set = <K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const changes = task ? changesOf(task, draft) : null;
  const changed = changes !== null && Object.keys(changes).length > 0;
  const titleMissing = draft.title.trim() === "";
  const today = localDay();
  const mayDelete = task !== null && (me.role !== "EDITOR" || task.createdBy?.id === me.id);

  const teammates = team
    .filter((member) => member.isActive || draft.assigneeIds.includes(member.id))
    .sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : a.name.localeCompare(b.name)));
  const nameOf = (member: TeamMember) =>
    member.id === me.id ? t("{name} (me)", { name: member.name }) : member.name;
  const clientOptions = [
    { value: "", label: t("No client") },
    ...clients.map((client) => ({ value: client.id, label: client.name })),
  ];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (titleMissing) return;
    if (!task) {
      create.mutate(
        {
          title: draft.title.trim(),
          description: draft.description.trim(),
          status: draft.status,
          priority: draft.priority || null,
          dueDate: draft.dueDate || null,
          assigneeIds: draft.assigneeIds,
          clientId: draft.clientId || null,
        },
        { onSuccess: (created) => (onCreated ? onCreated(created) : onClose()) },
      );
      return;
    }
    if (changed) update.mutate({ id: task.id, ...changes }, { onSuccess: onClose });
  };

  const pending = create.isPending || update.isPending;
  const error = create.error ?? update.error;

  return (
    <>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <Input
          label={t("Title")}
          value={draft.title}
          maxLength={TEAM_TASK_TITLE_MAX_LENGTH}
          onChange={(event) => set("title", event.target.value)}
          placeholder={t("e.g. Send Barada the November report")}
          // A new task's title is the one field it needs.
          autoFocus={!task}
          required
        />

        {task && justAdded ? (
          <SendOnWhatsApp task={task} team={team} meId={me.id} justAdded />
        ) : null}

        <AssigneesField
          chosen={draft.assigneeIds}
          teammates={teammates}
          nameOf={nameOf}
          onChange={(ids) => set("assigneeIds", ids)}
        />

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:gap-4">
          <Select
            label={t("Status")}
            value={draft.status}
            options={TEAM_TASK_STATUSES.map((status) => ({
              value: status,
              label: TEAM_TASK_STATUS_LABEL[status],
            }))}
            onChange={(event) => {
              const status = event.target.value as TeamTaskStatus;
              set("status", status);
              if (task) onMove(task, status);
            }}
            hint={task ? t("Changes at once") : undefined}
          />
          <Select
            label={t("Priority")}
            value={draft.priority}
            options={[
              { value: "", label: t("No priority") },
              ...TEAM_TASK_PRIORITIES.map((priority) => ({
                value: priority,
                label: TEAM_TASK_PRIORITY_LABEL[priority],
              })),
            ]}
            onChange={(event) => set("priority", event.target.value as TeamTaskPriority | "")}
          />
          <div className="flex flex-col gap-1.5 max-sm:col-span-2">
            <Input
              label={t("Due date")}
              type="date"
              value={draft.dueDate}
              onChange={(event) => set("dueDate", event.target.value)}
            />
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: t("Today"), value: today },
                { label: t("Tomorrow"), value: addDays(today, 1) },
                { label: t("In a week"), value: addDays(today, 7) },
              ].map((choice) => (
                <button
                  key={choice.label}
                  type="button"
                  onClick={() => set("dueDate", choice.value)}
                  aria-pressed={draft.dueDate === choice.value}
                  className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-steel transition-colors duration-200 hover:border-line-strong hover:text-paper aria-pressed:border-enmo/50 aria-pressed:text-enmo pointer-coarse:min-h-9 pointer-coarse:px-3.5 pointer-coarse:text-[13px]"
                >
                  {choice.label}
                </button>
              ))}
              {draft.dueDate ? (
                <button
                  type="button"
                  onClick={() => set("dueDate", "")}
                  className="rounded-full px-2 py-0.5 text-[11px] text-steel hover:text-paper pointer-coarse:min-h-9 pointer-coarse:px-3 pointer-coarse:text-[13px]"
                >
                  {t("Clear")}
                </button>
              ) : null}
            </div>
          </div>
          <Select
            label={t("Client")}
            value={draft.clientId}
            options={clientOptions}
            onChange={(event) => set("clientId", event.target.value)}
            hint={t("Optional: which client this is for")}
            className="col-span-2"
          />
        </div>

        <Textarea
          label={t("Details")}
          value={draft.description}
          maxLength={TEAM_TASK_DESCRIPTION_MAX_LENGTH}
          rows={4}
          onChange={(event) => set("description", event.target.value)}
          placeholder={t("Links, steps, anything the person doing it should know")}
        />

        {task && !justAdded ? <SendOnWhatsApp task={task} team={team} meId={me.id} /> : null}

        {error ? <FormAlert>{errorMessage(error)}</FormAlert> : null}

        {/* The history follows the form, so on a phone the pinned row keeps its own space. */}
        <DialogActions className={cx("justify-between", task && "max-sm:mb-0!")}>
          {task ? (
            <span className="text-xs text-steel max-sm:hidden">
              {rich("Added by {createdBy} · {time}", {
                createdBy: task.createdBy?.name ?? t("a former teammate"),
                time: <RelativeTime iso={task.createdAt} />,
              })}
            </span>
          ) : (
            <span className="max-sm:hidden" />
          )}
          <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:flex-nowrap max-sm:[&>button]:flex-1">
            {mayDelete ? (
              <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                {t("Delete")}
              </Button>
            ) : null}
            <Button type="button" variant="secondary" onClick={onClose}>
              {task && !changed ? t("Close") : t("Cancel")}
            </Button>
            {task ? (
              <Button
                type="submit"
                variant="primary"
                disabled={!changed || titleMissing || pending}
              >
                {update.isPending ? t("Saving…") : t("Save changes")}
              </Button>
            ) : (
              <Button type="submit" variant="primary" disabled={titleMissing || pending}>
                {create.isPending ? t("Adding…") : t("Add task")}
              </Button>
            )}
          </div>
        </DialogActions>
      </form>

      {task ? <History taskId={task.id} me={me} /> : null}

      {task ? (
        <DeleteTask
          open={confirmDelete}
          task={task}
          onClose={() => setConfirmDelete(false)}
          onDeleted={() => {
            setConfirmDelete(false);
            onDeleted(task);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Who the task goes to: each person as a chip with a remove button, and a list to add another,
 * up to TEAM_TASK_ASSIGNEES_MAX. The first person is the one older screens show.
 */
function AssigneesField({
  chosen,
  teammates,
  nameOf,
  onChange,
}: {
  chosen: readonly string[];
  teammates: readonly TeamMember[];
  nameOf: (member: TeamMember) => string;
  onChange: (ids: string[]) => void;
}) {
  const people = chosen
    .map((id) => teammates.find((member) => member.id === id))
    .filter((member): member is TeamMember => member !== undefined);
  const others = teammates.filter((member) => member.isActive && !chosen.includes(member.id));
  const full = chosen.length >= TEAM_TASK_ASSIGNEES_MAX;
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-paper">{t("Assigned to")}</span>
      <div className="flex flex-wrap items-center gap-2">
        {people.length === 0 ? <span className="text-sm text-steel">{t("Nobody yet")}</span> : null}
        {people.map((person) => (
          <span
            key={person.id}
            className="flex items-center gap-1.5 rounded-full border border-line bg-raised py-0.5 ps-0.5 pe-1 text-[13px] text-paper"
          >
            <Avatar name={person.name} />
            <span dir="auto">{nameOf(person)}</span>
            <button
              type="button"
              onClick={() => onChange(chosen.filter((id) => id !== person.id))}
              aria-label={t("Take {person} off this task", { person: person.name })}
              className="flex size-6 items-center justify-center rounded-full text-steel transition-colors hover:bg-paper/[0.08] hover:text-paper pointer-coarse:size-9"
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="size-3"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.6}
                strokeLinecap="round"
              >
                <path d="m4 4 8 8M12 4l-8 8" />
              </svg>
            </button>
          </span>
        ))}
        {!full && others.length > 0 ? (
          <Select
            label={t("Add a person")}
            labelHidden
            value=""
            options={[
              {
                value: "",
                label: people.length === 0 ? t("Choose a person") : t("+ Add another person"),
              },
              ...others.map((member) => ({ value: member.id, label: nameOf(member) })),
            ]}
            onChange={(event) => {
              if (event.target.value) onChange([...chosen, event.target.value]);
            }}
            className="w-56 max-sm:w-full"
          />
        ) : null}
      </div>
      <span className="text-xs text-steel">
        {full
          ? t("{count} people is the most one task can have", { count: TEAM_TASK_ASSIGNEES_MAX })
          : t(
              "Give it to one person or several, for example someone to do it and someone to approve it",
            )}
      </span>
    </div>
  );
}

/**
 * One WhatsApp button per person the task is given to, each opening a chat with them and the task
 * typed in. Right after the task is added it leads the window, as the next thing to do.
 */
function SendOnWhatsApp({
  task,
  team,
  meId,
  justAdded = false,
}: {
  task: TeamTaskCardDto;
  team: readonly TeamMember[];
  /** The viewer: nobody sends themself a task. */
  meId: string;
  justAdded?: boolean;
}) {
  const people = assigneesOf(task).filter((person) => person.id !== meId);
  if (people.length === 0) return null;
  const phoneOf = (id: string) => team.find((member) => member.id === id)?.phone ?? "";
  return (
    <div
      role={justAdded ? "status" : undefined}
      className={
        justAdded
          ? "flex flex-col gap-2 rounded-xl border border-enmo/30 bg-enmo-soft px-4 py-3"
          : "flex flex-col gap-2"
      }
    >
      <span className="text-sm font-medium text-paper">
        {justAdded
          ? t("Added #{number}. Let {names} know on WhatsApp:", {
              number: task.number,
              names: namesOf(people),
            })
          : t("Send on WhatsApp")}
      </span>
      <div className="flex flex-wrap gap-2">
        {people.map((person) => (
          <WhatsAppLink
            key={person.id}
            phone={phoneOf(person.id)}
            name={person.name}
            text={taskMessage(task, person, appOrigin())}
          >
            {person.name}
          </WhatsAppLink>
        ))}
      </div>
    </div>
  );
}

function DeleteTask({
  open,
  task,
  onClose,
  onDeleted,
}: {
  open: boolean;
  task: TeamTaskCardDto;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const update = useUpdateTeamTask();
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      onConfirm={() => update.mutate({ id: task.id, archived: true }, { onSuccess: onDeleted })}
      title={t("Delete #{number}?", { number: task.number })}
      description={t(
        "“{task}” comes off the board. You can bring it back from the message that follows.",
        { task: task.title },
      )}
      confirmLabel={t("Delete task")}
      tone="danger"
      pending={update.isPending}
      error={update.isError ? errorMessage(update.error) : null}
    />
  );
}

function History({ taskId, me }: { taskId: string; me: { id: string; name: string } }) {
  const activity = useTeamTaskActivity(taskId);
  const comment = useCommentOnTeamTask();
  const [text, setText] = useState("");
  const send = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    comment.mutate({ id: taskId, text: trimmed }, { onSuccess: () => setText("") });
  };

  return (
    <section aria-label={t("Comments and history")} className="mt-6 border-t border-line pt-5">
      <h3 className="mb-3 text-sm font-semibold text-paper">{t("Comments and history")}</h3>
      {activity.isPending ? (
        <p className="text-xs text-steel">{t("Loading…")}</p>
      ) : activity.isError ? (
        <FormAlert>{errorMessage(activity.error)}</FormAlert>
      ) : (
        <ol className="flex flex-col gap-3">
          {activity.data.map((entry) => (
            <li key={entry.id} className="flex gap-2.5">
              <Avatar name={entry.actor?.name ?? "?"} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-steel">
                  {rich("{person} {did}", {
                    person: (
                      <span className="font-medium text-paper">
                        {entry.actor?.id === me.id
                          ? t("You")
                          : (entry.actor?.name ?? t("A former teammate"))}
                      </span>
                    ),
                    did: activitySentence(entry),
                  })}{" "}
                  · <RelativeTime iso={entry.createdAt} />
                </p>
                {entry.kind === "comment" ? (
                  <p
                    dir="auto"
                    className="mt-1 rounded-lg bg-raised px-3 py-2 text-sm whitespace-pre-wrap break-words text-paper"
                  >
                    {entry.text}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
      <form onSubmit={send} className="mt-4 flex flex-col gap-2">
        <Textarea
          label={t("Add a comment")}
          labelHidden
          value={text}
          rows={2}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send(event);
          }}
          placeholder={t("Write a comment…")}
        />
        {comment.isError ? <FormAlert>{errorMessage(comment.error)}</FormAlert> : null}
        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={!text.trim() || comment.isPending}
          >
            {comment.isPending ? t("Sending…") : t("Comment")}
          </Button>
        </div>
      </form>
    </section>
  );
}
