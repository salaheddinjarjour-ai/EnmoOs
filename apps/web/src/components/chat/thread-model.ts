import {
  AGENT_LABEL,
  type BriefGap,
  type CampaignDto,
  type ChatMessageDto,
  type PostDto,
} from "@enmo/shared";

/*
 * What the thread page derives from the campaign and its messages. Pure, so the rules are tested
 * in isolation:
 *   - the Manager is "thinking" while a job it owes an answer to is running (intake after a team
 *     message, the plan after the brief locks or after a change request);
 *   - its notes in words before production (a step that didn't go through) link to its activity;
 *   - the composer's target follows the campaign: brief turns while briefing, change requests
 *     while a plan waits for approval, a chat with the Manager once production runs.
 */

type ThreadCampaign = Pick<CampaignDto, "status" | "latestGraph">;

/** Statuses in which the Manager is still answering chat turns. */
const CONVERSING = new Set<CampaignDto["status"]>(["BRIEFING", "PLANNING"]);
/** Statuses in which a message is the team talking to the Manager about work under way. */
const IN_PRODUCTION = new Set<CampaignDto["status"]>(["PRODUCING", "ACTIVE", "COMPLETED"]);
/** A production reply this late is not coming, so the composer doesn't wait on it for good. */
const PRODUCTION_REPLY_WINDOW_MS = 3 * 60_000;

export function managerThinking(
  campaign: ThreadCampaign,
  messages: readonly ChatMessageDto[],
  now: number = Date.now(),
): boolean {
  const last = messages.at(-1);
  if (!last) return false;
  if (IN_PRODUCTION.has(campaign.status)) {
    return (
      last.role === "USER" && now - new Date(last.createdAt).getTime() < PRODUCTION_REPLY_WINDOW_MS
    );
  }
  if (!CONVERSING.has(campaign.status)) return false;
  // A team turn waits for intake or a re-plan; a locked brief waits for its first plan.
  return last.role === "USER" || last.kind === "BRIEF";
}

/**
 * The Manager's notes in words before production: a brief or plan step that didn't go through
 * (the call failed, or the budget paused it). Each links to the Manager's activity, where a failed
 * call keeps the provider's error: once the note is posted the thinking line is gone, and progress
 * rows only come with production. The Manager's QA lines in words follow the PROGRESS message.
 */
export function managerNotes(messages: readonly ChatMessageDto[]): ReadonlySet<string> {
  const notes = new Set<string>();
  for (const message of messages) {
    if (message.kind === "PROGRESS") break;
    if (message.role === "AGENT" && message.agent === "MANAGER" && message.kind === "TEXT") {
      notes.add(message.id);
    }
  }
  return notes;
}

/** When the Manager stops counting as thinking during production; null when it isn't now. */
export function productionReplyDeadline(
  campaign: ThreadCampaign,
  messages: readonly ChatMessageDto[],
): number | null {
  const last = messages.at(-1);
  if (!IN_PRODUCTION.has(campaign.status) || last?.role !== "USER") return null;
  return new Date(last.createdAt).getTime() + PRODUCTION_REPLY_WINDOW_MS;
}

export type ComposerMode =
  | { kind: "message"; placeholder: string }
  | { kind: "plan-changes"; graphId: string; placeholder: string }
  | { kind: "closed"; reason: string };

export function composerMode(
  campaign: ThreadCampaign,
  messages: readonly ChatMessageDto[],
  now: number = Date.now(),
): ComposerMode {
  if (campaign.status === "ARCHIVED") {
    return { kind: "closed", reason: "This campaign is archived." };
  }
  if (managerThinking(campaign, messages, now)) {
    return { kind: "closed", reason: "The Manager is thinking…" };
  }
  if (campaign.status === "BRIEFING") {
    return { kind: "message", placeholder: "Answer the Manager, or add to the brief…" };
  }
  if (campaign.status === "PLANNING") {
    const graph = campaign.latestGraph;
    if (graph?.status === "PROPOSED") {
      return {
        kind: "plan-changes",
        graphId: graph.id,
        placeholder: "Tell the Manager what to change in the plan…",
      };
    }
    // The last planning attempt failed: the Manager asked what to adjust.
    return { kind: "message", placeholder: "Tell the Manager what to adjust…" };
  }
  return { kind: "message", placeholder: "Ask the Manager, or tell it what to change…" };
}

/** The newest CLARIFY message, and whether the team has answered it yet. */
export function clarifyState(messages: readonly ChatMessageDto[], messageId: string) {
  const index = messages.findIndex((message) => message.id === messageId);
  const latestClarify = messages.findLastIndex((message) => message.kind === "CLARIFY");
  const answered = messages.slice(index + 1).some((message) => message.role === "USER");
  return { isLatest: index === latestClarify, answered };
}

