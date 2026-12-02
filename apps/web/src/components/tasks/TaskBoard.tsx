"use client";

import { rich, t, tPlural } from "@/i18n";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
  type ScreenReaderInstructions,
} from "@dnd-kit/core";
import type { TeamTaskCardDto, TeamTaskStatus } from "@enmo/shared";
import { TEAM_TASK_STATUS_HINT, TEAM_TASK_STATUS_LABEL } from "@/i18n/shared";
import { useState, type KeyboardEvent } from "react";
import { cx } from "@/components/ui/cx";
import { TaskCard } from "./TaskCard";
import { columnsOf } from "./tasks-model";

/*
 * The board: four columns, left to right. A card drags (a mouse after a few pixels so a click still
 * opens it, a finger after a short hold so a swipe still scrolls) into another column, or above
 * another card to change the order; a line shows where it will land. By keyboard, a task moves
 * through its Status in the task's window. Each column adds a task straight into itself: type a
 * title and press Enter.
 *
 * A phone shows one column at a time, chosen from a row of the four with their counts: four long
 * columns under each other would bury the last one. A task changes column there through its Status.
 */

const COLUMN_BAR: Readonly<Record<TeamTaskStatus, string>> = {
  TODO: "bg-red-500",
  IN_PROGRESS: "bg-amber-400",
  WAITING: "bg-sky-500",
  DONE: "bg-enmo",
};

/** What fits a quarter of a phone; the column itself keeps its full name. */
const SHORT_LABEL: Readonly<Record<TeamTaskStatus, string>> = {
  TODO: t("To do"),
  IN_PROGRESS: t("In progress"),
  WAITING: t("Approval"),
  DONE: t("Done"),
};

const COLUMN_PREFIX = "column:";
const CARD_PREFIX = "card:";

/** Where a drop lands: a column (at its bottom) or above a card. */
export function dropTargetOf(
  overId: string,
  tasks: readonly TeamTaskCardDto[],
): { status: TeamTaskStatus; beforeId: string | null } | null {
  if (overId.startsWith(COLUMN_PREFIX)) {
    return { status: overId.slice(COLUMN_PREFIX.length) as TeamTaskStatus, beforeId: null };
  }
  if (overId.startsWith(CARD_PREFIX)) {
    const target = tasks.find((task) => task.id === overId.slice(CARD_PREFIX.length));
    return target ? { status: target.status, beforeId: target.id } : null;
  }
  return null;
}

const SCREEN_READER_INSTRUCTIONS: ScreenReaderInstructions = {
  draggable: t(
    "Drag with a pointer to move this task. With a keyboard, open the task and change its status.",
  ),
};

export interface TaskBoardProps {
  tasks: readonly TeamTaskCardDto[];
  today: string;
  onOpen: (task: TeamTaskCardDto) => void;
  onMove: (task: TeamTaskCardDto, status: TeamTaskStatus, beforeId: string | null) => void;
  onQuickAdd: (status: TeamTaskStatus, title: string) => Promise<void>;
  /** Shown under the Done column when older finished tasks were left out. */
  doneFooter?: React.ReactNode;
}

