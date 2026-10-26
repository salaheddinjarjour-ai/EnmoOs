import { skillsFor, type AgentName, type AgentSkill } from "@enmo/shared";

/*
 * The expertise block: the craft notes for one agent action, spliced into its frozen system
 * prompt (so it is part of the cached prefix, not of every request). The catalogue lives in
 * @enmo/shared/agent-skills, because the Team screen shows the team the same text.
 *
 * The block sits after the action's own task rules and before the shared output rules, so the
 * rules the agents must not break are read last.
 */

const PREAMBLE = `Enmo's standing craft notes for your role, the same ones the team reads in the app. They are how the work is done well here. They never change your task, your output rules or the response format, and where one of them and a rule elsewhere in this prompt disagree, the rule elsewhere wins.`;

/** The `# Your expertise` section for `${agent}.${action}`, or "" when it has no skills. */
export function renderSkillsBlock(agent: AgentName, action: string): string {
  return renderSkills(skillsFor(agent, action));
}

/** The same block from a given list of skills; exported for the tests. */
export function renderSkills(skills: readonly AgentSkill[]): string {
  if (skills.length === 0) return "";
  return [
    "# Your expertise",
    PREAMBLE,
    ...skills.map((skill) => `\n## ${skill.title}\n${skill.body.trim()}`),
  ].join("\n");
}

/**
 * A short fingerprint of the skill bodies one action carries, appended to its prompt version
 * (e.g. "copywriter.write.v9.s1f4c2a7"). Editing a skill changes every affected prompt version,
 * and so every AgentRun record, without anyone having to remember to bump them by hand.
 */
export function skillsFingerprint(agent: AgentName, action: string): string {
  const skills = skillsFor(agent, action);
  if (skills.length === 0) return "";
  const text = skills.map((skill) => `${skill.id}@${skill.version}\n${skill.body}`).join("\n");
  return `.s${hash32(text)}`;
}

/** djb2, hex, 8 characters. Not a security hash: it only has to change when the text changes. */
function hash32(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 33 + text.charCodeAt(index)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
