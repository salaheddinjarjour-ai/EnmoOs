"use client";

import { rich, t, tPlural } from "@/i18n";
import {
  TEAM_TASK_DONE_DAYS_DEFAULT,
  TEAM_TASK_DONE_DAYS_MAX,
  type TeamTaskCardDto,
  type TeamTaskStatus,
} from "@enmo/shared";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/EmptyState";
import { FormAlert } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useClients } from "@/hooks/useClients";
import { useTeamDirectory } from "@/hooks/useTeam";
import {
  useCreateTeamTask,
  useMoveTeamTask,
  useTeamTasks,
  useUpdateTeamTask,
} from "@/hooks/useTeamTasks";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { TaskBoard } from "./TaskBoard";
import { TaskDialog, type TaskDraft } from "./TaskDialog";
import {
  filterTasks,
  assigneesOf,
  isAssignedTo,
  isFiltered,
  localDay,
  NO_FILTERS,
  openTasksFor,
  TASK_VIEWS,
  type TaskFilters,
  type TaskView,
} from "./tasks-model";

/*
 * The Tasks screen: the team's own board of who does what, by when. The filters live in the
 * address (?view=mine&person=…&client=…&q=…), so "my tasks" can be bookmarked and shared, and
 * ?task=… opens one task (the link a WhatsApp message carries).
 */

function filtersFrom(params: URLSearchParams): TaskFilters {
  const view = params.get("view");
  return {
    view: TASK_VIEWS.some((option) => option.id === view) ? (view as TaskView) : "everyone",
    assigneeId: params.get("person"),
    clientId: params.get("client"),
    search: params.get("q") ?? "",
  };
}

type Editing =
  | { task: TeamTaskCardDto; justAdded?: boolean }
  | { task: null; initial: Partial<TaskDraft> }
  | null;