export function TaskBoard({
  tasks,
  today,
  onOpen,
  onMove,
  onQuickAdd,
  doneFooter,
}: TaskBoardProps) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [onPhone, setOnPhone] = useState<TeamTaskStatus>("TODO");
  const active = tasks.find((task) => task.id === activeId) ?? null;
  const columns = columnsOf(tasks);

  const titleOf = (id: string | number) =>
    tasks.find((task) => task.id === String(id))?.title ?? t("the task");
  const placeOf = (overId: string | number | undefined) => {
    const target = overId === undefined ? null : dropTargetOf(String(overId), tasks);
    if (!target) return t("outside the board");
    const column = TEAM_TASK_STATUS_LABEL[target.status];
    return target.beforeId
      ? t("{column}, above “{titleOf}”", { column, titleOf: titleOf(target.beforeId) })
      : column;
  };
  const announcements: Announcements = {
    onDragStart: ({ active: item }) => t("Picked up “{titleOf}”.", { titleOf: titleOf(item.id) }),
    onDragOver: ({ over }) =>
      over ? t("Over {placeOf}.", { placeOf: placeOf(over.id) }) : undefined,
    onDragEnd: ({ active: item, over }) =>
      over
        ? t("Moved “{titleOf}” to {placeOf}.", {
            titleOf: titleOf(item.id),
            placeOf: placeOf(over.id),
          })
        : t("Not moved."),
    onDragCancel: () => t("Not moved."),
  };

  const start = ({ active: item }: DragStartEvent) => setActiveId(String(item.id));
  const end = ({ active: item, over }: DragEndEvent) => {
    setActiveId(null);
    const task = tasks.find((candidate) => candidate.id === String(item.id));
    const target = over ? dropTargetOf(String(over.id), tasks) : null;
    if (!task || !target || target.beforeId === task.id) return;
    onMove(task, target.status, target.beforeId);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={start}
      onDragEnd={end}
      onDragCancel={() => setActiveId(null)}
      accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
    >
      <div
        role="group"
        aria-label={t("Column")}
        className="mb-4 grid grid-cols-4 gap-1 rounded-2xl border border-line bg-panel p-1 md:hidden"
      >
        {columns.map((column) => {
          const shown = column.status === onPhone;
          return (
            <button
              key={column.status}
              type="button"
              aria-pressed={shown}
              onClick={() => setOnPhone(column.status)}
              className={cx(
                "flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 transition-colors duration-200 ease-enmo",
                shown ? "bg-enmo-soft text-enmo" : "text-steel",
              )}
            >
              <span className="flex items-center gap-1.5 text-[15px] leading-none font-semibold tabular-nums">
                <span
                  aria-hidden
                  className={cx("size-1.5 rounded-full", COLUMN_BAR[column.status])}
                />
                {column.tasks.length}
              </span>
              <span className="text-[11px] leading-none font-medium whitespace-nowrap">
                {SHORT_LABEL[column.status]}
              </span>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
        {columns.map((column) => (
          <Column
            key={column.status}
            shownOnPhone={column.status === onPhone}
            status={column.status}
            tasks={column.tasks}
            today={today}
            activeId={activeId}
            onOpen={onOpen}
            onToggleDone={(task) => onMove(task, task.status === "DONE" ? "TODO" : "DONE", null)}
            onQuickAdd={(title) => onQuickAdd(column.status, title)}
            footer={column.status === "DONE" ? doneFooter : null}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? (
          <TaskCard task={active} today={today} onOpen={() => {}} onToggleDone={() => {}} overlay />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function Column({
  shownOnPhone,
  status,
  tasks,
  today,
  activeId,
  onOpen,
  onToggleDone,
  onQuickAdd,
  footer,
}: {
  /** The one column a phone shows. */
  shownOnPhone: boolean;
  status: TeamTaskStatus;
  tasks: readonly TeamTaskCardDto[];
  today: string;
  activeId: string | null;
  onOpen: (task: TeamTaskCardDto) => void;
  onToggleDone: (task: TeamTaskCardDto) => void;
  onQuickAdd: (title: string) => Promise<void>;
  footer: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${COLUMN_PREFIX}${status}` });
  const [adding, setAdding] = useState(false);
  const label = TEAM_TASK_STATUS_LABEL[status];

  return (
    <section
      ref={setNodeRef}
      aria-label={tPlural(
        tasks.length,
        { one: "{label}, {count} task", other: "{label}, {count} tasks" },
        { label },
      )}
      className={cx(
        "flex min-h-40 flex-col gap-3 rounded-2xl border p-3 transition-colors duration-200 max-md:rounded-none max-md:border-0 max-md:bg-transparent! max-md:p-0",
        !shownOnPhone && "max-md:hidden",
        isOver ? "border-enmo/50 bg-enmo-soft/40" : "border-transparent bg-raised/40",
      )}
    >
      {/* A phone names the column in the row above, so only the + stays, under the cards. */}
      <header className="flex flex-col gap-2 px-1 pt-1 max-md:sr-only">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-paper">
            {label}
            <span className="ms-2 font-mono text-xs font-normal text-steel">{tasks.length}</span>
          </h2>
          <button
            type="button"
            onClick={() => setAdding(true)}
            aria-label={t("Add a task to {label}", { label })}
            title={t("Add a task to {label}", { label })}
            className="inline-flex size-7 max-md:hidden items-center justify-center rounded-lg text-steel transition-colors duration-200 hover:bg-raised hover:text-paper"
          >
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-4"
              fill="none"
              stroke="currentColor"
            >
              <path d="M8 3v10M3 8h10" strokeWidth={1.6} strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <span aria-hidden className={cx("h-1 rounded-full", COLUMN_BAR[status])} />
        <p className="text-xs text-steel">{TEAM_TASK_STATUS_HINT[status]}</p>
      </header>

      {adding ? (
        <QuickAdd label={label} onAdd={onQuickAdd} onClose={() => setAdding(false)} />
      ) : null}

      <ol className="flex flex-col gap-2.5">
        {tasks.map((task) => (
          <DraggableCard
            key={task.id}
            task={task}
            today={today}
            dragging={task.id === activeId}
            dropAllowed={activeId !== null && activeId !== task.id}
            onOpen={() => onOpen(task)}
            onToggleDone={() => onToggleDone(task)}
          />
        ))}
      </ol>

      {tasks.length === 0 && !adding ? (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="rounded-xl border border-dashed border-line-strong px-3 py-6 text-center text-xs text-steel transition-colors duration-200 hover:border-enmo/60 hover:text-paper"
        >
          {activeId ? t("Drop here") : t("No tasks. Add one")}
        </button>
      ) : null}
      {tasks.length > 0 && !adding ? (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="min-h-12 rounded-xl border border-dashed border-line-strong text-sm font-medium text-steel md:hidden"
        >
          {rich("+ Add to {label}", { label })}
        </button>
      ) : null}

      {footer}
    </section>
  );
}

function DraggableCard({
  task,
  today,
  dragging,
  dropAllowed,
  onOpen,
  onToggleDone,
}: {
  task: TeamTaskCardDto;
  today: string;
  dragging: boolean;
  dropAllowed: boolean;
  onOpen: () => void;
  onToggleDone: () => void;
}) {
  const drag = useDraggable({ id: task.id });
  const drop = useDroppable({ id: `${CARD_PREFIX}${task.id}`, disabled: !dropAllowed });
  return (
    <li
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      // Pointer only: the card's own buttons stay the keyboard's way in.
      {...drag.listeners}
      className="relative cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] active:cursor-grabbing"
    >
      {drop.isOver ? (
        <span aria-hidden className="absolute inset-x-1 -top-1.5 h-0.5 rounded-full bg-enmo" />
      ) : null}
      <TaskCard
        task={task}
        today={today}
        dragging={dragging}
        onOpen={onOpen}
        onToggleDone={onToggleDone}
      />
    </li>
  );
}

function QuickAdd({
  label,
  onAdd,
  onClose,
}: {
  label: string;
  onAdd: (title: string) => Promise<void>;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    const trimmed = title.trim();
    if (!trimmed) return onClose();
    setSaving(true);
    try {
      await onAdd(trimmed);
      setTitle("");
    } finally {
      setSaving(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };
  return (
    <div className="rounded-xl border border-enmo/40 bg-panel p-2.5 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-enmo">
      <label className="sr-only" htmlFor={`quick-add-${label}`}>
        {rich("New task in {label}", { label })}
      </label>
      <textarea
        id={`quick-add-${label}`}
        // A new task's title is the one thing it needs, so the field takes the focus.
        autoFocus
        rows={2}
        value={title}
        disabled={saving}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (!title.trim()) onClose();
        }}
        placeholder={t("What needs doing?")}
        enterKeyHint="done"
        className="w-full resize-none bg-transparent text-sm text-paper placeholder:text-steel focus:outline-none"
      />
      <div className="flex items-center justify-between gap-2 text-[11px] text-steel">
        <span className="pointer-coarse:invisible">{t("Enter to add · Esc to close")}</span>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void submit()}
          disabled={saving || !title.trim()}
          className="rounded-lg bg-enmo px-2.5 py-1 font-medium text-on-enmo disabled:opacity-50 pointer-coarse:min-h-10 pointer-coarse:px-4 pointer-coarse:text-sm"
        >
          {t("Add")}
        </button>
      </div>
    </div>
  );
}
