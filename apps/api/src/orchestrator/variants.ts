import { AgentEscalation, BudgetExceeded, InvalidAgentInput } from "@enmo/agents";
import type { Client, DbClient, DbTransaction, Post, Prisma } from "@enmo/db";
import { AdapterInput, Feedback, type CopywriterOutput } from "@enmo/shared";
import type { Deps } from "../deps";
import {
  enqueueVariantReAdapt,
  type ReAdaptReason,
  type RequeueToken,
  type VariantReAdaptJob,
} from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { parseStored } from "../lib/stored";
import { afterCommit } from "./after-commit";
import { runAgentFor, type RunContext } from "./agent-run";
import { lockReopenableRounds } from "./approval-round";
import { designForPost, previousDesignOf, type DesignOutcome } from "./design";
import {
  asSentence,
  escalateTask,
  failTask,
  handOffFromEscalation,
  handOffFromInvalidInput,
  handOffWhy,
  type HandOff,
} from "./escalation";
import { EventBatch } from "./events";
import { plannedGraphOf } from "./feedback";
import { advance } from "./graph";
import { lockPost, shareLockCampaign } from "./locks";
import { masterImages } from "./master-images";
import { reportProgress } from "./progress";
import { budgetDeferral, runContextOf, storedCopy } from "./takes";
import type { TaskWithContext } from "./tasks";
import {
  holdApprovalForReCut,
  openReCutApproval,
  REVIEWABLE_STATUSES,
  type OpenReCutOptions,
} from "./variant-approval";
import { completeAdaptIfReady } from "./variant-completion";
import { CURRENT_FRAME_WHERE } from "./variant-frames";
import {
  adapterMastersOf,
  adaptBasisOf,
  prepareAdapt,
  previousVariantsOf,
  queueFrameRenders,
  variantsInStep,
  writeVariantPlan,
  type AdaptPreparation,
} from "./variant-plan";

export type { ReAdaptReason } from "../jobs/queues";

export {
  onFrameRendered,
  onVariantAssembled,
  variantsReady,
  type AssemblyOutcome,
} from "./variant-completion";
export { renderAdaptFrame } from "./variant-render";
export { driveStaleAdapts, driveStaleReCuts } from "./variant-sweep";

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
 *   variant-sweep       tick.sweeper re-drives frames, videos and re-cuts whose job was lost
 *   variant-approval    a re-cut post's approval: held while it is cut, opened once it is ready
 *   variant-frames      the storage contract every reader shares (approval, QA, publishing)
 */

/**
 * The Designer's step for a video post (design.ts), before the Adapter plans: the spec every video
 * variant will render, null for a photo post, or the hand-off when the design stayed weak.
 */
async function designBeforeAdapt(
  deps: Deps,
  prepared: Extract<AdaptPreparation, { kind: "input" }>,
  subject: { post: Post; client: Client; copy: CopywriterOutput; feedback: Feedback | null },
  context: RunContext,
): Promise<DesignOutcome> {
  return designForPost(deps, {
    post: subject.post,
    client: subject.client,
    copy: subject.copy,
    masters: prepared.masters,
    feedback: subject.feedback,
    previousDesign: await previousDesignOf(deps.prisma, subject.post.id),
    basis: adaptBasisOf(prepared.masters, subject.copy),
    context,
  });
}

/**
 * task.run for an ADAPTER adapt task (RUNNING, its post ADAPTING). Builds AdapterInput from the
 * post's READY current masters, copy (adapterCopyOf) and targets (adapterTargets), with the task's
 * feedback verbatim and, on a revision, the variants being revised; for a video post, runs the
 * Designer first (designBeforeAdapt: the spec its video renders, composed from the same masters
 * and copy, with the same feedback verbatim); runs ADAPTER.adapt, writes the plan
 * (writeVariantPlan, the design with it) with the task WAITING in the same transaction, then queues
 * adapt.render for every new frame. A plan whose variants already hold exactly these frames
 * completes at once. AgentEscalation and BudgetExceeded propagate to runTask, which hands them off;
 * a design still weak after its iterations hands the task to people here, as weak takes do.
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
  const feedback =
    task.feedback === null
      ? null
      : parseStored(Feedback, task.feedback, `AgentTask ${task.id}.feedback`);
  // A re-run (retry, budget roll-over) revises what the first run was given, not its own frames.
  const earlier = AdapterInput.safeParse(task.input);
  const prepared = await prepareAdapt(deps.prisma, {
    post,
    client,
    copy,
    feedback,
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

  const designed = await designBeforeAdapt(
    deps,
    prepared,
    { post, client, copy, feedback },
    runContextOf(task),
  );
  if (designed.kind === "weak") {
    await escalateTask(deps, task.id, designed.handOff);
    return;
  }
  const design = designed.kind === "designed" ? designed.design : null;

  const images = await masterImages(deps, prepared.masters);
  const { output } = await runAgentFor(deps, "ADAPTER.adapt", prepared.input, runContextOf(task), {
    ...(images ? { images } : {}),
  });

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
        { post, copy, masters: prepared.masters, plan: output, taskId: task.id, design },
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

/* ─── re-cuts outside any plan ───────────────────────────────────────────────────────────────── */

