import { skillsFor, type AgentName, type AgentSkill } from "@enmo/shared";
import type { AgentDefinition } from "../definition";

/*
 * The expertise block: the craft notes for one agent action, spliced into its frozen system
 * prompt (so it is part of the cached prefix, not of every request). The catalogue lives in
 * @enmo/shared/agent-skills, because the Team screen shows the team the same text.
 *
 * The block sits after the action's own task rules and before the shared output rules, so the
 * rules the agents must not break are read last.
 *
 * The team can teach the agents from the Team tab (roadmap item 6): the API lays the taught notes
 * over the catalogue and hands withSkills() the result for each run, which swaps the block and
 * the fingerprint in the frozen prompt. A run without taught notes keeps the definition as is.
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
 * A short fingerprint of the rendered expertise block one action carries (the preamble, every
 * title and body), appended to its prompt version (e.g. "copywriter.write.v9.s1f4c2a7"). Any
 * change to the block changes every affected prompt version, and so every AgentRun record,
 * without anyone having to remember to bump them by hand.
 */
export function skillsFingerprint(agent: AgentName, action: string): string {
  return fingerprintOfBlock(renderSkillsBlock(agent, action));
}

/** The fingerprint of a rendered block ("" for an empty block). */
export function fingerprintOfBlock(block: string): string {
  if (block === "") return "";
  return `.s${hash32(block)}`;
}

/** The heading the expertise block precedes, when a prompt has to gain one. */
const OUTPUT_RULES_HEADING = "## Output rules";

/**
 * The definition with `skills` as its expertise (the catalogue with the team's notes laid over
 * it): the block in the frozen prompt is swapped for the one these notes render, and the prompt
 * version's fingerprint with it, so the next run of the agent records the notes it really read.
 * The same notes give back the definition itself, so the common case stays the cached prompt.
 */
export function withSkills<I, O>(
  definition: AgentDefinition<I, O>,
  skills: readonly AgentSkill[],
): AgentDefinition<I, O> {
  const staticBlock = renderSkillsBlock(definition.agent, definition.action);
  const block = renderSkills(skills);
  if (block === staticBlock) return definition;

  let systemPrompt: string;
  if (staticBlock !== "" && definition.systemPrompt.includes(staticBlock)) {
    systemPrompt = definition.systemPrompt.replace(staticBlock, block);
  } else {
    const at = definition.systemPrompt.indexOf(OUTPUT_RULES_HEADING);
    systemPrompt =
      at >= 0
        ? `${definition.systemPrompt.slice(0, at)}${block}\n\n${definition.systemPrompt.slice(at)}`
        : `${definition.systemPrompt}\n\n${block}`;
  }

  const staticFingerprint = fingerprintOfBlock(staticBlock);
  const fingerprint = fingerprintOfBlock(block);
  const base =
    staticFingerprint !== "" && definition.promptVersion.endsWith(staticFingerprint)
      ? definition.promptVersion.slice(0, -staticFingerprint.length)
      : definition.promptVersion;
  return { ...definition, systemPrompt, promptVersion: `${base}${fingerprint}` };
}

/** djb2, hex, 8 characters. Not a security hash: it only has to change when the text changes. */
function hash32(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 33 + text.charCodeAt(index)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
