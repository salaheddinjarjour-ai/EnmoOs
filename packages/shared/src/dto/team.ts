import { z } from "zod";
import { AgentName, TaskStatus } from "../enums";
import {
  TEACH_LIMITS,
  TeachAbout,
  TeachMaterialKind,
  TeachProposal,
  TeachProposalAction,
} from "../contracts/teach";
import { Id, IsoDateTime, NamedRef } from "./common";

/*
 * The Team tab's API (roadmap items 5 and 6): the craft notes the agents carry now (the house
 * catalogue merged with the team's uploads), teaching the team, and the live activity the agent
 * map draws.
 */

/* ─── Skills (item 6) ───────────────────────────────────────────────────────────────────────── */

export const TeamSkillSource = z.enum(["house", "team"]);
export type TeamSkillSource = z.infer<typeof TeamSkillSource>;

/** One craft note as the agents read it now, house or taught. */
export const TeamSkillDto = z.object({
  id: z.string(),
  title: z.string(),
  summary: z.string(),
  /** "v2" for a house note; "team v3" for a taught version. */
  version: z.string(),
  /** The `${agent}.${action}` keys whose prompt carries it. */
  for: z.array(z.string()),
  agents: z.array(AgentName),
  body: z.string(),
  source: TeamSkillSource,
  /** The upload a taught version came from. */
  uploadId: Id.nullable(),
  updatedAt: IsoDateTime.nullable(),
  addedBy: NamedRef.nullable(),
});
export type TeamSkillDto = z.infer<typeof TeamSkillDto>;

export const TeamUploadMode = z.enum(["auto", "manual"]);
export type TeamUploadMode = z.infer<typeof TeamUploadMode>;

export const TeamUploadStatus = z.enum(["proposed", "applied", "undone"]);
export type TeamUploadStatus = z.infer<typeof TeamUploadStatus>;

/** A proposal as reviewed: the triage's, plus what happened to it. */
export const TeamProposalDto = TeachProposal.extend({
  index: z.int().nonnegative(),
  applied: z.boolean(),
  /** For an update: the body before it, so the change shows as a diff. */
  previousBody: z.string().nullable(),
  /** The agents the change reaches (an update reaches every agent the note is shared with). */
  agents: z.array(AgentName),
});
export type TeamProposalDto = z.infer<typeof TeamProposalDto>;

export const TeamUploadDto = z.object({
  id: Id,
  title: z.string(),
  kind: TeachMaterialKind,
  characters: z.int().nonnegative(),
  mode: TeamUploadMode,
  status: TeamUploadStatus,
  about: TeachAbout,
  /** The client the material was routed to, when it was about one. */
  client: NamedRef.nullable(),
  /** The client skill-file version the material was written into. */
  routedSkillVersion: z.int().positive().nullable(),
  /** One paragraph: what changed and for whom (or what is proposed). */
  summary: z.string(),
  /** The Manager's own paragraph about the material. */
  overview: z.string(),
  proposals: z.array(TeamProposalDto),
  createdBy: NamedRef.nullable(),
  createdAt: IsoDateTime,
  appliedAt: IsoDateTime.nullable(),
  undoneAt: IsoDateTime.nullable(),
});
export type TeamUploadDto = z.infer<typeof TeamUploadDto>;

/** GET /v1/team/skills */
export const TeamSkillsResponse = z.object({
  items: z.array(TeamSkillDto),
  /** Newest first. */
  uploads: z.array(TeamUploadDto),
});
export type TeamSkillsResponse = z.infer<typeof TeamSkillsResponse>;

/** Base64 grows a file by a third; the cap leaves room for that. */
const BASE64_MAX = Math.ceil((TEACH_LIMITS.fileMaxBytes * 4) / 3) + 4;

/**
 * POST /v1/team/uploads → TeamUploadDto. Pasted text (`text`, kind "text", "md" or "txt") or a
 * dropped file (`contentBase64`, any kind). Auto-assign applies the proposals at once.
 */
export const TeachRequest = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: TeachMaterialKind,
    text: z
      .string()
      .max(TEACH_LIMITS.textMaxChars * 4)
      .optional(),
    contentBase64: z.string().max(BASE64_MAX).optional(),
    mode: TeamUploadMode.default("auto"),
  })
  .refine(
    (body) => (body.text === undefined) !== (body.contentBase64 === undefined),
    "Send either text or contentBase64",
  );