/** How often a re-cut plans again when the post changed under it before its plan was written. */
const REPLAN_LIMIT = 3;

const REASON_TEXT: Readonly<Record<ReAdaptReason, string>> = {
  takeReplaced: "a take was replaced",
  copyEdited: "its copy was edited",
  outOfStep: "they fell out of step with it",
};

/**
 * After the change that made the frames of a post outside any plan stale has committed (a Vault
 * take promoted, a copy edit of the frames' words; the change held the post's approval,
 * variant-approval.ts): queues its re-cut. `token` names that change, so a repeated trigger is one
 * job. A lost enqueue is picked up by the sweeper (variant-sweep.ts driveStaleReCuts), so it is
 * logged rather than failing a change that already committed.
 */
export async function requestReAdapt(
  deps: Pick<Deps, "queues" | "logger">,
  postId: string,
  reason: ReAdaptReason,
  token: RequeueToken,
): Promise<void> {
  await afterCommit(deps, "queueing a re-cut of a post's platform frames", () =>
    enqueueVariantReAdapt(deps.queues, { postId, reason }, { token }),
  );
}

type ReCutPost = Prisma.PostGetPayload<{
  include: { client: true; campaign: { select: { status: true } } };
}>;

/** The post, when it is one a re-cut applies to: outside any plan, reviewable, with cut frames. */
async function reCutSubject(
  db: DbClient | DbTransaction,
  postId: string,
): Promise<{ post: ReCutPost; copy: CopywriterOutput } | null> {
  const post = await db.post.findUnique({
    where: { id: postId },
    include: { client: true, campaign: { select: { status: true } } },
  });
  if (!post || post.campaign.status === "ARCHIVED" || !REVIEWABLE_STATUSES.has(post.status)) {
    return null;
  }
  const copy = storedCopy(post);
  if (!copy || (await plannedGraphOf(db, postId)) !== null) return null;
  const framed = await db.asset.count({ where: { postId, ...CURRENT_FRAME_WHERE } });
  return framed > 0 ? { post, copy } : null;
}

/** Opens the post's round in its own transaction (variant-approval.ts openReCutApproval). */
async function openRound(deps: Deps, postId: string, options: OpenReCutOptions = {}) {
  const events = new EventBatch();
  await deps.prisma.$transaction((tx) => openReCutApproval(tx, deps, postId, events, options));
  await afterCommit(deps, "announcing a re-cut post's round", () => events.publish(deps));
}

/**
 * variant.readapt (DESIGN §D "Request Changes": outside any plan, reAdaptForPost re-cuts the
 * variants): the frames of a post outside any plan no longer match what it shows, so the Adapter
 * plans them again from its current masters and copy, with the variants it cut before as
 * previousVariants. Variants whose frames change are cut as their next version; the post's round
 * opens once they are in step with it and can all publish (at once when every frame is kept).
 *
 * Nothing is planned twice for one state of the post: a post whose variants are in step already
 * only has its round opened (the change a job was for was re-cut by an earlier one). The plan is
 * written under the post's locks (campaign, rounds, post: the order of every change that makes
 * frames stale, which takes them too) after checking that the post still shows the masters and
 * words the Adapter planned from; if it moved on meanwhile (another take, another edit), the
 * Adapter plans again from what it shows then, so no re-cut ever writes frames of an older state.
 *
 * An Adapter that can't plan (it escalated, the input is invalid, nothing to cut from) raises an
 * alert, and the post keeps its previous frames: its round opens on them. A spent daily budget
 * defers the job to just after UTC midnight. Other errors are retried by BullMQ; after its last
 * attempt an alert says so, and the sweeper tries again later (the post still has no round).
 */
export async function reAdaptForPost(
  deps: Deps,
  job: VariantReAdaptJob,
  attempt: RunAttempt,
): Promise<void> {
  try {
    for (let run = 0; run < REPLAN_LIMIT; run += 1) {
      if ((await reCutOnce(deps, job)) === "done") return;
    }
    throw new Error("the post kept changing while its frames were planned again");
  } catch (error) {
    await handleReCutError(deps, job, attempt, error);
  }
}

