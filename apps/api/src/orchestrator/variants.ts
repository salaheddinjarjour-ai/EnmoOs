import type { DbClient, DbTransaction } from "@enmo/db";
import { UnrecoverableError } from "bullmq";
import type { Deps } from "../deps";
import type { AdaptRenderJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { advance } from "./graph";
import { reportProgress } from "./progress";
import type { TaskWithContext } from "./tasks";
import { CURRENT_FRAME_WHERE, frameOrder, isVideoPostType, variantVideoOf } from "./variant-frames";

/*
 * The Adapter's loop (DESIGN §C "Adapter", §D "task.run", §F "Adapter formats"). Owned by Phase 5
 * U2; Step A left the final signatures and the seams that call them:
 *
 *   runAdapt           task.run for an ADAPTER adapt task (run-task.ts)
 *   renderAdaptFrame   adapt.render (jobs/processors/adapt-render.ts)
 *   onFrameRendered    a frame reached READY or FAILED
 *   onVariantAssembled video.assemble stored a variant's video, or gave up (variant-video.ts)
 *   reAdaptForPost     a master take changed after the post was adapted (vault-takes.ts,
 *                      services/posts.ts editCopy for a post outside any plan)
 *   variantsReady      whether every variant of a post can publish its frames
 *   driveStaleAdapts   tick.sweeper's part (sweeper.ts)
 *
 * The storage contract they write is variant-frames.ts'. Until U2 lands the Adapter, runAdapt
 * passes the post through unadapted: the task SUCCEEDS without variants and the post publishes its
 * masters (as renditions where a platform needs them), exactly as in Phase 4.
 */

type Db = DbClient | DbTransaction;

/** Why a post's variants are cut again outside the plan's adapt task. */
export type ReAdaptReason =
  /** A Vault regenerate outside any plan replaced a master take. */
  | "takeReplaced"
  /** A human copy edit changed the words set on the frames of a post outside any plan. */
  | "copyEdited";

/** How a video.assemble ended for a variant. */
export type AssemblyOutcome = { ok: true } | { ok: false; reason: string };

/**
 * task.run for an ADAPTER adapt task (RUNNING, its post ADAPTING). Builds AdapterInput from the
 * post's READY current masters, copy (adapterCopyOf) and targets (adapterTargets), runs
 * ADAPTER.adapt, upserts one PostVariant per target (caption and hashtags from variantTextOf, so
 * the approval hash matches what publisher.schedule derives), writes one QUEUED VARIANT_FRAME
 * Asset per planned frame, queues adapt.render for each and leaves the task WAITING until every
 * frame is READY (and every video variant assembled); then it SUCCEEDS and the graph advances.
 * AgentEscalation and BudgetExceeded propagate to runTask, which hands them off.
 */
export async function runAdapt(deps: Deps, task: TaskWithContext): Promise<void> {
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
 * adapt.render: renders the frame at `position` of `variantId` (version `version`) with sharp from
 * its master (renderVariantFrame at FORMAT_PIXELS[format], JPEG at ADAPT_JPEG_QUALITY), stores it
 * and marks it READY, then onFrameRendered. A stale job (another version is current) does nothing;
 * on BullMQ's last attempt the frame FAILS.
 */
export function renderAdaptFrame(
  _deps: Deps,
  job: AdaptRenderJob,
  _attempt: RunAttempt,
): Promise<void> {
  return Promise.reject(
    new UnrecoverableError(
      `adapt.render for variant ${job.variantId} frame ${job.position} has no renderer yet`,
    ),
  );
}

/**
 * A frame settled (READY or FAILED): queues video.assemble once a video variant's frames are all
 * READY, hands the task to people when a frame failed, and SUCCEEDS the WAITING task once
 * variantsReady.
 */
export function onFrameRendered(_deps: Deps, _assetId: string): Promise<void> {
  return Promise.resolve();
}

/** video.assemble finished a variant (stored on PostVariant.overlay) or gave up on it. */
export function onVariantAssembled(
  _deps: Deps,
  _variantId: string,
  _outcome: AssemblyOutcome,
): Promise<void> {
  return Promise.resolve();
}

/**
 * The post's masters (or the words its frames carry) changed after it was adapted, outside the
 * plan's adapt task: its variants are cut again so no stale frame is approved or published.
 * Called after the change committed.
 */
export function reAdaptForPost(
  _deps: Deps,
  _postId: string,
  _reason: ReAdaptReason,
): Promise<void> {
  return Promise.resolve();
}

/**
 * Whether every variant of the post that the Adapter cut can publish: each has current frames, all
 * READY, and a video variant (REEL, TIKTOK) has its video assembled from exactly those frames'
 * masters. A post without cut variants is trivially ready.
 */
export async function variantsReady(db: Db, postId: string): Promise<boolean> {
  const post = await db.post.findUnique({
    where: { id: postId },
    select: {
      type: true,
      variants: {
        select: {
          id: true,
          overlay: true,
          frames: {
            where: CURRENT_FRAME_WHERE,
            orderBy: frameOrder(),
            select: { status: true, parentAssetId: true },
          },
        },
      },
    },
  });
  if (!post) return false;
  return post.variants.every((variant) => {
    if (variant.frames.length === 0) return true;
    if (!variant.frames.every((frame) => frame.status === "READY")) return false;
    if (!isVideoPostType(post.type)) return true;
    const video = variantVideoOf(variant);
    const clips = variant.frames.map((frame) => frame.parentAssetId);
    return (
      video !== null &&
      video.clipAssetIds.length === clips.length &&
      video.clipAssetIds.every((id, index) => id === clips[index])
    );
  });
}

/**
 * tick.sweeper: WAITING adapt tasks whose frame or video job was lost get it again. Returns how
 * many jobs it queued.
 */
export function driveStaleAdapts(_deps: Deps): Promise<number> {
  return Promise.resolve(0);
}
