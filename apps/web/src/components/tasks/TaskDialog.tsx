"use client";

import {
  TEAM_TASK_DESCRIPTION_MAX_LENGTH,
  TEAM_TASK_PRIORITIES,
  TEAM_TASK_PRIORITY_LABEL,
  TEAM_TASK_STATUS_LABEL,
  TEAM_TASK_STATUSES,
  TEAM_TASK_TITLE_MAX_LENGTH,
  type ClientDto,
  type TeamMember,
  type TeamTaskCardDto,
  type TeamTaskPriority,
  type TeamTaskStatus,
  type UpdateTeamTaskRequest,
} from "@enmo/shared";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, DialogActions } from "@/components/ui/Dialog";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { RelativeTime } from "@/components/ui/time";
import {
  useCommentOnTeamTask,
  useCreateTeamTask,
  useTeamTaskActivity,
  useUpdateTeamTask,
} from "@/hooks/useTeamTasks";
import { errorMessage } from "@/lib/api";
import { Avatar } from "./TaskCard";
import { activitySentence, localDay } from "./tasks-model";

/*
 * One task's window: everything about it in one place. Adding a task asks for a title and,
 * optionally, the rest; an existing task saves its fields together with Save, moves column with
 * Status at once, and shows its history with a comment box under it.
 */

export interface TaskDraft {
  title: string;
  description: string;
  status: TeamTaskStatus;
  priority: TeamTaskPriority | "";
  dueDate: string;
  assigneeId: string;
  clientId: string;
}

export function draftOf(task: TeamTaskCardDto): TaskDraft {
  return {
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority ?? "",
    dueDate: task.dueDate ?? "",
    assigneeId: task.assignee?.id ?? "",
    clientId: task.client?.id ?? "",
  };
}

export const EMPTY_DRAFT: TaskDraft = {
  title: "",
  description: "",
  status: "TODO",
  priority: "",
  dueDate: "",
  assigneeId: "",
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
  if (draft.assigneeId !== before.assigneeId) changes.assigneeId = draft.assigneeId || null;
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
}

