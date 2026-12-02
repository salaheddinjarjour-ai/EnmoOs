import { t } from "@/i18n";
import {
  AGENT_LABEL as SERVER_AGENT_LABEL,
  ONBOARDING_QUESTIONS_CLOSING,
  type BriefGap,
  type CampaignDto,
  type ChatMessageDto,
  type PostDto,
  type ProgressEntry,
} from "@enmo/shared";
import { AGENT_LABEL, AGENT_PROGRESS_VERB } from "@/i18n/shared";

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
 * The onboarding questions it posts in the client's newest campaign thread are no such note.
 */
export function managerNotes(messages: readonly ChatMessageDto[]): ReadonlySet<string> {
  const notes = new Set<string>();
  for (const message of messages) {
    if (message.kind === "PROGRESS") break;
    if (
      message.role === "AGENT" &&
      message.agent === "MANAGER" &&
      message.kind === "TEXT" &&
      !message.content.endsWith(ONBOARDING_QUESTIONS_CLOSING)
    ) {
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
    return { kind: "closed", reason: t("This campaign is archived.") };
  }
  if (managerThinking(campaign, messages, now)) {
    return { kind: "closed", reason: t("The Manager is thinking…") };
  }
  if (campaign.status === "BRIEFING") {
    return { kind: "message", placeholder: t("Answer the Manager, or add to the brief…") };
  }
  if (campaign.status === "PLANNING") {
    const graph = campaign.latestGraph;
    if (graph?.status === "PROPOSED") {
      return {
        kind: "plan-changes",
        graphId: graph.id,
        placeholder: t("Tell the Manager what to change in the plan…"),
      };
    }
    // The last planning attempt failed: the Manager asked what to adjust.
    return { kind: "message", placeholder: t("Tell the Manager what to adjust…") };
  }
  return { kind: "message", placeholder: t("Ask the Manager, or tell it what to change…") };
}

/** The newest CLARIFY message, and whether the team has answered it yet. */
export function clarifyState(messages: readonly ChatMessageDto[], messageId: string) {
  const index = messages.findIndex((message) => message.id === messageId);
  const latestClarify = messages.findLastIndex((message) => message.kind === "CLARIFY");
  const answered = messages.slice(index + 1).some((message) => message.role === "USER");
  return { isLatest: index === latestClarify, answered };
}

export const GAP_LABEL: Readonly<Record<BriefGap, string>> = {
  client: t("Client"),
  platforms: t("Platforms"),
  postCount: t("Post count"),
  postMix: t("Post mix"),
  window: t("Dates"),
  objective: t("Objective"),
  productFocus: t("Product focus"),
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

// As the server writes them, in English: this reads its lines, it shows nothing.
const AGENT_NAMES = Object.values(SERVER_AGENT_LABEL)
  .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");

/**
 * "Copywriter ✓ 3/3 — copy drafted.": what an agent records when its share of the work settles.
 * A share that settled on a stopped step has no tick: "Adapter 0/1 — nothing finished." It opens
 * with the agent's name, so a sentence of the Manager's with a count in it ("It scored 8/10 — …")
 * is not taken for one.
 */
const BATCH_LINE = new RegExp(`^(?:${AGENT_NAMES}) (?:✓ )?\\d+/\\d+ — `, "u");

export function isBatchLine(message: Pick<ChatMessageDto, "role" | "kind" | "content">): boolean {
  return message.role === "AGENT" && message.kind === "TEXT" && BATCH_LINE.test(message.content);
}

type ProgressMessage = Extract<ChatMessageDto, { kind: "PROGRESS" }>;

/** A sign-off, or a note a specialist wrote: the team's work, not the Manager talking. */
export function isTeamNote(
  message: Pick<ChatMessageDto, "role" | "kind" | "content" | "agent">,
): boolean {
  if (message.role !== "AGENT" || message.kind !== "TEXT") return false;
  // The weekly Analyst note is news for the person, whoever wrote it.
  if (message.agent === "ANALYST") return isBatchLine(message);
  return isBatchLine(message) || (message.agent !== null && message.agent !== "MANAGER");
}

export type ThreadItem =
  | { kind: "message"; message: ChatMessageDto }
  | { kind: "team"; id: string; progress: ProgressMessage | null; lines: ChatMessageDto[] };

/**
 * The thread as the person reads it: the Manager's messages, with the team's work folded into one
 * row that opens to the detail. The live progress sits on the newest such row, and at the very end
 * while agents are at work, so it follows the reader down the thread.
 */
export function groupThread(messages: readonly ChatMessageDto[]): ThreadItem[] {
  const items: ThreadItem[] = [];
  const progress = messages.findLast(
    (message): message is ProgressMessage => message.kind === "PROGRESS",
  );
  let anchor = 0;
  let run: ChatMessageDto[] = [];
  const flush = () => {
    if (run.length > 0) {
      items.push({ kind: "team", id: `team-${run[0]!.id}`, progress: null, lines: run });
    }
    run = [];
  };
  for (const message of messages) {
    if (message.kind === "PROGRESS") {
      if (message === progress) {
        flush();
        anchor = items.length;
      }
    } else if (isTeamNote(message)) {
      run.push(message);
    } else {
      flush();
      items.push({ kind: "message", message });
    }
  }
  flush();
  if (!progress) return items;

  const live = { kind: "team" as const, id: "team-live", progress };
  const last = items.at(-1);
  if (agentsAtWork(messages)) {
    if (last?.kind === "team") items[items.length - 1] = { ...last, ...live };
    else items.push({ ...live, lines: [] });
    return items;
  }
  // On the newest row, so it doesn't jump back up the thread when a revision settles.
  const newest = items.findLastIndex((item) => item.kind === "team");
  const row = items[newest];
  if (row?.kind === "team") items[newest] = { ...row, ...live };
  else items.splice(anchor, 0, { ...live, lines: [] });
  return items;
}

function progressPart(entry: ProgressEntry): string {
  const { done, total, escalated } = entry;
  const agent = AGENT_LABEL[entry.agent];
  if (done >= total) return t("{agent} ✓ {done}/{total}", { agent, done, total });
  if (entry.running + entry.waiting > 0) {
    const activity = AGENT_PROGRESS_VERB[entry.agent];
    return escalated > 0
      ? t("{agent} {activity} {done}/{total} · {escalated} escalated…", {
          agent,
          activity,
          done,
          total,
          escalated,
        })
      : t("{agent} {activity} {done}/{total}…", { agent, activity, done, total });
  }
  if (escalated > 0) {
    return t("{agent} {done}/{total} · {escalated} escalated", { agent, done, total, escalated });
  }
  return done === 0
    ? t("{agent} queued {done}/{total}", { agent, done, total })
    : t("{agent} {done}/{total}", { agent, done, total });
}

/**
 * "Copywriter ✓ 12/12 — Visual Director rendering 2/4…": the live progress in one line. The server
 * stores the same line (formatProgress), in English; it is put together here from the same counts,
 * so it reads in the app's language.
 */
export function progressLine(entries: readonly ProgressEntry[]): string {
  return entries
    .filter((entry) => entry.total > 0)
    .map(progressPart)
    .join(" — ");
}

/** The one line the team's work reads as. */
export function teamSummary(item: Extract<ThreadItem, { kind: "team" }>): string {
  const entries = item.progress?.payload.aggregate;
  if (!entries) return t("The team made another pass");
  const sum = (read: (entry: ProgressEntry) => number) =>
    entries.reduce((total, entry) => total + read(entry), 0);
  const total = sum((entry) => entry.total);
  const done = sum((entry) => entry.done);
  if (sum((entry) => entry.running + entry.waiting) > 0) {
    return t("The team is working on it · {done} of {total} steps done", { done, total });
  }
  if (total > 0 && done >= total) return t("The team is done · {total} steps", { total });
  if (sum((entry) => entry.escalated + entry.blocked) > 0) {
    return t("The team stopped on a problem · {done} of {total} steps done", { done, total });
  }
  return t("The team is about to start");
}

const MAKING = new Set<PostDto["status"]>(["DRAFTING", "VISUALIZING", "ADAPTING", "QA"]);
/** The statuses in which a post's pictures or clips are still to come. */
const BEFORE_VISUALS = new Set<PostDto["status"]>(["DRAFTING", "VISUALIZING"]);

/** Where a draft stands, in the words its card is headed with. */
export type DraftStage = "stopped" | "visuals" | "finishing";

export const DRAFT_STAGE_WORDS: Readonly<Record<DraftStage, string>> = {
  stopped: t("draft, work on it has stopped and needs a person"),
  visuals: t("draft, the visuals are on the way"),
  finishing: t("draft, being finished"),
};

/** A post that needs a person is stopped, whatever step it stopped on. */
export function draftStageOf(post: Pick<PostDto, "status" | "needsAttention">): DraftStage {
  if (post.needsAttention) return "stopped";
  return BEFORE_VISUALS.has(post.status) ? "visuals" : "finishing";
}

/** Posts with words written and no card in the thread yet: what the team can read already. */
export function draftsInProgress(
  posts: readonly PostDto[],
  messages: readonly ChatMessageDto[],
): { id: string; ref: string; caption: string; stage: DraftStage }[] {
  const carded = JSON.stringify(
    messages.filter((message) => message.kind === "POST_CARD").map((message) => message.payload),
  );
  return posts.flatMap((post) => {
    if (!MAKING.has(post.status) || carded.includes(post.id)) return [];
    const caption = post.copy?.caption;
    return caption ? [{ id: post.id, ref: post.ref, caption, stage: draftStageOf(post) }] : [];
  });
}
