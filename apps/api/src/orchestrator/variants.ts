import { AgentEscalation, BudgetExceeded, InvalidAgentInput } from "@enmo/agents";
import type { DbTransaction } from "@enmo/db";
import { AdapterInput, Feedback } from "@enmo/shared";
import type { Deps } from "../deps";
import { parseStored } from "../lib/stored";
import { afterCommit } from "./after-commit";
import { runAgentFor } from "./agent-run";
import {
  approvalCreated,
  approvalResolved,
  cancelOpenRounds,
  currentContentHash,
  openApprovalRound,
} from "./approval-round";
import { asSentence, failTask, handOffFromEscalation, handOffFromInvalidInput } from "./escalation";
import { EventBatch } from "./events";
import { advance } from "./graph";
import { shareLockCampaign } from "./locks";
import { FROZEN_POST_STATUSES, postUpdated, requireTransition } from "./post-status";
import { reportProgress } from "./progress";
import { cancelScheduledForPost } from "./publishing";
import { runContextOf, storedCopy } from "./takes";
import type { TaskWithContext } from "./tasks";
import { completeAdaptIfReady } from "./variant-completion";
import { CURRENT_FRAME_WHERE } from "./variant-frames";
import {
  prepareAdapt,
  previousVariantsOf,
  queueFrameRenders,
  writeVariantPlan,
} from "./variant-plan";

export {
  onFrameRendered,
  onVariantAssembled,
  variantsReady,
  type AssemblyOutcome,
} from "./variant-completion";
export { renderAdaptFrame } from "./variant-render";
export { driveStaleAdapts } from "./variant-sweep";

/*
 * The Adapter's loop (DESIGN §C "Adapter", §D "task.run", §F "Adapter formats"): the post's 9:16
 * masters become one variant per platform in its native format. The Adapter plans every frame
 * (which master, the crop, the overlay), sharp renders each (adapt.render), a video variant's
 * scene clips are joined (video.assemble), and the adapt task waits (WAITING) until every variant
 * can publish, then SUCCEEDS and the graph advances.
 *
 *   variant-plan        AdapterInput from the database; the plan written as variants and frames
 *   variant-render      adapt.render: one frame cut, overlaid and stored as a JPEG
 *   variant-completion  frames and videos settling: the task completes or goes to people
 *   variant-sweep       tick.sweeper re-drives frames and videos whose job was lost
 *   variant-frames      the storage contract every reader shares (approval, QA, publishing)
 */

/** Why a post's variants are cut again outside the plan's adapt task. */
export type ReAdaptReason =
  /** A Vault regenerate outside any plan replaced a master take. */
  | "takeReplaced"
  /** A human copy edit changed the words set on the frames of a post outside any plan. */
  | "copyEdited";

/**
 * task.run for an ADAPTER adapt task (RUNNING, its post ADAPTING). Builds AdapterInput from the
 * post's READY current masters, copy (adapterCopyOf) and targets (adapterTargets), with the task's
 * feedback verbatim and, on a revision, the variants being revised; runs ADAPTER.adapt, writes the
 * plan (writeVariantPlan) with the task WAITING in the same transaction, then queues adapt.render
 * for every new frame. A plan whose variants already hold exactly these frames completes at once.
 * AgentEscalation and BudgetExceeded propagate to runTask, which hands them off.
 */
export async function runAdapt(deps: Deps, task: TaskWithContext): Promise<void> {
  const { post } = task;
  const client = task.graph.campaign.client;
  if (!post || !client) {
    throw new Error(`AgentTask ${task.id} is not attached to a post of a client`);
  }
  const copy = storedCopy(post);
  if (!copy) {
    await failTask(deps, task.id, {
      reason: "FAILED",
      issues: [],
      message: "has no copy to adapt.",
    });
    return;
  }
  // A re-run (retry, budget roll-over) revises what the first run was given, not its own frames.
  const earlier = AdapterInput.safeParse(task.input);
  const prepared = await prepareAdapt(deps.prisma, {
    post,
    client,
    copy,
    feedback:
      task.feedback === null
        ? null
        : parseStored(Feedback, task.feedback, `AgentTask ${task.id}.feedback`),
    previousVariants: earlier.success
      ? earlier.data.previousVariants
      : await previousVariantsOf(deps.prisma, post),
  });
  if (prepared.kind === "noMasters") {
    await failTask(deps, task.id, {
      reason: "NO_MASTERS",
      issues: [],
      message: "has no rendered take to cut the platform frames from.",
    });
    return;
  }
  if (prepared.kind === "noTargets") {
    // No platform of the post takes its type: nothing to cut, and nothing publishes it anyway.
    await succeedWithoutVariants(deps, task);
    return;
  }
  await deps.prisma.agentTask.update({
    where: { id: task.id },
    data: { input: prepared.input },
  });

  const { output } = await runAgentFor(deps, "ADAPTER.adapt", prepared.input, runContextOf(task));

  const events = new EventBatch();
  const created = await deps.prisma.$transaction(
    async (tx) => {
      const { count } = await tx.agentTask.updateMany({
        where: { id: task.id, status: "RUNNING" },
        data: { status: "WAITING", output, error: null },
      });
      if (count === 0) return null;
      return writeVariantPlan(
        tx,
        { post, copy, masters: prepared.masters, plan: output, taskId: task.id },
        events,
      );
    },
    { timeout: 30_000 },
  );
  if (!created) return;
  await events.publish(deps);
  await queueFrameRenders(deps, created, task.id);
  await reportProgress(deps, task.graphId, [
    { taskId: task.id, agent: task.agent, postRef: post.ref, state: "waiting" },
  ]);
  if (created.length === 0) await completeAdaptIfReady(deps, task.id);
}

