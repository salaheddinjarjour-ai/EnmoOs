import {
  AGENT_LABEL,
  TEACH_LIMITS,
  touchesModestyRule,
  type AgentName,
  type TeachInput,
  type TeachOutput,
  type TeachProposal,
} from "@enmo/shared";
import { clip, joinList, sentence } from "./text";

/*
 * MockLlm's MANAGER.teach: deterministic proposals from the material's own lines, so the Team tab's
 * browser test and the API suite run without a key. The rules are the prompt's, made mechanical:
 * a line about captions goes to the Copywriter, about shots to the Visual Director, and so on; a
 * note whose title the agent already carries is rewritten (the material's bullets appended), any
 * other is added; a line that names a client routes the whole upload to that client; a line that
 * touches the modest-visuals rule is set aside with the rule named.
 */

/** The same upload, however often it is asked. */
export function teachSubject(input: TeachInput): unknown {
  return [input.material.kind, input.material.title, input.material.text];
}

/** Which agent a line concerns, by the words in it; the first match wins. */
const AGENT_WORDS: readonly [AgentName, readonly string[]][] = [
  [
    "COPYWRITER",
    ["caption", "hashtag", "alt text", "script", "voiceover", "call to action", "cta"],
  ],
  ["VISUAL_DIRECTOR", ["shot", "frame", "light", "render", "prompt", "take", "camera", "lens"]],
  ["ADAPTER", ["crop", "safe area", "overlay", "variant", "aspect", "scrim"]],
  ["PUBLISHER", ["slot", "schedule", "publish", "posting time", "cadence"]],
  ["MEDIA_BUYER", ["budget", "ad set", "cpa", "roas", "audience", "placement", "bid"]],
  ["ANALYST", ["baseline", "metric", "benchmark", "report", "watch time", "retention"]],
  ["STRATEGIST", ["angle", "pillar", "hook", "campaign", "message"]],
  ["MANAGER", ["brief", "plan", "qa", "quality", "profile", "approval"]],
];

const BULLET = /^(?:[-*•]\s+|\d+[.)]\s+)/;

interface Material {
  title: string;
  bullets: string[];
}

