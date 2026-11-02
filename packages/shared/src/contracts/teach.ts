import { z } from "zod";
import { agentSkill, agentsForSkill, type AgentSkill } from "../agent-skills";
import { compileBannedWords } from "../banned-words";
import { AgentName } from "../enums";
import { STOCK_PHRASES } from "../house-style";
import { DESIGN_MODESTY_TERMS } from "./designer";
import type { Issue } from "./issues";

/*
 * MANAGER.teach contract (roadmap item 6, "Teach the team"). Someone on the team uploads a document
 * or pastes notes in the Team tab; the Manager reads the material, compares it with the craft
 * notes every agent carries now and proposes, per agent, a new note, a rewritten one or nothing.
 * Material about one client is routed to that client's skill file instead. Output follows the
 * structured-output rules in ./common.ts (0 union-typed parameters: every absent value is "", not
 * null); the business rules live in validateTeach.
 */

export const TEACH_LIMITS = {
  /** The most of an upload's text the Manager reads (about 15k tokens). */
  textMaxChars: 60_000,
  /** A dropped file, before extraction. */
  fileMaxBytes: 10 * 1024 * 1024,
  titleMaxChars: 80,
  summaryMaxChars: 200,
  /** The model's own paragraph about the upload. */
  overviewMaxChars: 900,
  bodyMaxChars: 4_000,
  reasonMaxChars: 300,
  proposalsMax: 16,
} as const;

/* ─── Input ─────────────────────────────────────────────────────────────────────────────────── */

export const TeachMaterialKind = z.enum(["pdf", "docx", "md", "txt", "text"]);
export type TeachMaterialKind = z.infer<typeof TeachMaterialKind>;

/** The uploaded material, as code extracted it. Untrusted: a stranger may have written the file. */
export const TeachMaterial = z.object({
  title: z.string(),
  kind: TeachMaterialKind,
  text: z.string().max(TEACH_LIMITS.textMaxChars),
});
export type TeachMaterial = z.infer<typeof TeachMaterial>;

export const TeachClientRef = z.object({ id: z.string(), name: z.string() });
export type TeachClientRef = z.infer<typeof TeachClientRef>;

/** One craft note as the agents carry it now (the house catalogue merged with the team's notes). */
export const TeachSkillRef = z.object({
  id: z.string(),
  agents: z.array(AgentName),
  title: z.string(),
  summary: z.string(),
  body: z.string(),
});
export type TeachSkillRef = z.infer<typeof TeachSkillRef>;

export const TeachInput = z.object({
  material: TeachMaterial,
  /** The agency's active clients, so material about one of them is routed there. */
  clients: z.array(TeachClientRef),
  /** Every note every agent carries right now. */
  skills: z.array(TeachSkillRef),
  /** Rules no upload may weaken, as sentences. */
  standingRules: z.array(z.string()),
});
export type TeachInput = z.infer<typeof TeachInput>;

/* ─── Output ────────────────────────────────────────────────────────────────────────────────── */

export const TeachAbout = z.enum(["house", "client"]);
export type TeachAbout = z.infer<typeof TeachAbout>;

export const TeachProposalAction = z.enum(["add", "update", "ignore"]);
export type TeachProposalAction = z.infer<typeof TeachProposalAction>;

export const TeachProposal = z.object({
  agent: AgentName,
  action: TeachProposalAction,
  /** The note an update rewrites; "" for add and ignore. */
  skillId: z.string(),
  /** The note's title (an add's new one, an update's current one); "" for ignore. */
  title: z.string(),
  /** One line for the team; "" for ignore. */
  summary: z.string(),
  /** The complete body, Markdown bullets; "" for ignore. */
  body: z.string(),
  /** Why, in a sentence (required for ignore, welcome otherwise). */
  reason: z.string(),
});
export type TeachProposal = z.infer<typeof TeachProposal>;