async function succeedWithoutVariants(deps: Deps, task: TaskWithContext): Promise<void> {
  const { count } = await deps.prisma.agentTask.updateMany({
    where: { id: task.id, status: "RUNNING" },
    data: { status: "SUCCEEDED", error: null, finishedAt: deps.clock.now() },
  });
  if (count === 0) return;
  try {
    await reportProgress(deps, task.graphId, [
      { taskId: task.id, agent: task.agent, postRef: task.post?.ref ?? null, state: "done" },
    ]);
  } finally {
    await advance(deps, task.graphId);
  }
}

/**
 * The post's masters (or the words its frames carry) changed after it was adapted, outside the
 * plan's adapt task: its variants are cut again so no stale frame is approved or published. Called
 * after the change committed, for a post outside any plan: the Adapter re-plans from the variants
 * it cut before (previousVariants), variants whose frames change are cut as their next version,
 * and when that changes what an open or approved round covers (its contentHash), the round is
 * cancelled with any scheduled publishing and a new one opens, as for an edit after approval. A
 * post never adapted, published or archived is left alone; an Adapter that can't re-plan raises
 * an alert (no task exists to escalate) and the post keeps its frames.
 */
export async function reAdaptForPost(
  deps: Deps,
  postId: string,
  reason: ReAdaptReason,
): Promise<void> {
  const post = await deps.prisma.post.findUnique({
    where: { id: postId },
    include: { client: true, campaign: { select: { status: true } } },
  });
  if (!post || post.campaign.status === "ARCHIVED" || FROZEN_POST_STATUSES.has(post.status)) {
    return;
  }
  const framed = await deps.prisma.asset.count({ where: { postId, ...CURRENT_FRAME_WHERE } });
  const copy = storedCopy(post);
  if (framed === 0 || !copy) return;

  const alert = (why: string) =>
    new EventBatch()
      .alert({
        kind: "failed",
        entityType: "Post",
        entityId: post.id,
        message: asSentence(
          `The Adapter couldn't cut ${post.ref}'s platform frames again after ${reason === "copyEdited" ? "its copy was edited" : "a take was replaced"}: ${why}. The post keeps its previous frames`,
        ),
        clientId: post.clientId,
        campaignId: post.campaignId,
      })
      .publish(deps);

  try {
    const prepared = await prepareAdapt(deps.prisma, {
      post,
      client: post.client,
      copy,
      feedback: null,
      previousVariants: await previousVariantsOf(deps.prisma, post),
    });
    if (prepared.kind !== "input") return;
    const { output } = await runAgentFor(deps, "ADAPTER.adapt", prepared.input, {
      taskId: null,
      campaignId: post.campaignId,
      clientId: post.clientId,
    });

    const events = new EventBatch();
    const created = await deps.prisma.$transaction(
      async (tx) => {
        await shareLockCampaign(tx, post.campaignId);
        const current = await tx.post.findUnique({
          where: { id: postId },
          select: { status: true },
        });
        if (!current || FROZEN_POST_STATUSES.has(current.status)) return null;
        const frames = await writeVariantPlan(
          tx,
          { post, copy, masters: prepared.masters, plan: output, taskId: null },
          events,
        );
        await reopenApprovalIfChanged(tx, deps, postId, reason, events);
        return frames;
      },
      { timeout: 30_000 },
    );
    if (!created) return;
    await events.publish(deps);
    await queueFrameRenders(deps, created, null);
  } catch (error) {
    if (
      error instanceof AgentEscalation ||
      error instanceof InvalidAgentInput ||
      error instanceof BudgetExceeded
    ) {
      const why =
        error instanceof AgentEscalation
          ? handOffFromEscalation(error).message
          : error instanceof InvalidAgentInput
            ? handOffFromInvalidInput(error).message
            : "the daily token budget is spent";
      await afterCommit(deps, "alerting a failed re-adapt", () => alert(why));
      return;
    }
    await afterCommit(deps, "alerting a failed re-adapt", () =>
      alert(error instanceof Error ? error.message : String(error)),
    );
    throw error;
  }
}

/**
 * The edit-after-approval path for a re-adapt: when the post's open or approved rounds no longer
 * cover what it shows (the frames, their video or the variants' text moved), they are cancelled
 * with the scheduled publishing and round N+1 opens on the new content.
 */
async function reopenApprovalIfChanged(
  tx: DbTransaction,
  deps: Deps,
  postId: string,
  reason: ReAdaptReason,
  events: EventBatch,
): Promise<void> {
  const open = await tx.approvalRequest.findMany({
    where: { postId, status: { in: ["PENDING", "APPROVED"] } },
    select: { contentHash: true },
  });
  if (open.length === 0) return;
  const hash = await currentContentHash(tx, postId);
  if (open.every((round) => round.contentHash === hash)) return;
  const cancelled = await cancelOpenRounds(tx, postId, deps.clock.now());
  if (cancelled.length === 0) return;
  await cancelScheduledForPost(tx, events, postId, reason);
  const updated = await requireTransition(tx, postId, "PENDING_APPROVAL", { approvedAt: null });
  const request = await openApprovalRound(tx, updated);
  const context = { campaignId: updated.campaignId, clientId: updated.clientId };
  for (const round of cancelled) approvalResolved(events, round, context);
  approvalCreated(events, request, context);
  postUpdated(events, updated);
}
