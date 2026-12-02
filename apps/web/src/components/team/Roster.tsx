"use client";

import { t, tMessage, tPlural } from "@/i18n";
import { agentsForSkill, type AgentName, type TeamSkillDto } from "@enmo/shared";
import { AGENT_LABEL, AGENT_PROFILES, AGENT_SKILLS } from "@/i18n/shared";
import type { ReactNode } from "react";
import { AgentAvatar } from "@/components/agent/AgentAvatar";
import { Badge } from "@/components/ui/Badge";
import { cx } from "@/components/ui/cx";
import { UserText } from "@/components/ui/UserText";
import { SkillBody } from "./SkillBody";
import { commaList } from "@/lib/comma-list";

/*
 * The roster: who the agents are, what each one owns, and the craft notes it carries into every
 * brief. The notes are the ones the agents read in their prompts, house notes and the versions the
 * team taught in the Teach tab alike (GET /team/skills), so what the team sees here is what the
 * model was told, never a summary of it. Until the API answers, the house catalogue shows.
 *
 * Picking an agent opens what it does and narrows the notes below to its own. Nothing here is
 * per-client: a client's voice, banned words and skill file live on the client, not on an agent.
 */

const AGENTS = Object.values(AGENT_PROFILES);

/** The house catalogue in the API's shape, for the moment before the API answers. */
export const HOUSE_SKILLS: TeamSkillDto[] = AGENT_SKILLS.map((skill) => ({
  id: skill.id,
  title: skill.title,
  summary: skill.summary,
  version: skill.version,
  for: [...skill.for],
  agents: agentsForSkill(skill),
  body: skill.body,
  source: "house",
  uploadId: null,
  updatedAt: null,
  addedBy: null,
}));

/** "team v3": how the API labels a note the team taught. */
function versionLabel(version: string): string {
  const taught = /^team v(\d+)$/.exec(version)?.[1];
  return taught ? t("team v{version}", { version: taught }) : version;
}

/**
 * A note from the API in the app's language: a house note has its translation, like the rest of the
 * catalogue; what the team taught stays as it was written.
 */
export function shownSkill(skill: TeamSkillDto): TeamSkillDto {
  if (skill.source === "team") return { ...skill, version: versionLabel(skill.version) };
  return {
    ...skill,
    title: tMessage(skill.title),
    summary: tMessage(skill.summary),
    body: tMessage(skill.body),
  };
}

export function skillsOfAgent(skills: readonly TeamSkillDto[], agent: AgentName): TeamSkillDto[] {
  return skills.filter((skill) => skill.agents.includes(agent));
}

export function Roster({
  skills,
  selected,
  onSelect,
  between,
}: {
  skills: readonly TeamSkillDto[];
  selected: AgentName | null;
  onSelect: (agent: AgentName | null) => void;
  /** Shown between who does what and the craft notes (the Team's current work). */
  between?: ReactNode;
}) {
  const profile = selected ? AGENT_PROFILES[selected] : null;
  const notes = selected ? skillsOfAgent(skills, selected) : skills;
  const taught = skills.filter((skill) => skill.source === "team").length;

  return (
    <>
      <section aria-labelledby="roster" className="mb-10">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="roster" className="text-xs font-medium text-steel">
            {t("Who does what")}
          </h2>
          <p className="text-xs text-steel">
            {taught > 0
              ? t("{count} notes across {agents} agents · {taught} taught by the team", {
                  count: skills.length,
                  agents: AGENTS.length,
                  taught,
                })
              : t("{count} notes across {agents} agents", {
                  count: skills.length,
                  agents: AGENTS.length,
                })}
          </p>
        </div>
        <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
          {AGENTS.map((agent) => {
            const on = selected === agent.agent;
            const own = skillsOfAgent(skills, agent.agent);
            const fresh = own.some((skill) => skill.source === "team");
            return (
              <li key={agent.agent} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelect(on ? null : agent.agent)}
                  className={cx(
                    "flex size-full min-w-0 flex-col gap-3 rounded-2xl border px-4 py-4 text-start transition-colors duration-300 ease-enmo",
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
                  <span className="mt-auto flex items-center gap-2 text-xs text-steel">
                    {tPlural(own.length, { one: "{count} note", other: "{count} notes" })}
                    {fresh ? (
                      <Badge tone="positive" dot>
                        {t("Taught")}
                      </Badge>
                    ) : null}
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
          className="mb-10 grid grid-cols-1 gap-x-10 gap-y-6 rounded-2xl border border-line bg-panel px-5 py-5 sm:grid-cols-2"
        >
          <div className="flex min-w-0 flex-col gap-3">
            <h2 id="agent-detail" className="font-display text-lg font-semibold text-paper">
              {t("{agent} in a brief", { agent: AGENT_LABEL[profile.agent] })}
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
            <h3 className="text-xs font-medium text-steel">{t("What it is asked for")}</h3>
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

      {between}

      <section aria-labelledby="craft">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="craft" className="text-xs font-medium text-steel">
            {profile
              ? t("Craft notes the {agent} carries", { agent: AGENT_LABEL[profile.agent] })
              : t("Craft notes")}
          </h2>
          <p className="text-xs text-steel">
            {profile ? (
              <button
                type="button"
                onClick={() => onSelect(null)}
                className="text-enmo transition-colors hover:text-enmo-hover"
              >
                {t("Show all {count}", { count: skills.length })}
              </button>
            ) : (
              t("The same text the agents read, word for word")
            )}
          </p>
        </div>
        {/* items-start: an open note grows on its own instead of stretching the card beside it. */}
        <ul className="grid grid-cols-1 items-start gap-2.5 lg:grid-cols-2">
          {notes.map((skill) => (
            <li
              key={skill.id}
              id={`skill-${skill.id}`}
              className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel px-5 py-4"
            >
              <div className="flex min-w-0 flex-col gap-1.5">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <h3 className="flex min-w-0 flex-wrap items-center gap-2 font-display text-[15px] font-semibold text-paper">
                    <UserText>{skill.title}</UserText>
                    {skill.source === "team" ? (
                      <Badge tone="positive" title={t("Taught in the Team tab")}>
                        {skill.version}
                      </Badge>
                    ) : null}
                  </h3>
                  <span aria-hidden className="flex flex-wrap items-center gap-1">
                    {skill.agents.map((agent) => (
                      <AgentAvatar key={agent} agent={agent} size="sm" />
                    ))}
                  </span>
                </div>
                <p dir="auto" className="text-sm leading-relaxed text-steel text-app-start">
                  {skill.summary}
                </p>
                <p className="sr-only">
                  {t("Carried by {agents}.", {
                    agents: commaList(skill.agents.map((agent) => AGENT_LABEL[agent])),
                  })}
                </p>
              </div>
              <details className="group">
                <summary className="w-fit cursor-pointer list-none text-xs font-medium text-steel transition-colors hover:text-paper">
                  <span className="group-open:hidden">{t("Read the notes")}</span>
                  <span className="hidden group-open:inline">{t("Hide the notes")}</span>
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