export function TasksScreen() {
  const { user: me } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = filtersFrom(params);
  const toast = useToast();

  const [doneDays, setDoneDays] = useState(TEAM_TASK_DONE_DAYS_DEFAULT);
  const board = useTeamTasks(doneDays);
  const team = useTeamDirectory();
  const clients = useClients();
  const create = useCreateTeamTask();
  const move = useMoveTeamTask(doneDays);
  const update = useUpdateTeamTask();
  const [editing, setEditing] = useState<Editing>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [deleted, setDeleted] = useState<TeamTaskCardDto | null>(null);

  const setFilters = (next: Partial<TaskFilters>) => {
    const merged = { ...filters, ...next };
    const query = new URLSearchParams();
    if (merged.view !== "everyone") query.set("view", merged.view);
    if (merged.assigneeId) query.set("person", merged.assigneeId);
    if (merged.clientId) query.set("client", merged.clientId);
    if (merged.search) query.set("q", merged.search);
    const search = query.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };

  const tasks = board.data?.items;
  const shown = tasks ? filterTasks(tasks, filters, me.id) : [];
  // ?task=… opens that task, until the window is closed or another one is opened.
  const linkedId = params.get("task");
  const linked = linkedId ? (tasks?.find((task) => task.id === linkedId) ?? null) : null;
  const open: Editing = editing ?? (linked ? { task: linked } : null);
  const closeTask = () => {
    setEditing(null);
    if (linkedId) setFilters({});
  };
  const today = localDay();
  const mine = tasks ? openTasksFor(tasks, me.id) : 0;

  /** A task added here starts with what the board is showing: the person, the client. */
  const startingValues = (status: TeamTaskStatus): Partial<TaskDraft> => ({
    status,
    assigneeIds:
      filters.view === "mine"
        ? [me.id]
        : filters.assigneeId && filters.assigneeId !== "none"
          ? [filters.assigneeId]
          : [],
    clientId: filters.clientId ?? "",
  });

  const quickAdd = async (status: TeamTaskStatus, title: string) => {
    const start = startingValues(status);
    try {
      await create.mutateAsync({
        title,
        status,
        assigneeIds: start.assigneeIds ?? [],
        clientId: start.clientId || null,
      });
    } catch (error) {
      toast.error(t("The task wasn't added"), errorMessage(error));
    }
  };

  const moveTask = (task: TeamTaskCardDto, status: TeamTaskStatus, beforeId: string | null) =>
    move.mutate(
      { id: task.id, status, beforeId },
      {
        onError: (error) => toast.error(`#${task.number} didn't move`, errorMessage(error)),
        onSuccess: () => {
          if (status === "DONE" && task.status !== "DONE") toast.success(`#${task.number} done`);
        },
      },
    );

  const undoDelete = () => {
    if (!deleted) return;
    update.mutate(
      { id: deleted.id, archived: false },
      {
        onSuccess: () => {
          toast.success(`#${deleted.number} is back`);
          setDeleted(null);
        },
        onError: (error) => toast.error(t("It couldn't come back"), errorMessage(error)),
      },
    );
  };

  const people = (team.data ?? []).filter((member) => member.isActive);
  const clientList = (clients.data ?? []).map(({ id, name }) => ({ id, name }));
  const filtered = isFiltered(filters);
  const narrowing = [filters.assigneeId, filters.clientId].filter(Boolean).length;
  const counts: Record<TaskView, number> = {
    everyone: tasks?.length ?? 0,
    mine: tasks?.filter((task) => isAssignedTo(task, me.id)).length ?? 0,
    created: tasks?.filter((task) => task.createdBy?.id === me.id).length ?? 0,
  };

  return (
    <>
      <PageHeader
        title={t("Tasks")}
        description={
          <>
            {mine > 0
              ? tPlural(mine, {
                  one: "You have {count} open task.",
                  other: "You have {count} open tasks.",
                })
              : t("Who's doing what, by when.")}
            <span className="max-md:hidden">
              {" "}
              {t("Drag a card to move it, or click it to see everything.")}
            </span>
          </>
        }
        actions={
          <Button
            variant="primary"
            onClick={() => setEditing({ task: null, initial: startingValues("TODO") })}
          >
            {t("+ New task")}
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 md:mb-5">
        <div
          role="group"
          aria-label={t("Whose tasks")}
          className="flex max-w-full scrollbar-none overflow-x-auto rounded-full border border-line p-1 max-sm:w-full"
        >
          {TASK_VIEWS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filters.view === option.id}
              onClick={() => setFilters({ view: option.id })}
              className={cx(
                "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full px-2.5 text-[13px] whitespace-nowrap transition-colors duration-200 max-sm:grow sm:gap-1.5 sm:px-3 sm:text-sm pointer-coarse:h-10",
                filters.view === option.id
                  ? "bg-raised font-medium text-paper"
                  : "text-steel hover:text-paper",
              )}
            >
              {option.label}
              <span className="font-mono text-[11px] text-steel">{counts[option.id]}</span>
            </button>
          ))}
        </div>
        <div className="contents max-sm:flex max-sm:w-full max-sm:gap-2">
          <Input
            label={t("Search tasks")}
            labelHidden
            type="search"
            value={filters.search}
            onChange={(event) => setFilters({ search: event.target.value })}
            placeholder={t("Search tasks or #number")}
            className="sm:order-2 w-56 max-sm:flex-1"
          />
          {/* The two lists are rarely needed on a phone: one button keeps them a tap away. */}
          <Button
            aria-expanded={filtersOpen}
            aria-controls="task-filters"
            onClick={() => setFiltersOpen((open) => !open)}
            className="sm:hidden"
          >
            {rich("Filter{detail}", {
              detail:
                narrowing > 0 ? (
                  <span className="inline-flex size-5 items-center justify-center rounded-full bg-enmo text-xs font-semibold text-on-enmo tabular-nums">
                    {narrowing}
                  </span>
                ) : null,
            })}
          </Button>
        </div>
        <div
          id="task-filters"
          className={cx(
            "contents max-sm:w-full max-sm:grid-cols-2 max-sm:gap-2",
            filtersOpen ? "max-sm:grid" : "max-sm:hidden",
          )}
        >
          <Select
            label={t("Person")}
            labelHidden
            value={filters.assigneeId ?? ""}
            onChange={(event) => setFilters({ assigneeId: event.target.value || null })}
            options={[
              { value: "", label: t("Anyone") },
              { value: "none", label: t("Unassigned") },
              ...people.map((member) => ({
                value: member.id,
                label:
                  member.id === me.id ? t("{member} (me)", { member: member.name }) : member.name,
              })),
            ]}
            className="w-44 max-sm:w-full"
          />
          <Select
            label={t("Client")}
            labelHidden
            value={filters.clientId ?? ""}
            onChange={(event) => setFilters({ clientId: event.target.value || null })}
            options={[
              { value: "", label: t("All clients") },
              ...clientList.map((client) => ({ value: client.id, label: client.name })),
            ]}
            className="w-44 max-sm:w-full"
          />
        </div>
        {filtered ? (
          <Button variant="ghost" size="sm" onClick={() => setFilters(NO_FILTERS)}>
            {t("Clear filters")}
          </Button>
        ) : null}
      </div>

      {deleted ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-2.5 text-sm"
        >
          <span className="text-paper">
            {rich("Deleted #{number} “{deleted}”.", {
              number: deleted.number,
              deleted: <UserText>{deleted.title}</UserText>,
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

      {board.isPending ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-72 rounded-2xl" />
          ))}
        </div>
      ) : board.isError ? (
        <FormAlert>{errorMessage(board.error)}</FormAlert>
      ) : tasks && tasks.length === 0 ? (
        <EmptyState
          title={t("No tasks yet")}
          description={t(
            "Add what needs doing and give it to a teammate. Everyone sees the same board.",
          )}
          action={
            <Button
              variant="primary"
              onClick={() => setEditing({ task: null, initial: startingValues("TODO") })}
            >
              {t("+ Add the first task")}
            </Button>
          }
        />
      ) : (
        <>
          {filtered && shown.length === 0 ? (
            <p className="mb-4 text-sm text-steel">
              {t("No tasks match these filters.")}{" "}
              <button
                type="button"
                className="text-enmo underline-offset-2 hover:underline"
                onClick={() => setFilters(NO_FILTERS)}
              >
                {t("Show every task")}
              </button>
            </p>
          ) : null}
          <TaskBoard
            tasks={shown}
            today={today}
            onOpen={(task) => setEditing({ task })}
            onMove={moveTask}
            onQuickAdd={quickAdd}
            doneFooter={
              board.data.olderDoneCount > 0 && doneDays < TEAM_TASK_DONE_DAYS_MAX ? (
                <button
                  type="button"
                  onClick={() => setDoneDays(TEAM_TASK_DONE_DAYS_MAX)}
                  className="text-start text-xs text-steel underline-offset-2 hover:text-paper hover:underline"
                >
                  {rich("Showing the last {doneDays} days. Show {olderDoneCount} older", {
                    doneDays,
                    olderDoneCount: board.data.olderDoneCount,
                  })}
                </button>
              ) : null
            }
          />
        </>
      )}

      <TaskDialog
        open={open !== null}
        onClose={closeTask}
        task={open?.task ? (tasks?.find((task) => task.id === open.task.id) ?? open.task) : null}
        initial={open && open.task === null ? open.initial : undefined}
        justAdded={open?.task ? open.justAdded === true : false}
        me={me}
        team={team.data ?? []}
        clients={clientList}
        onMove={(task, status) => moveTask(task, status, null)}
        onDeleted={(task) => setDeleted(task)}
        onCreated={(task) =>
          // Given to someone else: stay open on it, so it can be sent to them on WhatsApp.
          assigneesOf(task).some((person) => person.id !== me.id)
            ? setEditing({ task, justAdded: true })
            : closeTask()
        }
      />
    </>
  );
}
