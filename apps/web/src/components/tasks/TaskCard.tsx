"use client";

import { t, tPlural } from "@/i18n";
import type { TeamTaskCardDto, TeamTaskPriority } from "@enmo/shared";
import { TEAM_TASK_PRIORITY_LABEL } from "@/i18n/shared";
import { initials } from "@/components/shell/UserMenu";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { assigneesOf, dueInfo, namesOf, type DueTone } from "./tasks-model";

/*
 * One card on the board: its number, title, and the few things that decide what to do next
 * (priority, due date, client, who has it). The whole card opens the task; the round button
 * finishes it (or reopens it) in one click, without opening anything.
 */

export const PRIORITY_TONE: Readonly<Record<TeamTaskPriority, BadgeTone>> = {
  URGENT: "negative",
  HIGH: "warning",
  MEDIUM: "neutral",
  LOW: "muted",
};

export const DUE_TONE: Readonly<Record<DueTone, BadgeTone>> = {
  overdue: "negative",
  today: "warning",
  soon: "neutral",
  later: "muted",
  done: "muted",
};

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-enmo-soft text-[10px] font-semibold text-enmo",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export interface TaskCardProps {
  task: TeamTaskCardDto;
  today: string;
  onOpen: () => void;
  onToggleDone: () => void;
  /** While it is being dragged: the card left in place fades. */
  dragging?: boolean;
  /** The copy that follows the pointer. */
  overlay?: boolean;
}

export function TaskCard({ task, today, onOpen, onToggleDone, dragging, overlay }: TaskCardProps) {
  const done = task.status === "DONE";
  const due = task.dueDate ? dueInfo(task.dueDate, task.status, today) : null;
  const people = assigneesOf(task);
  return (
    <div
      className={cx(
        "group/card relative flex flex-col gap-2.5 rounded-xl border border-line bg-panel p-3.5 text-start transition-[border-color,box-shadow,opacity] duration-200 hover:border-line-strong",
        dragging && "opacity-40",
        overlay && "rotate-1 border-line-strong shadow-xl",
      )}
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={onToggleDone}
          aria-label={
            done
              ? t("Reopen #{number}", { number: task.number })
              : t("Mark #{number} done", { number: task.number })
          }
          title={done ? t("Reopen") : t("Mark done")}
          className={cx(
            // The circle is small; what a finger hits is the 44px around it.
            "relative z-10 mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-200 before:absolute before:-inset-3 pointer-coarse:size-6",
            done
              ? "border-enmo bg-enmo text-on-enmo"
              : "border-line-strong text-transparent hover:border-enmo hover:text-enmo",
          )}
        >
          <svg aria-hidden viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor">
            <path d="M3.5 8.5 6.5 11.5 12.5 4.5" strokeWidth={2} strokeLinecap="round" />
          </svg>
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-mono text-[11px] text-steel">#{task.number}</span>
          {/* The title is the card's button: its stretched hit area covers the whole card. */}
          <button
            type="button"
            onClick={onOpen}
            className={cx(
              // The ring is drawn round the whole card; the title itself is highlighted too.
              "rounded-sm text-start text-sm leading-snug font-medium break-words text-paper after:absolute after:inset-0 after:rounded-xl focus-visible:bg-enmo-soft focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-enmo",
              done && "text-steel line-through decoration-steel/60",
            )}
          >
            <UserText>{task.title}</UserText>
          </button>
        </div>
      </div>

      {task.priority || due || task.client || task.project ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {task.priority ? (
            <Badge tone={PRIORITY_TONE[task.priority]}>
              {TEAM_TASK_PRIORITY_LABEL[task.priority]}
            </Badge>
          ) : null}
          {due ? (
            <Badge tone={DUE_TONE[due.tone]} title={t("Due {date}", { date: task.dueDate })}>
              {due.label}
            </Badge>
          ) : null}
          {task.client ? (
            <span
              dir="auto"
              className="max-w-full truncate rounded-full border border-line px-2 py-0.5 text-[11px] text-steel text-app-start"
            >
              {task.client.name}
            </span>
          ) : null}
          {task.project ? (
            <span
              dir="auto"
              title={t("Project")}
              className="max-w-full truncate rounded-full border border-enmo/30 px-2 py-0.5 text-[11px] text-steel text-app-start"
            >
              {task.project.name}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2 text-xs text-steel">
        {people.length > 0 ? (
          <span className="flex min-w-0 items-center gap-1.5" title={namesOf(people)}>
            <span className="flex shrink-0 -space-x-1.5">
              {people.slice(0, 3).map((person) => (
                <Avatar key={person.id} name={person.name} className="ring-2 ring-panel" />
              ))}
            </span>
            <span dir="auto" className="truncate text-paper/85 text-app-start">
              {people.length === 1 ? people[0]!.name : `${people[0]!.name} +${people.length - 1}`}
            </span>
          </span>
        ) : (
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-flex size-6 items-center justify-center rounded-full border border-dashed border-line-strong"
            />
            {t("Unassigned")}
          </span>
        )}
        {task.commentCount > 0 ? (
          <span className="flex shrink-0 items-center gap-1" title={t("Comments")}>
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-3.5"
              fill="none"
              stroke="currentColor"
            >
              <path d="M3 4h10v7H7l-3 2.5V11H3z" strokeWidth={1.4} strokeLinejoin="round" />
            </svg>
            <span aria-hidden>{task.commentCount}</span>
            <span className="sr-only">
              {tPlural(task.commentCount, { one: "{count} comment", other: "{count} comments" })}
            </span>
          </span>
        ) : null}
      </div>
    </div>
  );
}
