"use client";

import { t } from "@/i18n";
import type { TeamTaskCardDto } from "@enmo/shared";
import { TEAM_TASK_PRIORITY_LABEL, TEAM_TASK_STATUS_LABEL } from "@/i18n/shared";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { UserText } from "@/components/ui/UserText";
import { cx } from "@/components/ui/cx";
import { DUE_TONE, PRIORITY_TONE } from "./TaskCard";
import { taskHref } from "./task-lists";
import { assigneesOf, dueInfo, localDay, namesOf } from "./tasks-model";

/*
 * A few of the board's tasks as rows on another screen (Home, a client's page): the number and
 * title, where it stands, whose or which client's it is, its priority and when it's due. Each row
 * opens the board showing that task alone.
 */
export function TaskRows({
  tasks,
  show,
  framed = false,
}: {
  tasks: readonly TeamTaskCardDto[];
  /** What the second line names besides the column: the client (Home) or the person (a client). */
  show: "client" | "assignee";
  /** A card of its own (Home), or rows inside a card that already has one (a client's page). */
  framed?: boolean;
}) {
  const today = localDay();
  return (
    <ul
      className={cx(
        "divide-y divide-line",
        framed && "card-shadow rounded-2xl border border-line bg-panel",
      )}
    >
      {tasks.map((task) => {
        const due = task.dueDate ? dueInfo(task.dueDate, task.status, today) : null;
        const who =
          show === "client"
            ? (task.client?.name ?? null)
            : namesOf(assigneesOf(task)) || t("Unassigned");
        return (
          <li key={task.id}>
            <Link
              href={taskHref(task)}
              className={cx(
                "flex flex-wrap items-center justify-between gap-3 transition-colors",
                framed ? "px-5 py-3.5 hover:bg-raised" : "py-3 hover:text-enmo",
              )}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="font-mono text-xs text-steel">#{task.number}</span>
                  <span
                    dir="auto"
                    className="truncate text-sm font-medium text-paper text-app-start"
                  >
                    {task.title}
                  </span>
                </span>
                <span className="text-xs font-medium text-steel">
                  {TEAM_TASK_STATUS_LABEL[task.status]}
                  {who ? (
                    <>
                      {" · "}
                      <UserText>{who}</UserText>
                    </>
                  ) : null}
                </span>
              </span>
              {task.priority || due ? (
                <span className="flex flex-wrap items-center gap-1.5">
                  {task.priority ? (
                    <Badge tone={PRIORITY_TONE[task.priority]}>
                      {TEAM_TASK_PRIORITY_LABEL[task.priority]}
                    </Badge>
                  ) : null}
                  {due ? (
                    <Badge
                      tone={DUE_TONE[due.tone]}
                      title={t("Due {dueDate}", { dueDate: task.dueDate })}
                    >
                      {due.label}
                    </Badge>
                  ) : null}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
