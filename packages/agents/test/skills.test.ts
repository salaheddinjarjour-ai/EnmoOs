import { describe, expect, it } from "vitest";
import {
  AGENT_PROFILES,
  AGENT_SKILLS,
  STOCK_PHRASES,
  TEACH_LIMITS,
  agentSkill,
  skillsFor,
  skillsForAgent,
  touchesModestyRule,
  type AgentName,
} from "@enmo/shared";
import {
  AGENT_DEFINITIONS,
  agentKey,
  renderSkills,
  skillsFingerprint,
  type AgentKey,
} from "../src";

const DEFINITIONS = Object.values(AGENT_DEFINITIONS).filter((def) => def !== undefined);
const KEYS = Object.keys(AGENT_DEFINITIONS) as AgentKey[];

describe("the skill catalogue", () => {
  it("has a unique kebab-case id and a version for every skill", () => {
    const ids = AGENT_SKILLS.map((skill) => skill.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const skill of AGENT_SKILLS) {
      expect(skill.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(skill.version).toMatch(/^v\d+$/);
      expect(skill.title.length).toBeGreaterThan(0);
      expect(skill.summary.length).toBeGreaterThan(0);
      expect(skill.body.trim().length).toBeGreaterThan(0);
      expect(agentSkill(skill.id)).toBe(skill);
      expect(skill.for.length).toBeGreaterThan(0);
    }
  });

  it("only points at agent actions the orchestrator registers", () => {
    const registered = new Set(KEYS);
    for (const skill of AGENT_SKILLS) {
      for (const key of skill.for) expect(registered.has(key as AgentKey)).toBe(true);
    }
  });

  it("gives every agent and every registered action at least one skill", () => {
    for (const agent of Object.keys(AGENT_PROFILES) as AgentName[]) {
      expect(skillsForAgent(agent).length).toBeGreaterThan(0);
    }
    for (const def of DEFINITIONS) {
      expect(skillsFor(def.agent, def.action).length).toBeGreaterThan(0);
    }
  });

  it("describes every registered action in its agent's profile", () => {
    for (const def of DEFINITIONS) {
      const profile = AGENT_PROFILES[def.agent];
      expect(profile.actions.map((action) => action.key)).toContain(agentKey(def));
      expect(profile.does.length).toBeGreaterThan(0);
      expect(profile.steps.length).toBeGreaterThan(0);
    }
  });

  it("keeps the notes in the house voice: no em dashes, no stock phrases", () => {
    for (const skill of AGENT_SKILLS) {
      const text = `${skill.title}\n${skill.summary}\n${skill.body}`;
      expect(text, skill.id).not.toContain("—");
      for (const phrase of STOCK_PHRASES) {
        expect(text.toLowerCase(), `${skill.id} uses "${phrase}"`).not.toContain(phrase);
      }
    }
  });

  it("writes the body as Markdown bullets, so the Team screen can render it", () => {
    for (const skill of AGENT_SKILLS) {
      const lines = skill.body.trim().split("\n");
      expect(
        lines.every((line) => line.startsWith("- ")),
        skill.id,
      ).toBe(true);
    }
  });
});

describe("the notes from coreyhaines31/marketingskills", () => {
  const IDS = [
    "why-people-act",
    "copy-that-sounds-written",
    "claims-you-can-back",
    "revising-copy",
    "carousel-structure",
    "paid-creative",
  ];
  const notes = IDS.map((id) => agentSkill(id)!);

  it("reach an agent, and stay within the size the Team tab allows", () => {
    for (const note of notes) {
      expect(note, "note exists").toBeDefined();
      expect(note.for.length, note.id).toBeGreaterThan(0);
      expect(note.title.length, note.id).toBeLessThanOrEqual(TEACH_LIMITS.titleMaxChars);
      expect(note.summary.length, note.id).toBeLessThanOrEqual(TEACH_LIMITS.summaryMaxChars);
      expect(note.body.length, note.id).toBeLessThanOrEqual(TEACH_LIMITS.bodyMaxChars);
    }
  });

  it("are craft, never a contract: no schemas, output formats or skipped reviews", () => {
    const contract =
      /\b(json|schema|output format|must return|required field|skip (the )?(review|approval)|without approval)\b/i;
    for (const note of notes) {
      expect(note.body, note.id).not.toMatch(contract);
    }
  });

  it("never push invented pressure, and never tell an agent to make proof up", () => {
    const pressure =
      /\b(limited time|only \d+ left|act now|hurry|last chance|create (a sense of )?urgency|fake|invent a)\b/i;
    for (const note of notes) {
      expect(note.body, note.id).not.toMatch(pressure);
    }
  });
});

describe("the modest-visuals rule in the catalogue", () => {
  it("is in the notes every render is written and judged by", () => {
    for (const id of ["generative-prompting", "take-review"]) {
      expect(agentSkill(id)?.body, id).toMatch(/ENMO's (standing|modest)/);
    }
    for (const key of ["direct", "review"]) {
      const block = renderSkills(skillsFor("VISUAL_DIRECTOR", key));
      expect(block, key).toMatch(/modest|hair covered/i);
    }
  });

  it("leaves every note free of the words a taught note may not use, so it can still be rewritten", () => {
    for (const skill of AGENT_SKILLS) {
      expect(touchesModestyRule(skill), skill.id).toBe(false);
    }
  });
});

describe("the expertise block", () => {
  it("is empty for an action with no skills", () => {
    expect(renderSkills([])).toBe("");
    expect(skillsFingerprint("MANAGER", "nothing-registered-here")).toBe("");
  });

  it("names every skill it carries, with its notes verbatim", () => {
    const skills = skillsFor("COPYWRITER", "write");
    const block = renderSkills(skills);
    expect(block.startsWith("# Your expertise")).toBe(true);
    for (const skill of skills) {
      expect(block).toContain(`## ${skill.title}`);
      expect(block).toContain(skill.body.trim());
    }
  });

  it("reaches every registered agent's system prompt, before the output rules", () => {
    for (const def of DEFINITIONS) {
      const { systemPrompt } = def;
      const block = renderSkills(skillsFor(def.agent, def.action));
      expect(systemPrompt, agentKey(def)).toContain(block);
      expect(systemPrompt.indexOf("# Your expertise")).toBeLessThan(
        systemPrompt.indexOf("## Output rules"),
      );
      // Craft never outranks the rules: the expertise block says so itself.
      expect(systemPrompt).toContain("the rule elsewhere wins");
    }
  });

  it("puts a fingerprint of the notes in every prompt version", () => {
    for (const def of DEFINITIONS) {
      const fingerprint = skillsFingerprint(def.agent, def.action);
      expect(fingerprint, agentKey(def)).toMatch(/^\.s[0-9a-f]{8}$/);
      expect(def.promptVersion.endsWith(fingerprint)).toBe(true);
    }
    // Different notes, different fingerprint; the same notes, the same one.
    expect(skillsFingerprint("COPYWRITER", "write")).toBe(skillsFingerprint("COPYWRITER", "write"));
    expect(skillsFingerprint("COPYWRITER", "write")).not.toBe(
      skillsFingerprint("PUBLISHER", "schedule"),
    );
  });
});
