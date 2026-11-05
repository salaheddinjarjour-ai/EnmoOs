import { AgentEscalation, BudgetExceeded, InvalidAgentInput } from "@enmo/agents";
import { ANSWER_LIMITS } from "@enmo/shared";
import type { Deps } from "../deps";
import type { ManagerAnswerJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { runAgentFor } from "./agent-run";
import { brandContextOf } from "./context";
import { EventBatch } from "./events";
import { createAgentMessage, messageCreated } from "./messages";

/*
 * manager.answer: a question asked in a quick conversation, answered by MANAGER.answer from the
 * client's profile. One answer per question: a job that runs again finds its answer and stops.
 * When the Manager can't answer, the conversation is told why in plain words.
 */

const BUDGET_SPENT =
  "The team has used up today's AI allowance, so I can't answer right now. It resets at midnight UTC.";
const UNAVAILABLE =
  "I couldn't answer just now: the model or our systems were unavailable. Ask again and I'll pick it up.";
const UNREADABLE = "I couldn't put a proper answer together for that. Try asking it another way.";

async function say(deps: Deps, threadId: string, content: string): Promise<void> {
  const message = await createAgentMessage(deps.prisma, {
    threadId,
    agent: "MANAGER",
    kind: "TEXT",
    content,
    payload: null,
  });
  await messageCreated(new EventBatch(), message).publish(deps);
}

export async function runManagerAnswer(
  deps: Deps,
  job: ManagerAnswerJob,
  attempt: RunAttempt,
): Promise<void> {
  const thread = await deps.prisma.chatThread.findUnique({
    where: { id: job.threadId },
    select: {
      id: true,
      kind: true,
      client: true,
      messages: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: ANSWER_LIMITS.threadMaxMessages,
        select: { id: true, role: true, kind: true, agent: true, content: true, createdAt: true },
      },
    },
  });
  if (thread?.kind !== "QUICK" || !thread.client || thread.client.archivedAt) return;
  // By id: a retried job may run after its message left the window.
  const question = await deps.prisma.chatMessage.findUnique({
    where: { id: job.messageId },
    select: { role: true, content: true, threadId: true, createdAt: true },
  });
  if (question?.role !== "USER" || question.threadId !== thread.id) return;
  // An earlier attempt answered and then failed to finish: one question, one answer.
  const answered = await deps.prisma.chatMessage.count({
    where: {
      threadId: thread.id,
      kind: "ANSWER",
      payload: { path: ["questionId"], equals: job.messageId },
    },
  });
  if (answered > 0) return;

  const turns = [...thread.messages].reverse();
  try {
    const result = await runAgentFor(
      deps,
      "MANAGER.answer",
      {
        question: question.content,
        brand: brandContextOf(thread.client),
        thread: turns.map(({ role, kind, agent, content }) => ({ role, kind, agent, content })),
      },
      { taskId: null, campaignId: null, clientId: thread.client.id },
    );
    const message = await createAgentMessage(deps.prisma, {
      threadId: thread.id,
      agent: "MANAGER",
      kind: "ANSWER",
      content: result.output.reply.trim(),
      payload: { basis: result.output.basis, questionId: job.messageId },
    });
    await messageCreated(new EventBatch(), message).publish(deps);
  } catch (error) {
    if (error instanceof BudgetExceeded) {
      await say(deps, thread.id, BUDGET_SPENT);
      return;
    }
    if (error instanceof AgentEscalation) {
      deps.logger.warn({ err: error, threadId: thread.id }, "the Manager couldn't answer");
      await say(deps, thread.id, error.reason === "API_ERROR" ? UNAVAILABLE : UNREADABLE);
      return;
    }
    // Rebuilt from the same rows the input would be just as wrong: runtime.ts won't retry it.
    if (error instanceof InvalidAgentInput || attempt.isLast)
      await say(deps, thread.id, UNAVAILABLE);
    throw error;
  }
}