export function TaskDialog(props: TaskDialogProps) {
  const { open, onClose, task } = props;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={task ? `#${task.number}` : "New task"}
      description={task ? undefined : "Give it a title. Everything else can wait."}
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
    .filter((member) => member.isActive || member.id === draft.assigneeId)
    .sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : a.name.localeCompare(b.name)));
  const assigneeOptions = [
    { value: "", label: "Unassigned" },
    ...teammates.map((member) => ({
      value: member.id,
      label: member.id === me.id ? `${member.name} (me)` : member.name,
    })),
  ];
  const clientOptions = [
    { value: "", label: "No client" },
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
          assigneeId: draft.assigneeId || null,
          clientId: draft.clientId || null,
        },
        { onSuccess: onClose },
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
          label="Title"
          value={draft.title}
          maxLength={TEAM_TASK_TITLE_MAX_LENGTH}
          onChange={(event) => set("title", event.target.value)}
          placeholder="e.g. Send Barada the November report"
          // A new task's title is the one field it needs.
          autoFocus={!task}
          required
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Assigned to"
            value={draft.assigneeId}
            options={assigneeOptions}
            onChange={(event) => set("assigneeId", event.target.value)}
          />
          <Select
            label="Status"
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
            hint={task ? "Changes at once" : undefined}
          />
          <Select
            label="Priority"
            value={draft.priority}
            options={[
              { value: "", label: "No priority" },
              ...TEAM_TASK_PRIORITIES.map((priority) => ({
                value: priority,
                label: TEAM_TASK_PRIORITY_LABEL[priority],
              })),
            ]}
            onChange={(event) => set("priority", event.target.value as TeamTaskPriority | "")}
          />
          <div className="flex flex-col gap-1.5">
            <Input
              label="Due date"
              type="date"
              value={draft.dueDate}
              onChange={(event) => set("dueDate", event.target.value)}
            />
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Today", value: today },
                { label: "Tomorrow", value: addDays(today, 1) },
                { label: "In a week", value: addDays(today, 7) },
              ].map((choice) => (
                <button
                  key={choice.label}
                  type="button"
                  onClick={() => set("dueDate", choice.value)}
                  aria-pressed={draft.dueDate === choice.value}
                  className="rounded-full border border-line px-2.5 py-0.5 text-[11px] text-steel transition-colors duration-200 hover:border-line-strong hover:text-paper aria-pressed:border-enmo/50 aria-pressed:text-enmo"
                >
                  {choice.label}
                </button>
              ))}
              {draft.dueDate ? (
                <button
                  type="button"
                  onClick={() => set("dueDate", "")}
                  className="rounded-full px-2 py-0.5 text-[11px] text-steel hover:text-paper"
                >
                  Clear
                </button>
              ) : null}
            </div>
          </div>
          <Select
            label="Client"
            value={draft.clientId}
            options={clientOptions}
            onChange={(event) => set("clientId", event.target.value)}
            hint="Optional: which client this is for"
            className="sm:col-span-2"
          />
        </div>

        <Textarea
          label="Details"
          value={draft.description}
          maxLength={TEAM_TASK_DESCRIPTION_MAX_LENGTH}
          rows={4}
          onChange={(event) => set("description", event.target.value)}
          placeholder="Links, steps, anything the person doing it should know"
        />

        {error ? <FormAlert>{errorMessage(error)}</FormAlert> : null}

        <DialogActions className="justify-between">
          {task ? (
            <span className="text-xs text-steel">
              Added by {task.createdBy?.name ?? "a former teammate"} ·{" "}
              <RelativeTime iso={task.createdAt} />
            </span>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-2">
            {mayDelete ? (
              <Button type="button" variant="ghost" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            ) : null}
            <Button type="button" variant="secondary" onClick={onClose}>
              {task && !changed ? "Close" : "Cancel"}
            </Button>
            {task ? (
              <Button
                type="submit"
                variant="primary"
                disabled={!changed || titleMissing || pending}
              >
                {update.isPending ? "Saving…" : "Save changes"}
              </Button>
            ) : (
              <Button type="submit" variant="primary" disabled={titleMissing || pending}>
                {create.isPending ? "Adding…" : "Add task"}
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
      title={`Delete #${task.number}?`}
      description={`“${task.title}” comes off the board. You can bring it back from the message that follows.`}
      confirmLabel="Delete task"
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
    <section aria-label="Comments and history" className="mt-6 border-t border-line pt-5">
      <h3 className="mb-3 text-sm font-semibold text-paper">Comments and history</h3>
      {activity.isPending ? (
        <p className="text-xs text-steel">Loading…</p>
      ) : activity.isError ? (
        <FormAlert>{errorMessage(activity.error)}</FormAlert>
      ) : (
        <ol className="flex flex-col gap-3">
          {activity.data.map((entry) => (
            <li key={entry.id} className="flex gap-2.5">
              <Avatar name={entry.actor?.name ?? "?"} className="mt-0.5" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-steel">
                  <span className="font-medium text-paper">
                    {entry.actor?.id === me.id ? "You" : (entry.actor?.name ?? "A former teammate")}
                  </span>{" "}
                  {activitySentence(entry)} · <RelativeTime iso={entry.createdAt} />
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
          label="Add a comment"
          labelHidden
          value={text}
          rows={2}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send(event);
          }}
          placeholder="Write a comment… (Ctrl+Enter to send)"
        />
        {comment.isError ? <FormAlert>{errorMessage(comment.error)}</FormAlert> : null}
        <div className="flex justify-end">
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            disabled={!text.trim() || comment.isPending}
          >
            {comment.isPending ? "Sending…" : "Comment"}
          </Button>
        </div>
      </form>
    </section>
  );
}
