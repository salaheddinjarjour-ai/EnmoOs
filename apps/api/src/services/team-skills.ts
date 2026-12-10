import type { DbClient, DbTransaction, Prisma } from "@enmo/db";
import {
  AGENT_LABEL,
  AGENT_SKILLS,
  AUDIT_ACTIONS,
  SKILL_MAX_CHARS,
  TEACH_LIMITS,
  TEACH_STANDING_RULES,
  TeachOutput,
  TeachProposalAction,
  actionKeysOf,
  agentsForSkill,
  mergeSkills,
  skillKeyFor,
  skillsForAction,
  taughtVersionLabel,
  touchesModestyRule,
  type AgentName,
  type AgentSkill,
  type ApplyTeachRequest,
  type TaughtSkill,
  type TeachInput,
  type TeachProposal,
  type TeachRequest,
  type TeamProposalDto,
  type TeamSkillDto,
  type TeamSkillsResponse,
  type TeamUploadDto,
} from "@enmo/shared";
import { z } from "zod";
import type { Deps } from "../deps";
import { conflict, notFound } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { runAgentFor } from "../orchestrator/agent-run";
import type { ServiceUser } from "./actor";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { createSkillVersion, currentSkillContent } from "./client-skill";
import { isPrismaError } from "./clients";
import { extractMaterial } from "./team-material";
import { ANYONE, type Viewer } from "./client-access";

/*
 * Teach the team (roadmap item 6). The agents' craft notes are the house catalogue
 * (@enmo/shared AGENT_SKILLS) with the team's taught versions laid over it: a TeamSkill row is one
 * version of one key, the current note of a key is its highest ACTIVE version, and a key that
 * matches a house note replaces it. Every agent run reads the merged catalogue (skillsForRun, from
 * orchestrator/agent-run.ts), so the next run after a change carries the new note and records a
 * prompt version with its fingerprint.
 *
 * An upload is one TeamUpload: the material as read, the Manager's proposals (MANAGER.teach, the
 * mock without a key) and what was applied. Auto-assign applies the Manager's own choices at once;
 * manual mode stores them as proposed and applies the person's choices later. Undo retires every
 * version the upload made, so the notes before it are current again, exactly as they were.
 */

type Db = DbClient | DbTransaction;

const AUTHOR = { select: { id: true, name: true } } as const;

/** What happened to one proposal, stored with the output on TeamUpload.proposals. */
const StoredDecision = z.object({
  index: z.int().nonnegative(),
  /** The action taken (the person's choice in manual mode); "ignore" when nothing was applied. */
  action: TeachProposalAction,
  agent: z.string(),
  /** The key written (a house note's id or a new key); "" for ignore. */
  key: z.string(),
  applied: z.boolean(),
  previousBody: z.string().nullable(),
  agents: z.array(z.string()),
  /** Why nothing was applied, when the person or the standing-rule guard set it aside. */
  note: z.string(),
});
type StoredDecision = z.infer<typeof StoredDecision>;

const StoredTeach = z.object({
  output: TeachOutput,
  decisions: z.array(StoredDecision),
});
type StoredTeach = z.infer<typeof StoredTeach>;

const UPLOAD_INCLUDE = {
  createdBy: AUTHOR,
  routedClient: { select: { id: true, name: true } },
} as const satisfies Prisma.TeamUploadInclude;

type UploadRow = Prisma.TeamUploadGetPayload<{ include: typeof UPLOAD_INCLUDE }>;

/** Uploads listed on the Team tab. */
export const TEAM_UPLOAD_LIST_MAX = 30;

/* ─── The catalogue the agents read ─────────────────────────────────────────────────────────── */

const SKILL_SELECT = {
  id: true,
  key: true,
  agent: true,
  actions: true,
  title: true,
  summary: true,
  body: true,
  version: true,
  uploadId: true,
  createdAt: true,
  createdBy: AUTHOR,
} as const satisfies Prisma.TeamSkillSelect;

type SkillRow = Prisma.TeamSkillGetPayload<{ select: typeof SKILL_SELECT }>;

/** Every ACTIVE taught version, newest version of each key first. */
async function activeRows(db: Db): Promise<SkillRow[]> {
  return db.teamSkill.findMany({
    where: { status: "ACTIVE" },
    orderBy: [{ key: "asc" }, { version: "desc" }],
    select: SKILL_SELECT,
  });
}