export const GAP_LABEL: Readonly<Record<BriefGap, string>> = {
  client: "Client",
  platforms: "Platforms",
  postCount: "Post count",
  postMix: "Post mix",
  window: "Dates",
  objective: "Objective",
  productFocus: "Product focus",
};

/**
 * Where each post's card lives: a post that comes back for another round is announced again, and
 * only its newest POST_CARD message shows the live card (older ones point down the thread).
 */
export function latestCardMessage(messages: readonly ChatMessageDto[]): Map<string, string> {
  const owner = new Map<string, string>();
  for (const message of messages) {
    if (message.kind !== "POST_CARD") continue;
    for (const postId of message.payload.postIds) owner.set(postId, message.id);
  }
  return owner;
}

/**
 * The approval rounds whose post has a card in the thread. Cards land when a QA batch settles,
 * rounds as each post passes QA: approve-all only offers the posts the reviewer can see.
 */
export function requestsWithCards<T extends { postId: string }>(
  requests: readonly T[],
  messages: readonly ChatMessageDto[],
): T[] {
  const owners = latestCardMessage(messages);
  return requests.filter((request) => owners.has(request.postId));
}

/**
 * Whether agents are at work on the campaign right now: its live PROGRESS message counts tasks in
 * flight (queued, running or waiting on renders). A campaign stays PRODUCING long after its last
 * task settled, so the status alone can't say.
 */
export function agentsAtWork(messages: readonly ChatMessageDto[]): boolean {
  const progress = messages.findLast((message) => message.kind === "PROGRESS");
  if (progress?.kind !== "PROGRESS") return false;
  return progress.payload.aggregate.some((entry) => entry.running + entry.waiting > 0);
}

/** Whether the thread has reached production (posts exist to show and approve). */
export function hasPosts(campaign: ThreadCampaign): boolean {
  const graph = campaign.latestGraph;
  return graph?.status === "APPROVED" || graph?.status === "COMPLETED";
}

/* ── Batch lines ────────────────────────────────────────────────────────────────────────────── */

/** "Copywriter ✓ 3/3 — copy drafted.": what an agent posts when its share of the work settles. */
const BATCH_LINE = /^[^\n]{1,40} ✓ \d+\/\d+ — /u;

export function isBatchLine(message: Pick<ChatMessageDto, "role" | "kind" | "content">): boolean {
  return message.role === "AGENT" && message.kind === "TEXT" && BATCH_LINE.test(message.content);
}

export type ThreadItem =
  | { kind: "message"; message: ChatMessageDto }
  | { kind: "batch"; id: string; messages: ChatMessageDto[] };

/**
 * The thread with every run of two or more batch lines folded into one item, so a step's status
 * lines read as one update that opens to the lines, and the deliverable's card stays in view.
 */
export function groupBatchLines(messages: readonly ChatMessageDto[]): ThreadItem[] {
  const items: ThreadItem[] = [];
  let run: ChatMessageDto[] = [];
  const flush = () => {
    if (run.length >= 2) items.push({ kind: "batch", id: `batch-${run[0]!.id}`, messages: run });
    else for (const message of run) items.push({ kind: "message", message });
    run = [];
  };
  for (const message of messages) {
    if (isBatchLine(message)) {
      run.push(message);
    } else {
      flush();
      items.push({ kind: "message", message });
    }
  }
  flush();
  return items;
}

/** "Copywriter, Visual Director and Adapter are done": a batch's agents, in order, once each. */
export function batchSummary(messages: readonly ChatMessageDto[]): string {
  const names: string[] = [];
  for (const message of messages) {
    const name = message.agent ? AGENT_LABEL[message.agent] : null;
    if (name && !names.includes(name)) names.push(name);
  }
  if (names.length === 1) return `${names[0]} is done`;
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)} are done`;
}

const MAKING = new Set<PostDto["status"]>(["DRAFTING", "VISUALIZING", "ADAPTING", "QA"]);

/** Posts with words written and no card in the thread yet: what the team can read already. */
export function draftsInProgress(
  posts: readonly PostDto[],
  messages: readonly ChatMessageDto[],
): { id: string; ref: string; caption: string }[] {
  const carded = JSON.stringify(
    messages.filter((message) => message.kind === "POST_CARD").map((message) => message.payload),
  );
  return posts.flatMap((post) => {
    if (!MAKING.has(post.status) || carded.includes(post.id)) return [];
    const caption = post.copy?.caption;
    return caption ? [{ id: post.id, ref: post.ref, caption }] : [];
  });
}