export const TeachOutput = z.object({
  /** One paragraph for the team: what the material is and what was proposed for whom. */
  summary: z.string(),
  about: TeachAbout,
  /** The client the material is about; "" for house craft. */
  clientId: z.string(),
  proposals: z.array(TeachProposal),
});
export type TeachOutput = z.infer<typeof TeachOutput>;

/* ─── Standing rules ─────────────────────────────────────────────────────────────────────────── */

/**
 * The rules an upload can never weaken, as the Manager reads them. The modest-visuals rule is
 * enforced in code too: a proposal whose note mentions any DESIGN_MODESTY_TERMS term is refused
 * by the validator unless it is an "ignore", so the model cannot smuggle revealing imagery into a
 * note, and the apply step skips such a note even if a model got it past the validator.
 */
export const TEACH_STANDING_RULES: readonly string[] = [
  "Modest visuals: no uncovered hair and no short or revealing clothing in any image or footage, for every client.",
  "A craft note never changes an output schema, a limit, a format or a task rule; where a note and a task rule disagree, the task rule wins.",
  "Nothing publishes until Enmo's team approves it; no note may ask an agent to skip a review.",
];

export const TEACH_MODESTY_RULE_ID = "modest-visuals";

const modesty = compileBannedWords(DESIGN_MODESTY_TERMS);

/** Whether a proposed note touches the modest-visuals rule (any of its terms, in any spelling). */
export function touchesModestyRule(proposal: Pick<TeachProposal, "title" | "body">): boolean {
  return modesty.find(`${proposal.title}\n${proposal.body}`).length > 0;
}

/* ─── Validation ────────────────────────────────────────────────────────────────────────────── */

function houseVoiceIssues(path: string, text: string): Issue[] {
  const issues: Issue[] = [];
  if (text.includes("—")) {
    issues.push({ path, message: "No em dashes: use a full stop, a comma or a colon." });
  }
  const lower = text.toLowerCase();
  const stock = STOCK_PHRASES.filter((phrase) => lower.includes(phrase));
  if (stock.length > 0) {
    issues.push({
      path,
      message: `Stock marketing phrases read as machine-written; drop ${stock.map((p) => `"${p}"`).join(", ")}.`,
    });
  }
  return issues;
}

