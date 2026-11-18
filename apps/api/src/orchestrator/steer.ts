import { AgentEscalation, BudgetExceeded, InvalidAgentInput } from "@enmo/agents";
import { STEER_LIMITS, VerbatimText, type SteerPostState } from "@enmo/shared";
import type { PostStatus } from "@enmo/db";
import type { Deps } from "../deps";
import {
  enqueueManagerSteerApply,
  type ManagerSteerApplyJob,
  type ManagerSteerJob,
} from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { AppError } from "../lib/errors";
import { toServiceUser, type ServiceUser } from "../services/actor";
import { decide } from "../services/approvals";
import { runAgentFor } from "./agent-run";
import {
  deferForBudget,
  INVALID_INPUT_REPLY,
  reportAgentFailure,
  reportJobFailure,
} from "./agent-failure";
import { EventBatch } from "./events";
import { createAgentMessage, messageCreated } from "./messages";

/*
 * Talking to the Manager while a campaign is in production. MANAGER.steer answers and names the
 * posts a message changes; this file applies them and says what happened, so what the thread
 * reports is what the code did. A post waiting for approval goes back at once, through the same
 * decision as Request changes. A post still being made has no round to send it back in, so the
 * change waits in manager.steerApply until its draft is ready. A post that stopped on a problem is
 * neither: the person is told so at once, and told again if it stops while a change waits.
 */

/** How often a waiting change looks at its post again. */
export const STEER_APPLY_RETRY_MS = 60_000;
/** Two hours of looking, then the person is told the note was not sent. */
export const STEER_APPLY_MAX_TRIES = 120;

const STEER_UNREADABLE_REPLY =
  "I couldn't work out what you meant, so nothing changed. Try naming the post, like: p1, shorter caption.";
const STEER_UNAVAILABLE_REPLY =
  "Something went wrong on our side, so I couldn't read that and nothing changed. Please send it again in a moment.";

const FINISHED: ReadonlySet<PostStatus> = new Set([
  "APPROVED",
  "SCHEDULED",
  "PUBLISHING",
  "LIVE",
  "SCORED",
]);

/**
 * `stopped`: one of the post's steps was handed to a person (stoppedPostIds). Such a post is not
 * being made, whatever its status says, and nothing moves it until that step is retried.
 */
export function steerStateOf(status: PostStatus, stopped = false): SteerPostState {
  if (status === "FAILED") return "failed";
  if (status === "PENDING_APPROVAL") return "waiting for approval";
  if (FINISHED.has(status)) return "approved";
  return stopped ? "stopped" : "being made";
}

/**
 * The posts, of the campaign's `postIds`, behind a step that stopped and waits for a person to
 * retry it: a step of their own, or one of the whole campaign (the strategy has no post), which
 * holds every post behind it.
 */
export async function stoppedPostIds(
  deps: Pick<Deps, "prisma">,
  campaignId: string,
  postIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (postIds.length === 0) return new Set();
  const rows = await deps.prisma.agentTask.findMany({
    where: {
      status: { in: ["ESCALATED", "FAILED"] },
      OR: [
        { postId: { in: [...postIds] } },
        { postId: null, graph: { campaignId, status: { in: ["APPROVED", "COMPLETED"] } } },
      ],
    },
    select: { postId: true },
  });
  if (rows.some((row) => row.postId === null)) return new Set(postIds);
  return new Set(rows.flatMap((row) => (row.postId ? [row.postId] : [])));
}

export async function runSteer(
  deps: Deps,
  job: ManagerSteerJob,
  attempt: RunAttempt,
): Promise<void> {
  try {
    await answer(deps, job);
  } catch (error) {
    if (attempt.isLast && !(error instanceof InvalidAgentInput)) {
      await reportJobFailure(deps, {
        campaignId: job.campaignId,
        action: "steer",
        error,
        content: STEER_UNAVAILABLE_REPLY,
      });
    }
    throw error;
  }
}

