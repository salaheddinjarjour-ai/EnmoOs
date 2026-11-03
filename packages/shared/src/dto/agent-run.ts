import { z } from "zod";
import { Issue } from "../contracts/issues";
import { AgentName, RunOutcome } from "../enums";
import { Id, IsoDateTime, listResponse } from "./common";

/*
 * What the agents did, attempt by attempt (the activity drawer, DESIGN §G): AgentRun rows as
 * stored, and the live buffers of attempts still being written (see agent.stream in events.ts).
 */

/** One stored attempt, without its long text. `postRef` comes from its task (null without one). */
export const AgentRunSummaryDto = z.object({
  id: Id,
  taskId: Id.nullable(),
  campaignId: Id.nullable(),
  agent: AgentName,
  action: z.string(),
  /** The post the task worked on, when it had one. */
  postRef: z.string().nullable(),
  attempt: z.int().positive(),
  outcome: RunOutcome,
  stopReason: z.string().nullable(),
  model: z.string(),
  /** The live stream the attempt was shown on (agent.stream streamId); null before streams. */
  streamId: z.string().nullable(),
  latencyMs: z.int().nonnegative(),
  inputTokens: z.int().nonnegative(),
  outputTokens: z.int().nonnegative(),
  /** Issues this attempt was sent back with; for an API_ERROR, why its call failed. */
  issueCount: z.int().nonnegative(),
  createdAt: IsoDateTime,
});
export type AgentRunSummaryDto = z.infer<typeof AgentRunSummaryDto>;

/** GET /v1/agent-runs/:id: one attempt in full. */
export const AgentRunDto = AgentRunSummaryDto.extend({
  thinking: z.string().nullable(),
  responseText: z.string().nullable(),
  /** Schema and business-rule issues; for an API_ERROR, the provider's error message. */
  validationErrors: z.array(Issue).nullable(),
  /** What the agent was given (the validated input). */
  input: z.unknown(),
});
export type AgentRunDto = z.infer<typeof AgentRunDto>;

/**
 * GET /v1/campaigns/:id/agent-runs?agent= — the campaign's attempts, oldest first (the newest
 * AGENT_RUN_LIST_LIMIT of them).
 */
export const AGENT_RUN_LIST_LIMIT = 500;

export const AgentRunListQuery = z.object({
  agent: AgentName.optional(),
});
export type AgentRunListQuery = z.infer<typeof AgentRunListQuery>;

export const AgentRunListResponse = listResponse(AgentRunSummaryDto);
export type AgentRunListResponse = z.infer<typeof AgentRunListResponse>;

/** An attempt still being written: what it has streamed so far. */
export const AgentLiveAttemptDto = z.object({
  streamId: z.string(),
  campaignId: Id,
  taskId: Id.nullable(),
  agent: AgentName,
  action: z.string(),
  postRef: z.string().nullable(),
  attempt: z.int().positive(),
  /** The last agent.stream seq folded into the text below. */
  seq: z.int().nonnegative(),
  thinking: z.string(),
  text: z.string(),
  startedAt: IsoDateTime,
});
export type AgentLiveAttemptDto = z.infer<typeof AgentLiveAttemptDto>;

/** GET /v1/campaigns/:id/agent-streams — the attempts of the campaign in flight right now. */
export const AgentLiveAttemptListResponse = listResponse(AgentLiveAttemptDto);
export type AgentLiveAttemptListResponse = z.infer<typeof AgentLiveAttemptListResponse>;
