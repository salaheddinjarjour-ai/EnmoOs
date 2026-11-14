import type { DbTransaction } from "@enmo/db";
import {
  AGENT_LABEL,
  aggregateProgress,
  formatProgress,
  PostCardPayload,
  ProgressPayload,
  type AgentName,
  type AgentState,
  type ChatMessageDto,
  type ProgressEntry,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { parseStored } from "../lib/stored";
import { EventBatch } from "./events";
import { managerReport } from "./manager-report";
import {
  CHAT_MESSAGE_SELECT,
  createAgentMessage,
  messageCreated,
  messageUpdated,
  toChatMessageDto,
} from "./messages";

/*
 * Live progress in the thread (DESIGN §D "Progress"). Every task transition re-counts the graph's
 * tasks and upserts the graph's single PROGRESS message (formatProgress line), then emits one
 * agent.status per changed task carrying that line. When an agent's share of the graph settles
 * (every task done, escalated, or blocked behind an escalated one) the agent signs a message saying
 * so; for the Manager's QA batch that message is its report (manager-report.ts), on the POST_CARD
 * listing the posts that just landed in approval. Blocked tasks count as settled so one escalated post doesn't keep every other
 * post's card out of the thread until a human resolves it.
 *
 * The recount runs under a row lock on the TaskGraph, so concurrent transitions serialise: the
 * PROGRESS message is created once, and each settled batch is announced once.
 */

export interface TaskTransition {
  taskId: string;
  agent: AgentName;
  postRef: string | null;
  state: AgentState;
}

const TRANSACTION_OPTIONS = { timeout: 15_000, maxWait: 10_000 } as const;

/** What an agent finished, for the message it signs when its batch settles. */
const BATCH_DONE: Readonly<Record<AgentName, string>> = {
  STRATEGIST: "angles and hooks are set",
  COPYWRITER: "copy drafted",
  VISUAL_DIRECTOR: "visuals rendered",
  ADAPTER: "platform variants ready",
  MANAGER: "QA complete",
  ANALYST: "analysis complete",
  PUBLISHER: "slots scheduled",
  MEDIA_BUYER: "media plan drafted",
};

/** Nothing of the agent's share is left that can run without a human. */
export function isSettled(entry: ProgressEntry): boolean {
  return entry.total > 0 && entry.done + entry.escalated + entry.blocked === entry.total;
}

/** Agents whose batch settled with this recount (and wasn't settled at the previous one). */
export function newlySettled(
  previous: readonly ProgressEntry[],
  current: readonly ProgressEntry[],
): ProgressEntry[] {
  return current.filter((entry) => {
    if (!isSettled(entry)) return false;
    const before = previous.find((candidate) => candidate.agent === entry.agent);
    return !before || !isSettled(before);
  });
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** What of the batch still needs a human, as sentences after the batch line. */
function attentionNote(entry: ProgressEntry): string {
  const escalated =
    entry.escalated > 0 ? ` ${plural(entry.escalated, "task")} escalated to a human.` : "";
  const blocked =
    entry.blocked > 0
      ? ` ${plural(entry.blocked, "task")} on hold until an escalated task is resolved.`
      : "";
  return escalated + blocked;
}

/**
 * The line an agent signs when its share settles. The tick and the "done" words are for a share
 * that finished: one that settled because a step stopped says how much of it got done, so a line
 * never reads "✓ 0/1 … ready" over work that did not happen.
 */
export function batchLine(entry: ProgressEntry): string {
  const label = AGENT_LABEL[entry.agent];
  const count = `${entry.done}/${entry.total}`;
  if (entry.done >= entry.total) {
    return `${label} ✓ ${count} — ${BATCH_DONE[entry.agent]}.${attentionNote(entry)}`;
  }
  const finished =
    entry.done === 0
      ? "nothing finished"
      : `${BATCH_DONE[entry.agent]} for ${entry.done} of ${entry.total}`;
  return `${label} ${count} — ${finished}.${attentionNote(entry)}`;
}

/** Recounts the graph after `transitions`, upserts its PROGRESS message and emits the events. */
export async function reportProgress(
  deps: Deps,
  graphId: string,
  transitions: readonly TaskTransition[],
): Promise<void> {
  const events = new EventBatch();
  const outcome = await deps.prisma.$transaction(
    (tx) => recount(deps, tx, graphId, events),
    TRANSACTION_OPTIONS,
  );
  if (!outcome) return;
  for (const transition of transitions) {
    events.thread(outcome.threadId, "agent.status", {
      campaignId: outcome.campaignId,
      taskId: transition.taskId,
      agent: transition.agent,
      postRef: transition.postRef,
      state: transition.state,
      line: outcome.line,
    });
  }
  await events.publish(deps);
}

async function recount(deps: Deps, tx: DbTransaction, graphId: string, events: EventBatch) {
  await tx.$queryRaw`SELECT id FROM "TaskGraph" WHERE id = ${graphId} FOR NO KEY UPDATE`;
  const graph = await tx.taskGraph.findUnique({
    where: { id: graphId },
    select: {
      id: true,
      campaignId: true,
      campaign: { select: { thread: { select: { id: true } } } },
    },
  });
  const threadId = graph?.campaign.thread?.id;
  if (!graph || !threadId) return null;

  const tasks = await tx.agentTask.findMany({
    where: { graphId },
    select: { id: true, agent: true, status: true, dependsOn: true },
  });
  const aggregate = aggregateProgress(tasks);
  const line = formatProgress(aggregate);
  const payload = { graphId, aggregate, line };

  const existing = await tx.chatMessage.findFirst({
    where: { threadId, kind: "PROGRESS", payload: { path: ["graphId"], equals: graphId } },
    orderBy: { createdAt: "asc" },
    select: CHAT_MESSAGE_SELECT,
  });

  let previous: ProgressEntry[] = [];
  if (existing) {
    previous = parseStored(
      ProgressPayload,
      existing.payload,
      `ChatMessage ${existing.id}.payload`,
    ).aggregate;
    const updated = await tx.chatMessage.update({
      where: { id: existing.id },
      data: { content: line, payload },
      select: CHAT_MESSAGE_SELECT,
    });
    messageUpdated(events, toChatMessageDto(updated));
  } else {
    const created = await createAgentMessage(tx, {
      threadId,
      agent: "MANAGER",
      kind: "PROGRESS",
      content: line,
      payload,
    });
    messageCreated(events, created);
  }

  for (const entry of newlySettled(previous, aggregate)) {
    const message = await announceBatch(deps, tx, {
      threadId,
      campaignId: graph.campaignId,
      entry,
    });
    if (message) messageCreated(events, message);
  }

  return { threadId, campaignId: graph.campaignId, line };
}

interface BatchContext {
  threadId: string;
  campaignId: string;
  entry: ProgressEntry;
}

async function announceBatch(
  deps: Deps,
  tx: DbTransaction,
  { threadId, campaignId, entry }: BatchContext,
): Promise<ChatMessageDto | null> {
  if (entry.agent !== "MANAGER") {
    return createAgentMessage(tx, {
      threadId,
      agent: entry.agent,
      kind: "TEXT",
      content: batchLine(entry),
      payload: null,
    });
  }

  const postIds = await postsNewInApproval(tx, threadId, campaignId);
  const report = await reportFor(deps, tx, campaignId, postIds, entry);
  if (postIds.length === 0) {
    return createAgentMessage(tx, {
      threadId,
      agent: "MANAGER",
      kind: "TEXT",
      content: report ?? stoppedNote(entry) ?? batchLine(entry),
      payload: null,
    });
  }
  return createAgentMessage(tx, {
    threadId,
    agent: "MANAGER",
    kind: "POST_CARD",
    content: report ?? batchLine(entry),
    payload: { postIds },
  });
}

/** Work stopped with no post flagged: said in the open, since a batch line folds away. */
function stoppedNote(entry: ProgressEntry): string | null {
  const stopped = entry.escalated + entry.blocked;
  if (stopped === 0) return null;
  return `${plural(stopped, "step")} stopped and need${stopped === 1 ? "s" : ""} a person. The card in this thread says what happened.`;
}

async function reportFor(
  deps: Deps,
  tx: DbTransaction,
  campaignId: string,
  newPostIds: readonly string[],
  entry: ProgressEntry,
): Promise<string | null> {
  const rows = await tx.post.findMany({
    where: { campaignId },
    select: { id: true, ref: true, status: true, needsAttention: true, attentionReason: true },
  });
  const posts = rows.sort((a, b) => refNumber(a.ref) - refNumber(b.ref));
  const rounds = await tx.approvalRequest.findMany({
    where: { status: "PENDING", post: { campaignId } },
    select: { postId: true },
  });
  const pendingIds = new Set(rounds.map((round) => round.postId));
  const placeholderIds = await postsWithPlaceholders(deps, tx, [...pendingIds]);
  const refs = (ids: ReadonlySet<string> | readonly string[]) => {
    const wanted = new Set(ids);
    return posts.filter((post) => wanted.has(post.id)).map((post) => post.ref);
  };
  return managerReport({
    posts,
    newlyReady: refs(newPostIds),
    pending: refs(pendingIds),
    placeholders: refs(placeholderIds),
    onHold: entry.blocked,
  });
}

/** Posts whose current shots are stand-ins, on a server that renders for real. */
export async function postsWithPlaceholders(
  deps: Pick<Deps, "config">,
  tx: DbTransaction,
  postIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (deps.config.VISUAL_PROVIDER === "mock" || postIds.length === 0) return new Set();
  const rows = await tx.asset.findMany({
    where: { postId: { in: [...postIds] }, role: "SHOT", isCurrent: true, provider: "mock" },
    select: { postId: true },
  });
  return new Set(rows.flatMap((row) => (row.postId ? [row.postId] : [])));
}

/**
 * Posts whose open approval round started after the thread's last POST_CARD message (all open
 * rounds of the campaign for the first card). Timestamps have millisecond precision, so a round
 * stamped in the same millisecond as the last card counts as new unless that card listed it.
 */
async function postsNewInApproval(
  tx: DbTransaction,
  threadId: string,
  campaignId: string,
): Promise<string[]> {
  const lastCard = await tx.chatMessage.findFirst({
    where: { threadId, kind: "POST_CARD" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, createdAt: true, payload: true },
  });
  const announced = lastCard
    ? new Set(
        parseStored(PostCardPayload, lastCard.payload, `ChatMessage ${lastCard.id}.payload`)
          .postIds,
      )
    : new Set<string>();
  const requests = await tx.approvalRequest.findMany({
    where: {
      status: "PENDING",
      post: { campaignId },
      ...(lastCard ? { createdAt: { gte: lastCard.createdAt } } : {}),
    },
    select: { postId: true, createdAt: true, post: { select: { ref: true } } },
  });
  return requests
    .filter(
      (request) =>
        !lastCard || request.createdAt > lastCard.createdAt || !announced.has(request.postId),
    )
    .sort((a, b) => refNumber(a.post.ref) - refNumber(b.post.ref))
    .map((request) => request.postId);
}

/** "p12" → 12, so posts list in plan order. */
export function refNumber(ref: string): number {
  const match = /^p(\d+)$/.exec(ref);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}