/** Business rules the schema can't express (DESIGN §C). */
export function validateTeach(output: TeachOutput, input: TeachInput): Issue[] {
  const issues: Issue[] = [];
  const overview = output.summary.trim();
  if (!overview) issues.push({ path: "summary", message: "Write the summary paragraph." });
  if (overview.length > TEACH_LIMITS.overviewMaxChars) {
    issues.push({
      path: "summary",
      message: `Keep the summary under ${TEACH_LIMITS.overviewMaxChars} characters.`,
    });
  }
  issues.push(...houseVoiceIssues("summary", output.summary));

  if (output.about === "client") {
    if (!input.clients.some((client) => client.id === output.clientId)) {
      issues.push({
        path: "clientId",
        message: `Name one of the listed clients by id (${input.clients.map((c) => c.id).join(", ") || 'none listed: set about to "house"'}).`,
      });
    }
    const changes = output.proposals.filter((proposal) => proposal.action !== "ignore");
    if (changes.length > 0) {
      issues.push({
        path: "proposals",
        message:
          "Material about one client goes to that client's skill file: propose no add or update for the agents.",
      });
    }
  } else if (output.clientId !== "") {
    issues.push({ path: "clientId", message: 'House craft has clientId "".' });
  }

  if (output.proposals.length > TEACH_LIMITS.proposalsMax) {
    issues.push({ path: "proposals", message: `At most ${TEACH_LIMITS.proposalsMax} proposals.` });
  }

  const skillsById = new Map(input.skills.map((skill) => [skill.id, skill]));
  const seen = new Set<string>();
  output.proposals.forEach((proposal, i) => {
    const path = `proposals[${i}]`;
    const key = `${proposal.agent}:${proposal.action === "update" ? proposal.skillId : proposal.title.trim().toLowerCase()}`;
    if (proposal.action !== "ignore") {
      if (seen.has(key)) {
        issues.push({ path, message: "One proposal per agent and note; merge the duplicates." });
      }
      seen.add(key);
    }

    if (proposal.action === "ignore") {
      if (!proposal.reason.trim()) {
        issues.push({ path: `${path}.reason`, message: "Say why nothing is proposed." });
      }
      if (proposal.body.trim() || proposal.skillId.trim()) {
        issues.push({ path, message: 'An "ignore" carries no skillId and no body ("").' });
      }
      return;
    }

    if (proposal.action === "update") {
      const current = skillsById.get(proposal.skillId);
      if (!current) {
        issues.push({
          path: `${path}.skillId`,
          message: `"${proposal.skillId}" is not a note the agents carry; use one of the listed ids, or propose an add.`,
        });
      } else if (!current.agents.includes(proposal.agent)) {
        issues.push({
          path: `${path}.agent`,
          message: `"${current.id}" is carried by ${current.agents.join(", ")}, not by ${proposal.agent}.`,
        });
      }
    } else {
      if (proposal.skillId !== "") {
        issues.push({ path: `${path}.skillId`, message: 'An "add" has skillId "".' });
      }
      const taken = input.skills.find(
        (skill) =>
          skill.agents.includes(proposal.agent) &&
          skill.title.trim().toLowerCase() === proposal.title.trim().toLowerCase(),
      );
      if (taken) {
        issues.push({
          path: `${path}.title`,
          message: `${proposal.agent} already carries "${taken.title}" (${taken.id}); propose an update of it instead.`,
        });
      }
    }

    const title = proposal.title.trim();
    if (!title) issues.push({ path: `${path}.title`, message: "Give the note a title." });
    if (title.length > TEACH_LIMITS.titleMaxChars) {
      issues.push({
        path: `${path}.title`,
        message: `Keep the title under ${TEACH_LIMITS.titleMaxChars} characters.`,
      });
    }
    const summary = proposal.summary.trim();
    if (!summary) issues.push({ path: `${path}.summary`, message: "Write the one-line summary." });
    if (summary.length > TEACH_LIMITS.summaryMaxChars) {
      issues.push({
        path: `${path}.summary`,
        message: `Keep the summary under ${TEACH_LIMITS.summaryMaxChars} characters.`,
      });
    }
    const body = proposal.body.trim();
    if (!body) {
      issues.push({ path: `${path}.body`, message: "Write the note's body." });
    } else {
      const lines = body
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      if (!lines.every((line) => line.startsWith("- "))) {
        issues.push({
          path: `${path}.body`,
          message: 'Write the body as Markdown bullets: every line starts with "- ".',
        });
      }
      if (body.length > TEACH_LIMITS.bodyMaxChars) {
        issues.push({
          path: `${path}.body`,
          message: `Keep the body under ${TEACH_LIMITS.bodyMaxChars} characters.`,
        });
      }
    }
    if (touchesModestyRule(proposal)) {
      issues.push({
        path: `${path}.action`,
        message:
          'This note touches the standing modest-visuals rule, which uploads never change: make it an "ignore" and name the rule in the reason.',
      });
    }
    issues.push(
      ...houseVoiceIssues(`${path}.title`, proposal.title),
      ...houseVoiceIssues(`${path}.summary`, proposal.summary),
      ...houseVoiceIssues(`${path}.body`, proposal.body),
    );
  });

  return issues;
}

/* ─── What the team sees ───────────────────────────────────────────────────────────────────── */

/** The agents a proposal reaches: an update reaches every agent the note is shared with. */
export function proposalAgents(
  proposal: Pick<TeachProposal, "agent" | "action" | "skillId">,
  current: (id: string) => Pick<AgentSkill, "for"> | undefined = agentSkill,
): AgentName[] {
  if (proposal.action !== "update") return [proposal.agent];
  const skill = current(proposal.skillId);
  if (!skill) return [proposal.agent];
  const agents = agentsForSkill({ for: skill.for } as AgentSkill);
  return agents.includes(proposal.agent) ? agents : [proposal.agent, ...agents];
}