async function answer(deps: Deps, job: ManagerSteerJob): Promise<void> {
  const campaign = await deps.prisma.campaign.findUnique({
    where: { id: job.campaignId },
    select: {
      id: true,
      clientId: true,
      status: true,
      client: { select: { name: true } },
      posts: {
        orderBy: { ref: "asc" },
        select: { id: true, ref: true, type: true, hook: true, copy: true, status: true },
      },
      thread: {
        select: {
          id: true,
          messages: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: STEER_LIMITS.threadMaxMessages,
            select: { id: true, role: true, kind: true, agent: true, content: true },
          },
        },
      },
    },
  });
  if (!campaign?.thread || campaign.status === "ARCHIVED") return;
  const thread = [...campaign.thread.messages].reverse();
  const threadId = campaign.thread.id;
  // By id: a job deferred for the budget may wake up long after its message left the window.
  const message = await deps.prisma.chatMessage.findUnique({
    where: { id: job.messageId },
    select: { role: true, content: true, threadId: true },
  });
  if (message?.role !== "USER" || message.threadId !== threadId) return;
  const stopped = await stoppedPostIds(
    deps,
    campaign.id,
    campaign.posts.map((post) => post.id),
  );

  let result;
  try {
    result = await runAgentFor(
      deps,
      "MANAGER.steer",
      {
        message: message.content,
        clientName: campaign.client?.name ?? "the client",
        thread: thread.map(({ role, kind, agent, content }) => ({ role, kind, agent, content })),
        posts: campaign.posts.map((post) => ({
          ref: post.ref,
          type: post.type,
          hook: post.hook ?? "",
          caption: captionOf(post.copy).slice(0, STEER_LIMITS.captionMaxChars),
          state: steerStateOf(post.status, stopped.has(post.id)),
        })),
      },
      { taskId: null, campaignId: campaign.id, clientId: campaign.clientId },
    );
  } catch (error) {
    if (error instanceof AgentEscalation) {
      await reportAgentFailure(deps, {
        threadId,
        campaign,
        error,
        content: error.reason === "API_ERROR" ? STEER_UNAVAILABLE_REPLY : STEER_UNREADABLE_REPLY,
      });
      return;
    }
    if (error instanceof InvalidAgentInput) {
      await reportAgentFailure(deps, { threadId, campaign, error, content: INVALID_INPUT_REPLY });
      throw error;
    }
    if (error instanceof BudgetExceeded) {
      await deferForBudget(deps, {
        threadId,
        campaign,
        error,
        job: { name: "manager.steer", data: job },
      });
      return;
    }
    throw error;
  }

  const author = await deps.prisma.user.findUnique({
    where: { id: job.userId },
    select: { id: true, name: true, role: true },
  });
  // The person's own words when the message is about one post; the Manager's cut only when it had
  // to split a message across several.
  const { changes } = result.output;
  const whole = changes.length === 1 && VerbatimText.safeParse(message.content).success;

  // From here nothing throws: a retry would ask the model again and could send a post back twice.
  const outcomes: string[] = [];
  for (const change of changes) {
    const post = campaign.posts.find((row) => row.ref === change.postRef);
    if (!post) continue;
    const waiting: ManagerSteerApplyJob = {
      campaignId: campaign.id,
      postId: post.id,
      messageId: job.messageId,
      userId: job.userId,
      feedback: whole ? message.content : change.feedback.trim(),
      target: change.target,
      tries: 0,
    };
    try {
      outcomes.push(await applyChange(deps, author, post, waiting));
    } catch (error) {
      deps.logger.error({ err: error, postId: post.id }, "could not apply a change from the chat");
      outcomes.push(
        `A problem on our side stopped your note for ${post.ref}. Please send it again.`,
      );
    }
  }
  await sayOrLog(
    deps,
    threadId,
    [result.output.reply.trim(), ...outcomes].filter(Boolean).join(" "),
  );
}

function captionOf(copy: unknown): string {
  const caption = (copy as { caption?: unknown } | null)?.caption;
  return typeof caption === "string" ? caption : "";
}

interface AuthorRow {
  id: string;
  name: string;
  role: ServiceUser["role"];
}

/** Applies one change now or queues it for the post's draft; returns the sentence to report. */
async function applyChange(
  deps: Deps,
  author: AuthorRow | null,
  post: { id: string; ref: string; status: PostStatus },
  change: ManagerSteerApplyJob,
): Promise<string> {
  const sentBack = await sendBack(deps, author, post, change);
  if (sentBack !== null) return sentBack;
  await enqueueManagerSteerApply(deps.queues, change, STEER_APPLY_RETRY_MS);
  return `${post.ref} is still being made, so your note goes to the team as soon as its draft is ready.`;
}

