import type { Prisma } from "@enmo/db";
import {
  AGENT_RUN_LIST_LIMIT,
  Issue,
  type AgentLiveAttemptDto,
  type AgentName,
  type AgentRunDto,
  type AgentRunSummaryDto,
} from "@enmo/shared";
import { z } from "zod";
import type { Deps } from "../deps";
import { notFound } from "../lib/errors";
import { listLiveAttempts } from "../realtime/agent-stream";

/*
 * What the agents did and are doing, for the activity drawer (DESIGN §G): the stored attempts
 * (AgentRun rows), one attempt in full, and the attempts streaming right now.
 */

const SUMMARY_SELECT = {
  id: true,
  taskId: true,
  campaignId: true,
  agent: true,
  action: true,
  attempt: true,
  outcome: true,
  stopReason: true,
  model: true,
  streamId: true,
  latencyMs: true,
  inputTokens: true,
  outputTokens: true,
  validationErrors: true,
  createdAt: true,
  task: { select: { post: { select: { ref: true } } } },
} as const satisfies Prisma.AgentRunSelect;

type SummaryRow = Prisma.AgentRunGetPayload<{ select: typeof SUMMARY_SELECT }>;

const StoredIssues = z.array(Issue);

/** Issues as stored; a row that no longer parses shows none rather than failing the drawer. */
function issuesOf(value: unknown): Issue[] | null {
  if (value === null || value === undefined) return null;
  const parsed = StoredIssues.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function toSummary(row: SummaryRow): AgentRunSummaryDto {
  return {
    id: row.id,
    taskId: row.taskId,
    campaignId: row.campaignId,
    agent: row.agent,
    action: row.action,
    postRef: row.task?.post?.ref ?? null,
    attempt: row.attempt,
    outcome: row.outcome,
    stopReason: row.stopReason,
    model: row.model,
    streamId: row.streamId,
    latencyMs: row.latencyMs,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    issueCount: issuesOf(row.validationErrors)?.length ?? 0,
    createdAt: row.createdAt.toISOString(),
  };
}

async function requireCampaign(deps: Pick<Deps, "prisma">, campaignId: string): Promise<void> {
  const campaign = await deps.prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { id: true },
  });
  if (!campaign) throw notFound("Campaign");
}

/** GET /campaigns/:id/agent-runs: the newest AGENT_RUN_LIST_LIMIT attempts, oldest first. */
export async function listCampaignRuns(
  deps: Pick<Deps, "prisma">,
  campaignId: string,
  agent: AgentName | undefined,
): Promise<AgentRunSummaryDto[]> {
  await requireCampaign(deps, campaignId);
  const rows = await deps.prisma.agentRun.findMany({
    where: { campaignId, ...(agent ? { agent } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: AGENT_RUN_LIST_LIMIT,
    select: SUMMARY_SELECT,
  });
  return rows.reverse().map(toSummary);
}

/** GET /agent-runs/:id: one attempt with its thinking, reply, issues and input. */
export async function getAgentRun(deps: Pick<Deps, "prisma">, id: string): Promise<AgentRunDto> {
  const row = await deps.prisma.agentRun.findUnique({
    where: { id },
    select: { ...SUMMARY_SELECT, thinkingText: true, responseText: true, inputSnapshot: true },
  });
  if (!row) throw notFound("Agent run");
  return {
    ...toSummary(row),
    thinking: row.thinkingText,
    responseText: row.responseText,
    validationErrors: issuesOf(row.validationErrors),
    input: row.inputSnapshot ?? null,
  };
}

/** GET /campaigns/:id/agent-streams: what is being written right now. */
export async function listCampaignLiveAttempts(
  deps: Pick<Deps, "prisma" | "config" | "redis">,
  campaignId: string,
): Promise<AgentLiveAttemptDto[]> {
  await requireCampaign(deps, campaignId);
  return listLiveAttempts(deps, campaignId);
}
