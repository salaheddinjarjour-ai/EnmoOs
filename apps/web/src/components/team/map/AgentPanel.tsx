"use client";

import { rich, t, tPlural } from "@/i18n";
import type { AgentName, TaskStatus, TeamSkillDto, TeamTaskDto } from "@enmo/shared";
import { AGENT_LABEL, AGENT_PROFILES } from "@/i18n/shared";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { UserText } from "@/components/ui/UserText";
import { actionVerb, type NodeState } from "./map-model";

/*
 * Beside the map: the agent that was clicked, one line on what it is doing, its live tasks (where
 * each belongs) and the notes it carries, with a way into the roster to read them. Nothing until a
 * node is picked, so the map stays the picture.
 */

const TASK_BADGE: Readonly<Record<TaskStatus, { tone: BadgeTone; label: string }>> = {
  PENDING: { tone: "muted", label: t("Waiting") },
  QUEUED: { tone: "muted", label: t("Queued") },
  RUNNING: { tone: "positive", label: t("Working") },
  WAITING: { tone: "neutral", label: t("Rendering") },
  SUCCEEDED: { tone: "neutral", label: t("Done") },
  ESCALATED: { tone: "warning", label: t("Needs a person") },
  FAILED: { tone: "negative", label: t("Failed") },
  BLOCKED_BUDGET: { tone: "warning", label: t("Budget") },
  CANCELLED: { tone: "muted", label: t("Cancelled") },
};

function headline(tasks: readonly TeamTaskDto[]): string {
  const working = tasks.filter((task) => task.status === "RUNNING" || task.status === "WAITING");
  const queued = tasks.filter((task) => task.status === "QUEUED").length;
  if (working.length > 0) {
    const [first] = working;
    return first!.postRef
      ? tPlural(
          working.length,
          {
            one: "{replace} {postRef} for {clientName}.",
            other: "{replace} {postRef} for {clientName} and {count} more.",
          },
          {
            replace: actionVerb(first!.action).replace(/^./, (c) => c.toUpperCase()),
            postRef: first!.postRef,
            clientName: first!.clientName ?? first!.campaignName,
            count: working.length - 1,
          },
        )
      : tPlural(
          working.length,
          {
            one: "{replace} for {clientName}.",
            other: "{replace} for {clientName} and {count} more.",
          },
          {
            replace: actionVerb(first!.action).replace(/^./, (c) => c.toUpperCase()),
            clientName: first!.clientName ?? first!.campaignName,
            count: working.length - 1,
          },
        );
  }
  if (queued > 0)
    return tPlural(queued, { one: "{count} task queued.", other: "{count} tasks queued." });
  const stuck = tasks.filter(
    (task) => task.status === "ESCALATED" || task.status === "BLOCKED_BUDGET",
  ).length;
  if (stuck > 0)
    return tPlural(stuck, {
      one: "{count} task needs a person.",
      other: "{count} tasks need a person.",
    });
  return t("Idle.");
}

export function AgentPanel({
  agent,
  state,
  tasks,
  skills,
  onOpenAgent,
  onClose,
}: {
  agent: AgentName | null;
  state: NodeState;
  tasks: readonly TeamTaskDto[];
  skills: readonly TeamSkillDto[];
  onOpenAgent: (agent: AgentName) => void;
  onClose: () => void;
}) {
  return (
    <aside
      aria-label={t("Agent details")}
      className="flex min-h-48 flex-col gap-4 rounded-2xl border border-line bg-panel px-4 py-4"
    >
      {!agent ? (
        <p className="m-auto max-w-56 text-center text-sm leading-relaxed text-steel">
          {t("Pick an agent to see what it is doing and what it knows.")}
        </p>
      ) : (
        <>
          <header className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <AgentAvatar agent={agent} size="lg" active={state === "running"} />
              <div className="flex min-w-0 flex-col gap-0.5">
                <h3 className="truncate font-display text-[15px] font-semibold text-paper">
                  {AGENT_LABEL[agent]}
                </h3>
                <p className="text-xs text-steel">{AGENT_PROFILES[agent].steps.join(" · ")}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Close agent details")}
              className="-me-1 rounded-md p-1.5 text-steel transition-colors hover:text-paper"
            >
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
              >
                <path d="M3.5 3.5l9 9m0-9l-9 9" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <p className="text-sm text-paper" aria-live="polite">
            {headline(tasks)}
          </p>

          <section className="flex flex-col gap-2">
            <h4 className="text-xs font-medium text-steel">{t("Live tasks")}</h4>
            {tasks.length === 0 ? (
              <p className="text-xs text-steel">{t("Nothing right now.")}</p>
            ) : (
              <ul aria-label={t("Live tasks")} className="flex flex-col gap-1.5">
                {tasks.slice(0, 6).map((task) => {
                  const badge = TASK_BADGE[task.status];
                  return (
                    <li
                      key={task.id}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs"
                    >
                      <span className="min-w-0 truncate text-paper">
                        <UserText>{task.campaignName}</UserText>
                        {task.postRef ? ` · ${task.postRef}` : ""}
                        <span className="text-steel"> · {actionVerb(task.action)}</span>
                      </span>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                    </li>
                  );
                })}
                {tasks.length > 6 ? (
                  <li className="text-xs text-steel">
                    {rich("and {count} more", { count: tasks.length - 6 })}
                  </li>
                ) : null}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <h4 className="text-xs font-medium text-steel">{t("Expertise")}</h4>
            <ul aria-label={t("Expertise")} className="flex flex-col gap-1">
              {skills.map((skill) => (
                <li key={skill.id} className="flex min-w-0 items-center gap-2 text-sm text-paper">
                  <span aria-hidden className="size-1 shrink-0 rounded-full bg-steel/60" />
                  <span className="min-w-0 truncate">{skill.title}</span>
                  {skill.source === "team" ? (
                    <Badge tone="positive" title={t("Taught in the Team tab")}>
                      {skill.version}
                    </Badge>
                  ) : null}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onOpenAgent(agent)}
              className="w-fit text-xs font-medium text-enmo transition-colors hover:text-enmo-hover"
            >
              {t("Read the notes in the roster")}
            </button>
          </section>
        </>
      )}
    </aside>
  );
}
