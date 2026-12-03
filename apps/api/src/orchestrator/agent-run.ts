import {
  getAgentDefinition,
  runAgent,
  withSkills,
  withTeamLanguage,
  type AgentDefinition,
  type AgentDefinitions,
  type AgentKey,
  type AgentResult,
  type AgentRunRecord,
  type LlmImageBlock,
} from "@enmo/agents";
import type { AgentName } from "@enmo/shared";
import type { Deps } from "../deps";
import { openAgentStream } from "../realtime/agent-stream";
import { budgetHooks } from "../services/budget";
import { withClientSkill } from "../services/client-skill";
import { readerLanguage } from "../services/reader-language";
import { skillsForRun } from "../services/team-skills";
import { jsonOrDbNull } from "./messages";

/*
 * The orchestrator's single way into @enmo/agents: resolves the definition, applies the
 * AGENT_EFFORT_<AGENT> override and binds the runner's hooks to the database (an AgentRun row per
 * attempt, the TokenUsage ledger, AgentTask.contractAttempts) and, for a campaign's runs, the live
 * agent.stream (realtime/agent-stream.ts). Each run reads the craft notes the team taught in the
 * Team tab (services/team-skills.ts): withSkills swaps the expertise block and the prompt version's
 * fingerprint, so an AgentRun records the notes the agent really read. What it writes for the team
 * comes in the language of the person it works for (services/reader-language.ts).
 */

export type AgentInput<K extends AgentKey> =
  AgentDefinitions[K] extends AgentDefinition<infer I, infer _O> ? I : never;
export type AgentOutput<K extends AgentKey> =
  AgentDefinitions[K] extends AgentDefinition<infer _I, infer O> ? O : never;

/** What the AgentRun rows of this call belong to. */
export interface RunContext {
  taskId: string | null;
  campaignId: string | null;
  clientId: string | null;
}

export interface RunAgentForOptions {
  /** Images ahead of the input (VISUAL_DIRECTOR.review's render, via toReviewImage). */
  images?: readonly LlmImageBlock[];
  /** Who asked for this and reads it; null or left out: whoever started the campaign. */
  readerId?: string | null;
  /** The model for this action, over the agent's own (the reader runs on READER_MODEL). */
  model?: string;
  /** Contract retries after the first attempt; a person waiting gets fewer. */
  maxRetries?: number;
}

export async function runAgentFor<K extends AgentKey>(
  deps: Deps,
  key: K,
  agentInput: AgentInput<K>,
  context: RunContext,
  options: RunAgentForOptions = {},
): Promise<AgentResult<AgentOutput<K>>> {
  const registered = getAgentDefinition(key) as unknown as AgentDefinition<
    AgentInput<K>,
    AgentOutput<K>
  >;
  const definition = withTeamLanguage(
    withSkills(registered, await skillsForRun(deps.prisma, registered.agent, registered.action)),
    await readerLanguage(deps.prisma, {
      campaignId: context.campaignId,
      readerId: options.readerId ?? null,
    }),
  );
  // Every agent that is given the client's brand is given its skill file (when it has one) too.
  const input = await withClientSkill(deps.prisma, agentInput);
  const stream = await openAgentStream(
    deps,
    { agent: definition.agent, action: definition.action },
    context,
    input,
  );
  try {
    return await runAgent(definition, input, {
      llm: deps.llm,
      budget: budgetHooks(deps),
      recorder: { recordRun: (run) => recordAgentRun(deps, run, context) },
      effort: deps.config.AGENT_EFFORT[definition.agent],
      ...modelFor(deps, definition.agent, options.model),
      ...(options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries }),
      ...(options.images ? { images: options.images } : {}),
      ...(stream ? { observer: stream.observer } : {}),
    });
  } finally {
    await stream?.close();
  }
}

function modelFor(deps: Deps, agent: AgentName, asked: string | undefined): { model?: string } {
  // The mock answers under its own name, whatever model an action would run on.
  const own = deps.llm.provider === "mock" ? undefined : asked;
  const model = own ?? deps.config.AGENT_MODEL[agent];
  return model ? { model } : {};
}

export async function recordAgentRun(
  deps: Pick<Deps, "prisma">,
  run: AgentRunRecord,
  context: RunContext,
): Promise<void> {
  const create = deps.prisma.agentRun.create({
    data: {
      taskId: context.taskId,
      campaignId: context.campaignId,
      clientId: context.clientId,
      agent: run.agent,
      action: run.action,
      attempt: run.attempt,
      model: run.model,
      promptVersion: run.promptVersion,
      outcome: run.outcome,
      stopReason: run.stopReason,
      inputSnapshot: jsonOrDbNull(run.inputSnapshot),
      responseText: run.responseText,
      thinkingText: run.thinking,
      streamId: run.streamId,
      validationErrors: jsonOrDbNull(run.validationErrors),
      inputTokens: run.usage.inputTokens,
      outputTokens: run.usage.outputTokens,
      cacheReadTokens: run.usage.cacheReadTokens,
      cacheWriteTokens: run.usage.cacheWriteTokens,
      latencyMs: Math.round(run.latencyMs),
    },
    select: { id: true },
  });
  if (!context.taskId) {
    await create;
    return;
  }
  await deps.prisma.$transaction([
    create,
    deps.prisma.agentTask.update({
      where: { id: context.taskId },
      data: { contractAttempts: { increment: 1 } },
      select: { id: true },
    }),
  ]);
}
