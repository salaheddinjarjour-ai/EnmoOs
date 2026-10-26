"use client";

import { useState } from "react";
import {
  AGENT_LABEL,
  AGENT_PROFILES,
  AGENT_SKILLS,
  agentsForSkill,
  skillsForAgent,
  type AgentName,
  type AgentSkill,
} from "@enmo/shared";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { cx } from "@/components/ui/cx";
import { SkillBody } from "./SkillBody";

/*
 * The Team screen: who the agents are, what each one owns, and the craft notes it carries into
 * every brief. The notes are the same text the agents read in their prompts (@enmo/shared
 * agent-skills), so what the team sees here is what the model was told, never a summary of it.
 *
 * Picking an agent opens what it does and narrows the notes below to its own. Nothing here is
 * per-client: a client's voice, banned words and skill file live on the client, not on an agent.
 */

const AGENTS = Object.values(AGENT_PROFILES);

export function TeamScreen() {
  const [selected, setSelected] = useState<AgentName | null>(null);
  const profile = selected ? AGENT_PROFILES[selected] : null;
  const notes: readonly AgentSkill[] = selected ? skillsForAgent(selected) : AGENT_SKILLS;

  return (
    <>
      <PageHeader
        eyebrow="The Arsenal"
        title="The Team"
        description={`The ${AGENTS.length} agents that run a brief, what each one owns, and the craft notes it works from. Pick one to see its expertise.`}
        actions={
          <Badge
            tone="muted"
            title="Every agent also reads the client's own profile and skill file"
          >
            {AGENT_SKILLS.length} skills across {AGENTS.length} agents
          </Badge>
        }
      />

      <section aria-labelledby="roster" className="mb-10">
        <h2 id="roster" className="mb-3 text-xs font-medium text-steel">
          Who does what
        </h2>
        <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {AGENTS.map((agent) => {
            const on = selected === agent.agent;
            const count = skillsForAgent(agent.agent).length;
            return (
              <li key={agent.agent} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setSelected(on ? null : agent.agent)}
                  className={cx(
                    "flex size-full min-w-0 flex-col gap-3 rounded-2xl border px-4 py-4 text-left transition-colors duration-300 ease-enmo",
                    on
                      ? "border-enmo/40 bg-enmo/[0.04]"
                      : "border-line bg-panel hover:border-line-strong",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <AgentAvatar agent={agent.agent} size="lg" active={on} />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate font-display text-[15px] font-semibold text-paper">
                        {AGENT_LABEL[agent.agent]}
                      </span>
                      <span className="truncate text-xs text-steel">{agent.steps.join(" · ")}</span>
                    </span>
                  </span>
                  <span className="line-clamp-3 text-sm leading-relaxed text-steel">
                    {agent.role}
                  </span>
                  <span className="mt-auto text-xs text-steel/80">
                    {count} {count === 1 ? "skill" : "skills"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {profile ? (
        <section
          aria-labelledby="agent-detail"
          className="mb-10 grid gap-x-10 gap-y-6 rounded-2xl border border-line bg-panel px-5 py-5 sm:grid-cols-2"
        >
          <div className="flex min-w-0 flex-col gap-3">
            <h2 id="agent-detail" className="font-display text-lg font-semibold text-paper">
              {AGENT_LABEL[profile.agent]} in a brief
            </h2>
            <ul className="flex flex-col gap-2 text-sm leading-relaxed text-steel">
              {profile.does.map((line) => (
                <li key={line} className="flex gap-2.5">
                  <span
                    aria-hidden
                    className="mt-[0.45rem] size-1.5 shrink-0 rounded-full bg-enmo/60"
                  />
                  {line}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <h3 className="text-xs font-medium text-steel">What it is asked for</h3>
            <ul className="flex flex-col gap-2">
              {profile.actions.map((action) => (
                <li
                  key={action.key}
                  className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 rounded-xl border border-line px-3 py-2"
                >
                  <span className="text-sm font-medium text-paper">{action.label}</span>
                  <code className="font-mono text-[11px] text-steel/80">{action.key}</code>
                  <span className="min-w-0 basis-full text-xs leading-snug text-steel">
                    {action.what}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="craft">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="craft" className="text-xs font-medium text-steel">
            {profile ? `Craft notes the ${AGENT_LABEL[profile.agent]} carries` : "Craft notes"}
          </h2>
          <p className="text-xs text-steel">
            {profile ? (
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-enmo transition-colors hover:text-enmo-hover"
              >
                Show all {AGENT_SKILLS.length}
              </button>
            ) : (
              "The same text the agents read, word for word"
            )}
          </p>
        </div>
        {/* items-start: an open note grows on its own instead of stretching the card beside it. */}
        <ul className="grid items-start gap-2.5 lg:grid-cols-2">
          {notes.map((skill) => (
            <li
              key={skill.id}
              id={`skill-${skill.id}`}
              className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel px-5 py-4"
            >
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <h3 className="font-display text-[15px] font-semibold text-paper">
                    {skill.title}
                  </h3>
                  <span aria-hidden className="flex items-center -space-x-1.5">
                    {agentsForSkill(skill).map((agent) => (
                      <AgentAvatar key={agent} agent={agent} size="sm" />
                    ))}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-steel">{skill.summary}</p>
                <p className="sr-only">
                  Carried by{" "}
                  {agentsForSkill(skill)
                    .map((agent) => AGENT_LABEL[agent])
                    .join(", ")}
                  .
                </p>
              </div>
              <details className="group">
                <summary className="w-fit cursor-pointer list-none text-xs font-medium text-steel transition-colors hover:text-paper">
                  <span className="group-open:hidden">Read the notes</span>
                  <span className="hidden group-open:inline">Hide the notes</span>
                </summary>
                <SkillBody body={skill.body} className="mt-3" />
              </details>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