/** The current taught version of each key (its highest ACTIVE one). */
function currentRows(rows: readonly SkillRow[]): Map<string, SkillRow> {
  const current = new Map<string, SkillRow>();
  for (const row of rows) {
    const known = current.get(row.key);
    if (!known || row.version > known.version) current.set(row.key, row);
  }
  return current;
}

function toTaught(row: SkillRow): TaughtSkill {
  return {
    key: row.key,
    title: row.title,
    summary: row.summary,
    body: row.body,
    actions: row.actions,
    version: row.version,
  };
}

/** The catalogue as the agents read it now: the house notes with the team's versions laid over. */
export async function effectiveCatalogue(db: Db): Promise<AgentSkill[]> {
  const rows = await activeRows(db);
  return mergeSkills(AGENT_SKILLS, [...currentRows(rows).values()].map(toTaught));
}

/** The notes one agent action carries right now; what orchestrator/agent-run.ts gives the runner. */
export async function skillsForRun(
  db: Db,
  agent: AgentName,
  action: string,
): Promise<AgentSkill[]> {
  return skillsForAction(await effectiveCatalogue(db), agent, action);
}

function toSkillDto(skill: AgentSkill, row: SkillRow | undefined): TeamSkillDto {
  return {
    id: skill.id,
    title: skill.title,
    summary: skill.summary,
    version: skill.version,
    for: [...skill.for],
    agents: agentsForSkill(skill),
    body: skill.body,
    source: row ? "team" : "house",
    uploadId: row?.uploadId ?? null,
    updatedAt: row?.createdAt.toISOString() ?? null,
    addedBy: row?.createdBy ?? null,
  };
}

/** GET /team/skills: the catalogue the agents read, and the recent uploads, newest first. */
export async function listTeamSkills(db: Db, viewer: Viewer = ANYONE): Promise<TeamSkillsResponse> {
  const [rows, uploads] = await Promise.all([
    activeRows(db),
    db.teamUpload.findMany({
      // What was taught about another client's project stays with the people who see it.
      where: viewer.scope.all
        ? {}
        : { OR: [{ routedClientId: null }, { routedClientId: { in: [...viewer.scope.ids] } }] },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: TEAM_UPLOAD_LIST_MAX,
      include: UPLOAD_INCLUDE,
    }),
  ]);
  const current = currentRows(rows);
  const items = mergeSkills(AGENT_SKILLS, [...current.values()].map(toTaught)).map((skill) =>
    toSkillDto(skill, current.get(skill.id)),
  );
  return { items, uploads: uploads.map(toUploadDto) };
}

/* ─── DTOs ──────────────────────────────────────────────────────────────────────────────────── */

function storedOf(row: Pick<UploadRow, "id" | "proposals">): StoredTeach {
  return parseStored(StoredTeach, row.proposals, `TeamUpload ${row.id}.proposals`);
}

const UploadStatus = z.enum(["proposed", "applied", "undone"]);
const UploadMode = z.enum(["auto", "manual"]);
const MaterialKind = z.enum(["pdf", "docx", "md", "txt", "text"]);

export function toUploadDto(row: UploadRow): TeamUploadDto {
  const stored = storedOf(row);
  const proposals: TeamProposalDto[] = stored.output.proposals.map((proposal, index) => {
    const decision = stored.decisions.find((candidate) => candidate.index === index);
    return {
      ...proposal,
      // In manual mode the person's choice replaces the Manager's.
      action: decision?.action ?? proposal.action,
      agent: (decision?.agent as AgentName | undefined) ?? proposal.agent,
      reason: decision?.note || proposal.reason,
      index,
      applied: decision?.applied ?? false,
      previousBody: decision?.previousBody ?? null,
      agents: (decision?.agents as AgentName[] | undefined) ?? [proposal.agent],
    };
  });
  return {
    id: row.id,
    title: row.title,
    kind: parseStored(MaterialKind, row.kind, `TeamUpload ${row.id}.kind`),
    characters: row.characters,
    mode: parseStored(UploadMode, row.mode, `TeamUpload ${row.id}.mode`),
    status: parseStored(UploadStatus, row.status, `TeamUpload ${row.id}.status`),
    about: stored.output.about,
    client: row.routedClient,
    routedSkillVersion: row.routedSkillVersion,
    summary: row.summary,
    overview: stored.output.summary,
    proposals,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    appliedAt: row.appliedAt?.toISOString() ?? null,
    undoneAt: row.undoneAt?.toISOString() ?? null,
  };
}