async function reCutOnce(deps: Deps, job: VariantReAdaptJob): Promise<"done" | "moved"> {
  const subject = await reCutSubject(deps.prisma, job.postId);
  if (!subject) return "done";
  const { post, copy } = subject;
  if (await variantsInStep(deps.prisma, post)) {
    await openRound(deps, post.id);
    return "done";
  }
  const prepared = await prepareAdapt(deps.prisma, {
    post,
    client: post.client,
    copy,
    feedback: null,
    previousVariants: await previousVariantsOf(deps.prisma, post),
  });
  if (prepared.kind !== "input") {
    await alertReCut(
      deps,
      post,
      job.reason,
      prepared.kind === "noMasters"
        ? "the post has no rendered take to cut them from"
        : "no platform of the post takes its type",
    );
    await openRound(deps, post.id, { keepFrames: true });
    return "done";
  }
  const basis = adaptBasisOf(prepared.masters, copy);
  const context = { taskId: null, campaignId: post.campaignId, clientId: post.clientId };
  const designed = await designBeforeAdapt(
    deps,
    prepared,
    { post, client: post.client, copy, feedback: null },
    context,
  );
  if (designed.kind === "weak") {
    // No task to escalate: an alert, and the post keeps its previous frames and design.
    await alertWeakDesign(deps, post, job.reason, designed.handOff);
    await openRound(deps, post.id, { keepFrames: true });
    return "done";
  }
  const design = designed.kind === "designed" ? designed.design : null;
  const images = await masterImages(deps, prepared.masters);
  const { output } = await runAgentFor(deps, "ADAPTER.adapt", prepared.input, context, {
    ...(images ? { images } : {}),
  });

  const events = new EventBatch();
  const written = await deps.prisma.$transaction(
    async (tx) => {
      // Campaign, rounds, then the post: the order every change of its masters or copy takes.
      await shareLockCampaign(tx, post.campaignId);
      await lockReopenableRounds(tx, post.id);
      await lockPost(tx, post.id);
      const now = await reCutSubject(tx, post.id);
      if (!now) return "done" as const;
      const masters = await adapterMastersOf(tx, post.id);
      if (adaptBasisOf(masters, now.copy) !== basis) return "moved" as const;
      // Another re-cut planned this very state meanwhile: its frames are on their way.
      if (await variantsInStep(tx, now.post)) return "done" as const;
      const frames = await writeVariantPlan(
        tx,
        { post: now.post, copy: now.copy, masters, plan: output, taskId: null, design },
        events,
      );
      if (frames.length > 0) {
        // Nothing approves frames still being cut: a round opens once they are all rendered.
        await holdApprovalForReCut(tx, deps, post.id, "variantsRecut", events);
      } else {
        await openReCutApproval(tx, deps, post.id, events);
      }
      return frames;
    },
    { timeout: 30_000 },
  );
  if (written === "moved") return "moved";
  if (written === "done") return "done";
  await afterCommit(deps, "announcing a re-cut", () => events.publish(deps));
  await queueFrameRenders(deps, written, null);
  return "done";
}

async function handleReCutError(
  deps: Deps,
  job: VariantReAdaptJob,
  attempt: RunAttempt,
  error: unknown,
): Promise<void> {
  if (error instanceof BudgetExceeded) {
    const { requeue, delayMs } = budgetDeferral(deps);
    await enqueueVariantReAdapt(deps.queues, job, { token: requeue, delayMs });
    return;
  }
  const post = await deps.prisma.post.findUnique({ where: { id: job.postId } });
  if (error instanceof AgentEscalation || error instanceof InvalidAgentInput) {
    const why =
      error instanceof AgentEscalation
        ? handOffWhy(handOffFromEscalation(error))
        : handOffFromInvalidInput(error).message;
    if (post) {
      await alertReCut(deps, post, job.reason, why);
      await openRound(deps, post.id, { keepFrames: true });
    }
    return;
  }
  if (attempt.isLast && post) {
    const why = error instanceof Error ? error.message : String(error);
    await alertReCut(deps, post, job.reason, why, { retried: true });
  }
  throw error;
}

/**
 * A re-cut whose new design stayed weak through its iterations (design.ts): the Visual Director's
 * own verdict, so the alert carries it; the post keeps the frames and design it had.
 */
async function alertWeakDesign(
  deps: Deps,
  post: Pick<Post, "id" | "ref" | "clientId" | "campaignId">,
  reason: ReAdaptReason,
  handOff: HandOff,
): Promise<void> {
  await afterCommit(deps, "alerting a weak re-cut design", () =>
    new EventBatch()
      .alert({
        kind: "escalated",
        entityType: "Post",
        entityId: post.id,
        message: asSentence(
          `The Visual Director ${handOff.message} after ${REASON_TEXT[reason]}. The post keeps its previous frames and design`,
        ),
        clientId: post.clientId,
        campaignId: post.campaignId,
      })
      .publish(deps),
  );
}

async function alertReCut(
  deps: Deps,
  post: Pick<Post, "id" | "ref" | "clientId" | "campaignId">,
  reason: ReAdaptReason,
  why: string,
  { retried = false }: { retried?: boolean } = {},
): Promise<void> {
  const outcome = retried
    ? "It will be tried again, and the post waits for it"
    : "The post keeps its previous frames";
  await afterCommit(deps, "alerting a failed re-cut", () =>
    new EventBatch()
      .alert({
        kind: "failed",
        entityType: "Post",
        entityId: post.id,
        message: asSentence(
          `The Adapter couldn't cut ${post.ref}'s platform frames again after ${REASON_TEXT[reason]}: ${why}. ${outcome}`,
        ),
        clientId: post.clientId,
        campaignId: post.campaignId,
      })
      .publish(deps),
  );
}