export type TeachRequest = z.infer<typeof TeachRequest>;
export type TeachRequestInput = z.input<typeof TeachRequest>;

/** POST /v1/team/uploads/:id/apply → TeamUploadDto (manual mode): the person's choices per proposal. */
export const ApplyTeachRequest = z.object({
  choices: z.array(
    z.object({
      index: z.int().nonnegative(),
      action: TeachProposalAction,
    }),
  ),
});
export type ApplyTeachRequest = z.infer<typeof ApplyTeachRequest>;

/* ─── Activity (item 5) ─────────────────────────────────────────────────────────────────────── */

/** GET /v1/team/activity?clientId=&campaignId= */
export const TeamActivityQuery = z.object({
  clientId: Id.optional(),
  campaignId: Id.optional(),
});
export type TeamActivityQuery = z.infer<typeof TeamActivityQuery>;

/** A task that is live (or just finished), with where it belongs. */
export const TeamTaskDto = z.object({
  id: Id,
  agent: AgentName,
  action: z.string(),
  status: TaskStatus,
  postRef: z.string().nullable(),
  campaignId: Id,
  campaignName: z.string(),
  clientId: Id.nullable(),
  clientName: z.string().nullable(),
  queuedAt: IsoDateTime.nullable(),
  startedAt: IsoDateTime.nullable(),
  finishedAt: IsoDateTime.nullable(),
  updatedAt: IsoDateTime,
});
export type TeamTaskDto = z.infer<typeof TeamTaskDto>;

/** A task that became ready: its upstream agent handed it the work at `at`. */
export const TeamHandoffDto = z.object({
  /** The receiving task's id, so a handoff animates once. */
  id: Id,
  from: AgentName,
  to: AgentName,
  at: IsoDateTime,
  campaignId: Id,
  postRef: z.string().nullable(),
});
export type TeamHandoffDto = z.infer<typeof TeamHandoffDto>;

export const TeamRunStepDto = z.object({
  taskId: Id,
  agent: AgentName,
  action: z.string(),
  postRef: z.string().nullable(),
  status: TaskStatus,
  /** The agents whose tasks this one waited for. */
  from: z.array(AgentName),
  startedAt: IsoDateTime.nullable(),
  finishedAt: IsoDateTime.nullable(),
});
export type TeamRunStepDto = z.infer<typeof TeamRunStepDto>;

/** The last approved plan's run, for the replay. */
export const TeamLastRunDto = z.object({
  campaignId: Id,
  campaignName: z.string(),
  clientName: z.string().nullable(),
  approvedAt: IsoDateTime.nullable(),
  startedAt: IsoDateTime.nullable(),
  finishedAt: IsoDateTime.nullable(),
  /** In the order the tasks started (those that never started last, in plan order). */
  steps: z.array(TeamRunStepDto),
});
export type TeamLastRunDto = z.infer<typeof TeamLastRunDto>;

export const TeamCampaignRef = z.object({
  id: Id,
  name: z.string(),
  clientId: Id.nullable(),
  clientName: z.string().nullable(),
});
export type TeamCampaignRef = z.infer<typeof TeamCampaignRef>;

export const TeamActivityResponse = z.object({
  /** The server's clock when this was read; handoff ages are measured against it. */
  at: IsoDateTime,
  tasks: z.array(TeamTaskDto),
  handoffs: z.array(TeamHandoffDto),
  lastRun: TeamLastRunDto.nullable(),
  /** Campaigns with work to show, for the filter. */
  campaigns: z.array(TeamCampaignRef),
});
export type TeamActivityResponse = z.infer<typeof TeamActivityResponse>;

/** Tasks finished this recently still count as live, so a finish shows before the node goes quiet. */
export const TEAM_ACTIVITY_RECENT_MS = 15_000;
/** Handoffs this recent are reported (the map animates each once). */
export const TEAM_HANDOFF_WINDOW_MS = 30_000;
/** The most tasks one read returns. */
export const TEAM_ACTIVITY_TASK_LIMIT = 200;