/* ─── Teaching ──────────────────────────────────────────────────────────────────────────────── */

/** The agents an applied change reaches: an update reaches every agent the note is shared with. */
function reachOf(catalogue: readonly AgentSkill[], key: string, agent: AgentName): AgentName[] {
  const skill = catalogue.find((candidate) => candidate.id === key);
  const agents = skill ? agentsForSkill(skill) : [];
  return agents.includes(agent) ? agents : [agent, ...agents];
}

function initialDecisions(output: TeachOutput, catalogue: readonly AgentSkill[]): StoredDecision[] {
  return output.proposals.map((proposal, index) => {
    const current =
      proposal.action === "update"
        ? catalogue.find((skill) => skill.id === proposal.skillId)
        : undefined;
    return {
      index,
      action: proposal.action,
      agent: proposal.agent,
      key: proposal.action === "update" ? proposal.skillId : "",
      applied: false,
      previousBody: current?.body ?? null,
      agents:
        proposal.action === "update"
          ? reachOf(catalogue, proposal.skillId, proposal.agent)
          : [proposal.agent],
      note: "",
    };
  });
}

/**
 * POST /team/uploads: reads the material, asks the Manager what each agent should learn, stores
 * the upload and, with auto-assign, applies the Manager's choices at once. The run is recorded like
 * any other agent run (an AgentRun row per attempt, MANAGER.teach, no campaign).
 */