/** The title and the teaching lines of the material: bullets as written, else its sentences. */
export function readMaterial(input: TeachInput["material"]): Material {
  const lines = input.text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const first = lines[0] ?? "";
  const heading = first.replace(/^#+\s*/, "");
  // A short first line that is not a sentence is the title; a sentence is already the material.
  const titled =
    !BULLET.test(first) && heading.length <= TEACH_LIMITS.titleMaxChars && !/[.!?]$/.test(heading);
  const title = (titled ? heading : input.title.replace(/\.[a-z0-9]+$/i, "")).trim() || "Notes";
  const body = titled ? lines.slice(1) : lines;
  const bulletLines = body
    .filter((line) => BULLET.test(line))
    .map((line) => line.replace(BULLET, ""));
  const bullets =
    bulletLines.length > 0
      ? bulletLines
      : body
          .filter((line) => !/^#+\s/.test(line))
          .join(" ")
          .split(/(?<=[.!?])\s+/)
          .map((part) => part.trim())
          .filter((part) => part.length > 12);
  return { title, bullets: bullets.slice(0, 8).map((line) => sentence(clip(line, 240))) };
}

function agentFor(line: string): AgentName | null {
  const lower = line.toLowerCase();
  for (const [agent, words] of AGENT_WORDS) {
    if (words.some((word) => lower.includes(word))) return agent;
  }
  return null;
}

/** A client the material names, by name (whole word, any casing). */
function clientNamed(input: TeachInput): TeachInput["clients"][number] | null {
  const text = input.material.text.toLowerCase();
  return (
    input.clients.find((client) => {
      const name = client.name.trim().toLowerCase();
      return name.length >= 3 && text.includes(name);
    }) ?? null
  );
}

function appendBullets(body: string, bullets: readonly string[]): string {
  const current = body
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const known = new Set(current.map((line) => line.replace(/^- /, "").toLowerCase()));
  const added = bullets.filter((line) => !known.has(line.toLowerCase())).map((line) => `- ${line}`);
  return [...current, ...added].join("\n");
}

export function mockTeach(input: TeachInput): TeachOutput {
  const material = readMaterial(input.material);
  const client = clientNamed(input);
  if (client) {
    return {
      summary: `This is about ${client.name}, not about the craft: it belongs in that client's skill file, where every agent reads it when it works for ${client.name}.`,
      about: "client",
      clientId: client.id,
      proposals: [],
    };
  }

  const proposals: TeachProposal[] = [];
  const aside = material.bullets.filter((line) => touchesModestyRule({ title: "", body: line }));
  const teaching = material.bullets.filter((line) => !aside.includes(line));
  if (aside.length > 0) {
    proposals.push({
      agent: "VISUAL_DIRECTOR",
      action: "ignore",
      skillId: "",
      title: "",
      summary: "",
      body: "",
      reason:
        "It contradicts the standing modest-visuals rule (no uncovered hair, no short or revealing clothing), which uploads never weaken.",
    });
  }

  // A document with a title is one lesson: the note that title names (or the words in it) decides
  // the agent for every line. Untitled lists are routed line by line.
  const titleKey = material.title.toLowerCase();
  const titled = input.skills.find((skill) => skill.title.trim().toLowerCase() === titleKey);
  const titleAgent = titled ? (titled.agents[0] ?? null) : agentFor(material.title);
  const byAgent = new Map<AgentName, string[]>();
  for (const line of teaching) {
    const agent = titleAgent ?? agentFor(line);
    if (!agent) continue;
    byAgent.set(agent, [...(byAgent.get(agent) ?? []), line]);
  }

  for (const [agent, lines] of byAgent) {
    const existing = input.skills.find(
      (skill) => skill.agents.includes(agent) && skill.title.trim().toLowerCase() === titleKey,
    );
    if (existing) {
      proposals.push({
        agent,
        action: "update",
        skillId: existing.id,
        title: existing.title,
        summary: existing.summary,
        body: clip(appendBullets(existing.body, lines), TEACH_LIMITS.bodyMaxChars),
        reason: `The material adds ${lines.length === 1 ? "a line" : `${lines.length} lines`} to a note the ${AGENT_LABEL[agent]} already carries.`,
      });
    } else {
      proposals.push({
        agent,
        action: "add",
        skillId: "",
        title: clip(material.title, TEACH_LIMITS.titleMaxChars),
        summary: clip(
          `What the team learned about ${material.title.toLowerCase()}.`,
          TEACH_LIMITS.summaryMaxChars,
        ),
        body: clip(lines.map((line) => `- ${line}`).join("\n"), TEACH_LIMITS.bodyMaxChars),
        reason: `No note the ${AGENT_LABEL[agent]} carries covers this.`,
      });
    }
  }

  if (proposals.length === 0) {
    proposals.push({
      agent: "MANAGER",
      action: "ignore",
      skillId: "",
      title: "",
      summary: "",
      body: "",
      reason: "Nothing in it changes how an agent works.",
    });
  }

  const changed = proposals.filter((proposal) => proposal.action !== "ignore");
  const names = [...new Set(changed.map((proposal) => AGENT_LABEL[proposal.agent]))];
  const summary =
    changed.length === 0
      ? `Read "${material.title}": nothing in it changes how an agent works${aside.length > 0 ? ", and part of it would weaken the modest-visuals rule" : ""}.`
      : `Read "${material.title}" (${material.bullets.length} ${material.bullets.length === 1 ? "line" : "lines"}) and proposed ${changed.length === 1 ? "one change" : `${changed.length} changes`} for ${joinList(names)}${aside.length > 0 ? "; one part would weaken the modest-visuals rule and is set aside" : ""}.`;
  return {
    summary: clip(summary, TEACH_LIMITS.overviewMaxChars),
    about: "house",
    clientId: "",
    proposals,
  };
}

export function narrateTeach(input: TeachInput, output: object): string {
  const result = output as Partial<TeachOutput>;
  const material = readMaterial(input.material);
  const proposals = Array.isArray(result.proposals) ? result.proposals : [];
  const changes = proposals.filter((proposal) => proposal.action !== "ignore").length;
  return [
    `Reading "${material.title}" (${input.material.kind}): ${material.bullets.length} ${material.bullets.length === 1 ? "line" : "lines"} that could teach someone something, against the ${input.skills.length} notes the team carries.`,
    result.about === "client"
      ? "It is about one client, so it goes to that client's skill file rather than to an agent."
      : `Giving each line to the agent that does that work: ${changes === 0 ? "nothing here changes how an agent works" : `${changes} ${changes === 1 ? "change" : "changes"}, rewriting a note where the agent already has one`}.`,
  ].join("\n\n");
}