/** What happened to the change, or null when the post is still being made. */
async function sendBack(
  deps: Deps,
  author: AuthorRow | null,
  post: { id: string; ref: string; status: PostStatus },
  change: ManagerSteerApplyJob,
): Promise<string | null> {
  if (await alreadySent(deps, post.id, change)) {
    return `I sent ${post.ref} back to the team with your note.`;
  }
  if (FINISHED.has(post.status)) {
    return `${post.ref} is already approved, so I left it as it is.`;
  }
  if (post.status === "FAILED") {
    return `${post.ref} stopped on a problem, so it can't take a change until it is retried.`;
  }
  if (post.status !== "PENDING_APPROVAL") {
    // A stopped post has no draft on its way: saying the note "goes to the team as soon as its
    // draft is ready" would be a promise nothing keeps (and the note would be dropped hours later).
    const stopped = await stoppedPostIds(deps, change.campaignId, [post.id]);
    if (stopped.has(post.id)) {
      return `${post.ref} has stopped on a problem and is waiting for a person, so I did not send your note. Retry it from its card in this thread, then send the note again.`;
    }
    return null;
  }
  const round = await deps.prisma.approvalRequest.findFirst({
    where: { postId: post.id, status: "PENDING" },
    orderBy: { round: "desc" },
    select: { id: true },
  });
  if (!round) return null;
  if (!author)
    return `I couldn't send ${post.ref} back: the person who asked no longer has an account.`;
  try {
    await decide(deps, toServiceUser(author, null), round.id, {
      decision: "REQUEST_CHANGES",
      feedback: change.feedback,
      target: change.target,
    });
  } catch (error) {
    if (error instanceof AppError) return `I couldn't send ${post.ref} back: ${error.message}`;
    throw error;
  }
  return `I sent ${post.ref} back to the team with your note.`;
}

/** A job that crashed after its decision committed runs again: this note went back already. */
async function alreadySent(
  deps: Deps,
  postId: string,
  change: ManagerSteerApplyJob,
): Promise<boolean> {
  const message = await deps.prisma.chatMessage.findUnique({
    where: { id: change.messageId },
    select: { createdAt: true },
  });
  if (!message) return false;
  const decision = await deps.prisma.approvalDecision.findFirst({
    where: {
      decision: "REQUEST_CHANGES",
      userId: change.userId,
      feedback: change.feedback,
      request: { postId },
      createdAt: { gte: message.createdAt },
    },
    select: { id: true },
  });
  return decision !== null;
}

/** manager.steerApply: looks at the post again, and either applies the change or waits on. */
export async function runSteerApply(deps: Deps, job: ManagerSteerApplyJob): Promise<void> {
  const post = await deps.prisma.post.findUnique({
    where: { id: job.postId },
    select: {
      id: true,
      ref: true,
      status: true,
      campaign: { select: { status: true, thread: { select: { id: true } } } },
    },
  });
  if (!post) {
    const gone = await deps.prisma.campaign.findUnique({
      where: { id: job.campaignId },
      select: { status: true, thread: { select: { id: true } } },
    });
    if (gone?.thread && gone.status !== "ARCHIVED") {
      await sayOrLog(
        deps,
        gone.thread.id,
        "That post no longer exists, so I did not send your note.",
      );
    }
    return;
  }
  const threadId = post.campaign.thread?.id;
  if (!threadId || post.campaign.status === "ARCHIVED") return;
  const author = await deps.prisma.user.findUnique({
    where: { id: job.userId },
    select: { id: true, name: true, role: true },
  });
  const outcome = await sendBack(deps, author, post, job);
  if (outcome !== null) {
    await sayOrLog(deps, threadId, outcome);
    return;
  }
  if (job.tries + 1 >= STEER_APPLY_MAX_TRIES) {
    await say(
      deps,
      threadId,
      `${post.ref} still isn't ready after two hours, so I did not send your note. Send it again when its draft is up.`,
    );
    return;
  }
  await enqueueManagerSteerApply(
    deps.queues,
    { ...job, tries: job.tries + 1 },
    STEER_APPLY_RETRY_MS,
  );
}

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

/** For replies after a change was applied, when a throw would make BullMQ run the job again. */
async function sayOrLog(deps: Deps, threadId: string, content: string): Promise<void> {
  try {
    await say(deps, threadId, content);
  } catch (error) {
    deps.logger.error({ err: error, threadId }, "could not post the Manager's reply");
  }
}