export async function teach(
  deps: Deps,
  user: ServiceUser,
  body: TeachRequest,
): Promise<TeamUploadDto> {
  const material = await extractMaterial(body);
  const [clients, catalogue] = await Promise.all([
    deps.prisma.client.findMany({
      where: { archivedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    effectiveCatalogue(deps.prisma),
  ]);
  const input: TeachInput = {
    material: { title: body.title, kind: material.kind, text: material.text },
    clients,
    skills: catalogue.map((skill) => ({
      id: skill.id,
      agents: agentsForSkill(skill),
      title: skill.title,
      summary: skill.summary,
      body: skill.body,
    })),
    standingRules: [...TEACH_STANDING_RULES],
  };
  const { output } = await runAgentFor(
    deps,
    "MANAGER.teach",
    input,
    { taskId: null, campaignId: null, clientId: null },
    { readerId: user.id },
  );

  const stored: StoredTeach = { output, decisions: initialDecisions(output, catalogue) };
  const created = await deps.prisma.teamUpload.create({
    data: {
      title: body.title,
      kind: material.kind,
      text: material.text,
      characters: material.characters,
      mode: body.mode,
      status: "proposed",
      proposals: stored,
      summary: proposedSummary(output, stored.decisions),
      createdById: user.id,
    },
    include: UPLOAD_INCLUDE,
  });
  if (body.mode === "manual") return toUploadDto(created);
  return applyUpload(deps, user, created.id, null);
}

/** A manual choice for one proposal: the action, and where an add may be sent instead. */
interface Choice {
  index: number;
  action: TeachProposalAction;
  agent?: AgentName | undefined;
  skillId?: string | undefined;
}

function chosenFor(
  proposal: TeachProposal,
  index: number,
  choices: readonly Choice[] | null,
): Choice {
  if (choices === null) return { index, action: proposal.action };
  const choice = choices.find((candidate) => candidate.index === index);
  // Unlisted proposals are left out; an "ignore" the person did not turn into a change stays one.
  if (!choice) return { index, action: "ignore" };
  if (proposal.action === "ignore" && choice.action !== "ignore") {
    throw conflict(`Proposal ${index + 1} has no note to apply`, { field: "choices" });
  }
  return choice;
}

/** Bullets to append when a proposed add is applied as an update of an existing note. */
function appendedBody(current: string, added: string): string {
  const lines = current
    .trim()
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const known = new Set(lines.map((line) => line.toLowerCase()));
  for (const line of added.trim().split("\n")) {
    const trimmed = line.trim();
    if (trimmed && !known.has(trimmed.toLowerCase())) lines.push(trimmed);
  }
  return lines.join("\n");
}

interface AppliedChange {
  decision: StoredDecision;
  title: string;
  linesAdded: number;
  linesRemoved: number;
}

function lineSet(body: string | null): Set<string> {
  return new Set(
    (body ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
}

/**
 * POST /team/uploads/:id/apply (manual mode), and the auto-assign step of teach(): writes one
 * TeamSkill version per chosen proposal, routes material about a client to that client's skill
 * file, and records the summary. Everything happens together or not at all. A note that touches
 * the modest-visuals rule is set aside here too, whatever the Manager or the person chose.
 */
export async function applyUpload(
  deps: Deps,
  user: ServiceUser,
  uploadId: string,
  choices: ApplyTeachRequest["choices"] | null,
): Promise<TeamUploadDto> {
  const now = deps.clock.now();
  let applied: UploadRow;
  try {
    applied = await deps.prisma.$transaction(async (tx) => {
      const upload = await tx.teamUpload.findUnique({
        where: { id: uploadId },
        include: UPLOAD_INCLUDE,
      });
      if (!upload) throw notFound("Upload");
      if (upload.status !== "proposed") {
        throw conflict(
          upload.status === "applied"
            ? "This upload was already applied"
            : "This upload was undone; upload the material again to teach from it",
        );
      }
      const stored = storedOf(upload);
      const { output } = stored;
      const rows = await activeRows(tx);
      const current = currentRows(rows);
      const catalogue = mergeSkills(AGENT_SKILLS, [...current.values()].map(toTaught));
      const taken = new Set<string>([...AGENT_SKILLS.map((s) => s.id), ...current.keys()]);
      const decisions: StoredDecision[] = [];
      const changes: AppliedChange[] = [];

      for (const [index, proposal] of output.proposals.entries()) {
        const choice = chosenFor(proposal, index, choices);
        const agent = choice.agent ?? proposal.agent;
        const base: StoredDecision = {
          index,
          action: choice.action,
          agent,
          key: "",
          applied: false,
          previousBody: null,
          agents: [agent],
          note: "",
        };
        if (choice.action === "ignore") {
          decisions.push({
            ...base,
            note: proposal.action === "ignore" ? "" : "Set aside by the team.",
          });
          continue;
        }
        if (touchesModestyRule(proposal)) {
          decisions.push({
            ...base,
            action: "ignore",
            note: "Set aside: it touches the standing modest-visuals rule, which uploads never change.",
          });
          continue;
        }
        if (choice.action === "update") {
          const key = choice.skillId ?? proposal.skillId;
          const existing = catalogue.find((skill) => skill.id === key);
          if (!existing)
            throw conflict(`"${key}" is not a note the agents carry`, { field: "choices" });
          if (!agentsForSkill(existing).includes(agent)) {
            throw conflict(`${AGENT_LABEL[agent]} does not carry "${existing.title}"`, {
              field: "choices",
            });
          }
          // A proposed update is the complete new body; a proposed add sent to an existing note
          // appends its bullets.
          const body =
            proposal.action === "update" && key === proposal.skillId
              ? proposal.body.trim()
              : appendedBody(existing.body, proposal.body);
          const previous = current.get(key);
          const row = await tx.teamSkill.create({
            data: {
              key,
              agent,
              actions: [...existing.for],
              title: existing.title,
              summary: existing.summary,
              body,
              version: (previous?.version ?? 0) + 1,
              status: "ACTIVE",
              uploadId: upload.id,
              createdById: user.id,
            },
            select: SKILL_SELECT,
          });
          current.set(key, row);
          const decision: StoredDecision = {
            ...base,
            key,
            applied: true,
            previousBody: existing.body,
            agents: reachOf(catalogue, key, agent),
          };
          decisions.push(decision);
          const before = lineSet(existing.body);
          const after = lineSet(body);
          changes.push({
            decision,
            title: existing.title,
            linesAdded: [...after].filter((line) => !before.has(line)).length,
            linesRemoved: [...before].filter((line) => !after.has(line)).length,
          });
          continue;
        }
        // add
        const title = proposal.title.trim();
        const key = skillKeyFor(title, taken);
        taken.add(key);
        const row = await tx.teamSkill.create({
          data: {
            key,
            agent,
            actions: actionKeysOf(agent),
            title,
            summary: proposal.summary.trim(),
            body: proposal.body.trim(),
            version: 1,
            status: "ACTIVE",
            uploadId: upload.id,
            createdById: user.id,
          },
          select: SKILL_SELECT,
        });
        current.set(key, row);
        const decision: StoredDecision = { ...base, key, applied: true, agents: [agent] };
        decisions.push(decision);
        changes.push({
          decision,
          title,
          linesAdded: lineSet(proposal.body).size,
          linesRemoved: 0,
        });
      }

      // Material about one client goes to that client's skill file, as a new version.
      let routed: { clientId: string; clientName: string; version: number | null } | null = null;
      if (output.about === "client" && output.clientId) {
        const client = await tx.client.findUnique({
          where: { id: output.clientId },
          select: { id: true, name: true, archivedAt: true },
        });
        if (client && client.archivedAt === null) {
          const version = await routeToClient(tx, user, client.id, upload, now);
          routed = { clientId: client.id, clientName: client.name, version };
        } else if (client) {
          routed = { clientId: client.id, clientName: client.name, version: null };
        }
      }

      const summary = appliedSummary(changes, decisions, output, routed);
      const next: StoredTeach = { output, decisions };
      await recordAudit(tx, {
        actorId: user.id,
        ip: user.ip,
        action: AUDIT_ACTIONS.teamTeach,
        entityType: AUDIT_ENTITY.teamUpload,
        entityId: upload.id,
        data: {
          title: upload.title,
          kind: upload.kind,
          mode: upload.mode,
          applied: changes.map((change) => change.decision.key),
          ...(routed ? { routedClientId: routed.clientId } : {}),
        },
      });
      return tx.teamUpload.update({
        where: { id: upload.id },
        data: {
          status: "applied",
          appliedAt: now,
          summary,
          proposals: next,
          routedClientId: routed?.clientId ?? null,
          routedSkillVersion: routed?.version ?? null,
        },
        include: UPLOAD_INCLUDE,
      });
    });
  } catch (error) {
    // Two teachings at once took the same version number of one note: one of them must retry.
    if (isPrismaError(error, "P2002")) {
      throw conflict("The team's notes changed while this was applied. Try again.");
    }
    throw error;
  }
  return toUploadDto(applied);
}

/** The heading the Team tab's material gets in a client's skill file. */
export const CLIENT_ROUTE_HEADING = "## From the team";

/**
 * Appends the material to the client's skill file as a new version, trimmed to what fits under
 * SKILL_MAX_CHARS. Null when nothing fits (a full file): the summary says so.
 */
async function routeToClient(
  tx: DbTransaction,
  user: ServiceUser,
  clientId: string,
  upload: Pick<UploadRow, "title" | "text" | "createdAt">,
  now: Date,
): Promise<number | null> {
  const before = (await currentSkillContent(tx, clientId)) ?? "";
  const heading = `${CLIENT_ROUTE_HEADING}: ${upload.title} (${now.toISOString().slice(0, 10)})`;
  const room = SKILL_MAX_CHARS - before.length - heading.length - 4;
  if (room < 80) return null;
  const excerpt =
    upload.text.length > room ? `${upload.text.slice(0, room - 1).trimEnd()}…` : upload.text;
  const content = `${before.trimEnd()}${before.trim() ? "\n\n" : ""}${heading}\n${excerpt}`.trim();
  const { skill } = await createSkillVersion(tx, {
    clientId,
    content,
    source: "MANUAL",
    note: `From the Team tab: ${upload.title}`,
    actor: { id: user.id, ip: user.ip },
  });
  return skill.version;
}

/**
 * POST /team/uploads/:id/undo: takes the whole upload back. Every TeamSkill version it made is
 * retired, so the version before each (or the house note) is current again, exactly as it was. A
 * client skill file it wrote to goes back to the version before, as a new version, unless someone
 * saved the file since (then it is left alone and the summary says so).
 */
export async function undoUpload(
  deps: Deps,
  user: ServiceUser,
  uploadId: string,
): Promise<TeamUploadDto> {
  const now = deps.clock.now();
  const row = await deps.prisma.$transaction(async (tx) => {
    const upload = await tx.teamUpload.findUnique({
      where: { id: uploadId },
      include: UPLOAD_INCLUDE,
    });
    if (!upload) throw notFound("Upload");
    if (upload.status !== "applied") {
      throw conflict(
        upload.status === "undone" ? "This upload was already undone" : "Nothing was applied yet",
      );
    }
    const { count } = await tx.teamSkill.updateMany({
      where: { uploadId: upload.id, status: "ACTIVE" },
      data: { status: "RETIRED", retiredAt: now },
    });

    let fileNote = "";
    if (upload.routedClientId && upload.routedSkillVersion !== null) {
      const latest = await tx.clientSkill.findFirst({
        where: { clientId: upload.routedClientId },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      if (latest?.version === upload.routedSkillVersion) {
        const previous =
          upload.routedSkillVersion > 1
            ? await tx.clientSkill.findUnique({
                where: {
                  clientId_version: {
                    clientId: upload.routedClientId,
                    version: upload.routedSkillVersion - 1,
                  },
                },
                select: { content: true },
              })
            : null;
        await createSkillVersion(tx, {
          clientId: upload.routedClientId,
          content: previous?.content ?? "",
          source: "MANUAL",
          note: `Undo of the Team tab upload: ${upload.title}`,
          actor: { id: user.id, ip: user.ip },
        });
        fileNote = ` ${upload.routedClient?.name ?? "The client"}'s skill file is back to the version before.`;
      } else {
        fileNote = ` ${upload.routedClient?.name ?? "The client"}'s skill file was saved since, so it was left as it is.`;
      }
    }

    await recordAudit(tx, {
      actorId: user.id,
      ip: user.ip,
      action: AUDIT_ACTIONS.teamTeachUndo,
      entityType: AUDIT_ENTITY.teamUpload,
      entityId: upload.id,
      data: { title: upload.title, retired: count },
    });
    return tx.teamUpload.update({
      where: { id: upload.id },
      data: {
        status: "undone",
        undoneAt: now,
        summary: `Undone: ${count === 0 ? "no note" : count === 1 ? "one note" : `${count} notes`} back to ${count === 1 ? "what it was" : "what they were"}.${fileNote}`,
      },
      include: UPLOAD_INCLUDE,
    });
  });
  return toUploadDto(row);
}

/* ─── The summary paragraph ─────────────────────────────────────────────────────────────────── */

function names(agents: readonly string[]): string {
  const labels = agents.map((agent) => AGENT_LABEL[agent as AgentName] ?? agent);
  if (labels.length <= 1) return labels[0] ?? "";
  return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

function lines(count: number): string {
  return `${count} ${count === 1 ? "line" : "lines"}`;
}

/** Before anything is applied (manual mode): what is proposed, in a sentence. */
export function proposedSummary(output: TeachOutput, decisions: readonly StoredDecision[]): string {
  if (output.about === "client") {
    return "This material is about one client. Confirm to add it to that client's skill file; no agent's notes change.";
  }
  const changes = decisions.filter((decision) => decision.action !== "ignore");
  if (changes.length === 0) return "Nothing to teach: the Manager proposes no change.";
  const agents = [...new Set(changes.flatMap((decision) => decision.agents))];
  return `Proposed: ${changes.length === 1 ? "one change" : `${changes.length} changes`} for ${names(agents)}. Nothing has changed yet.`;
}

/** After applying: who learned what, and what was set aside, in one paragraph. */
export function appliedSummary(
  changes: readonly AppliedChange[],
  decisions: readonly StoredDecision[],
  output: TeachOutput,
  routed: { clientName: string; version: number | null } | null,
): string {
  const parts: string[] = [];
  if (routed) {
    parts.push(
      routed.version === null
        ? `About ${routed.clientName}, but its skill file is full; nothing was written.`
        : `About ${routed.clientName}: added to its skill file as version ${routed.version}. No agent's notes changed.`,
    );
  } else if (output.about === "client") {
    parts.push("About a client that is archived or gone; nothing was written.");
  }
  for (const change of changes) {
    const who = names(change.decision.agents);
    if (change.decision.action === "add") {
      parts.push(`${who}: added "${change.title}" (${lines(change.linesAdded)}).`);
    } else {
      const delta = [
        change.linesAdded > 0 ? `+${lines(change.linesAdded)}` : null,
        change.linesRemoved > 0 ? `-${lines(change.linesRemoved)}` : null,
      ]
        .filter(Boolean)
        .join(", ");
      parts.push(`${who}: updated "${change.title}"${delta ? ` (${delta})` : ""}.`);
    }
  }
  const aside = decisions.filter((decision) => decision.action === "ignore");
  if (aside.length > 0) {
    const reasons = [
      ...new Set(
        aside.map((decision) => {
          const proposal = output.proposals[decision.index];
          return (decision.note || proposal?.reason || "").trim().replace(/\.$/, "");
        }),
      ),
    ].filter(Boolean);
    parts.push(
      `${aside.length === 1 ? "One note" : `${aside.length} notes`} set aside${reasons.length > 0 ? `: ${reasons.slice(0, 2).join("; ")}` : ""}.`,
    );
  }
  if (parts.length === 0) parts.push("Nothing changed.");
  return parts.join(" ");
}

/** For the API tests and the Team tab: the label a taught version shows. */
export { taughtVersionLabel, TEACH_LIMITS };
