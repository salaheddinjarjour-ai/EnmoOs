import type { Asset, DbClient, DbTransaction } from "@enmo/db";
import {
  PLATFORM_LABEL,
  VARIANT_FORMAT_ASPECT_RATIO,
  VariantFrameParams,
  type AlertPayload,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { enqueueVideoAssemble } from "../jobs/queues";
import { afterCommit } from "./after-commit";
import { asSentence, handOffTaskIn, reportHandOff, type HandOff } from "./escalation";
import { EventBatch } from "./events";
import { advance } from "./graph";
import { postUpdated } from "./post-status";
import { reportProgress } from "./progress";
import { assetUpdated } from "./takes";
import { loadTask, type TaskWithContext } from "./tasks";
import { openReCutApproval } from "./variant-approval";
import { CURRENT_FRAME_WHERE, frameOrder, isVideoPostType } from "./variant-frames";
import { assembledFromFrames, variantsReady } from "./variant-plan";

export { variantsReady } from "./variant-plan";

/*
 * How an adapt task's frames and videos settle (DESIGN §D "task.run"): the task waits (WAITING)
 * until every variant it cut can publish (variantsReady), then SUCCEEDS and the graph advances, as
 * take-completion.ts does for the Visual Director. A video variant's video is queued once its
 * frames are all rendered. Outside any plan (a re-cut, variants.ts reAdaptForPost) no task waits:
 * the frame or video that makes the post's variants ready opens its approval round instead
 * (variant-approval.ts). A frame that won't render, or a video that won't assemble, hands the
 * task to people (ESCALATED; outside any plan, an alert, and no round opens on it).
 */

type Db = DbClient | DbTransaction;

/** How a video.assemble ended for a variant. */
export type AssemblyOutcome = { ok: true } | { ok: false; reason: string };

/** The adapt task a frame belongs to (VariantFrameParams.taskId); null outside any plan. */
export function frameTaskId(frame: Pick<Asset, "params">): string | null {
  const params = VariantFrameParams.safeParse(frame.params);
  return params.success ? params.data.taskId : null;
}

/** The WAITING adapt task SUCCEEDS once every variant it cut can publish; the graph moves on. */
export async function completeAdaptIfReady(deps: Deps, taskId: string): Promise<boolean> {
  const task = await loadTask(deps.prisma, taskId);
  if (!task || task.status !== "WAITING" || !task.postId) return false;
  if (!(await variantsReady(deps.prisma, task.postId))) return false;
  const { count } = await deps.prisma.agentTask.updateMany({
    where: { id: task.id, status: "WAITING" },
    data: { status: "SUCCEEDED", error: null, finishedAt: deps.clock.now() },
  });
  if (count === 0) return false;
  try {
    await reportProgress(deps, task.graphId, [
      { taskId: task.id, agent: task.agent, postRef: task.post?.ref ?? null, state: "done" },
    ]);
  } finally {
    await advance(deps, task.graphId);
  }
  return true;
}

/**
 * A frame settled. READY: once every current frame of a video variant is, its video.assemble is
 * queued (one job per frame version, so the frames finishing together queue it once); then the
 * WAITING task completes if that was the last thing it waited on. FAILED (the hand-off normally
 * commits with that status, failFrame): the waiting task is handed on, as a backstop.
 */
export async function onFrameRendered(deps: Deps, assetId: string): Promise<void> {
  const frame = await deps.prisma.asset.findUnique({ where: { id: assetId } });
  if (!frame || frame.role !== "VARIANT_FRAME" || !frame.variantId || !frame.isCurrent) return;
  if (frame.status === "FAILED") {
    await handOffFailedFrame(deps, frame);
    return;
  }
  if (frame.status !== "READY") return;
  const variant = await deps.prisma.postVariant.findUnique({
    where: { id: frame.variantId },
    select: {
      id: true,
      overlay: true,
      post: { select: { type: true } },
      frames: {
        where: CURRENT_FRAME_WHERE,
        orderBy: frameOrder(),
        select: { status: true, parentAssetId: true },
      },
    },
  });
  if (!variant) return;
  if (
    isVideoPostType(variant.post.type) &&
    variant.frames.every((current) => current.status === "READY") &&
    !assembledFromFrames(variant, variant.frames)
  ) {
    await enqueueVideoAssemble(deps.queues, { variantId: variant.id, version: frame.version });
  }
  const taskId = frameTaskId(frame);
  if (taskId) await completeAdaptIfReady(deps, taskId);
  else if (frame.postId) await openApprovalOnceReCut(deps, frame.postId);
}

/**
 * video.assemble stored a variant's video (post.updated tells the web; the adapt task may complete,
 * or outside any plan the post's round may open), or gave up on it.
 */
export async function onVariantAssembled(
  deps: Deps,
  variantId: string,
  outcome: AssemblyOutcome,
): Promise<void> {
  const variant = await deps.prisma.postVariant.findUnique({
    where: { id: variantId },
    select: {
      id: true,
      platform: true,
      format: true,
      post: true,
      frames: { where: CURRENT_FRAME_WHERE, orderBy: frameOrder(), select: { params: true } },
    },
  });
  if (!variant) return;
  const taskId = variant.frames.map(frameTaskId).find((id) => id !== null) ?? null;
  if (outcome.ok) {
    await afterCommit(deps, "announcing an assembled video", () =>
      postUpdated(new EventBatch(), variant.post).publish(deps),
    );
    if (taskId) await completeAdaptIfReady(deps, taskId);
    else await openApprovalOnceReCut(deps, variant.post.id);
    return;
  }
  const what = `the ${PLATFORM_LABEL[variant.platform]} video of ${variant.post.ref}`;
  const handOff: HandOff = {
    reason: "VIDEO_ASSEMBLY_FAILED",
    issues: [{ path: `variants.${variant.platform}.video`, message: outcome.reason }],
    message: `couldn't assemble ${what} (${outcome.reason})`,
  };
  await handOffOrAlert(deps, taskId, handOff, {
    kind: "failed",
    entityType: "PostVariant",
    entityId: variant.id,
    message: asSentence(`The Adapter couldn't assemble ${what}: ${outcome.reason}`),
    clientId: variant.post.clientId,
    campaignId: variant.post.campaignId,
  });
}

/**
 * A post re-cut outside any plan waits on approval without a round until its variants can all
 * publish: the frame or video that completes them opens it (checked again under the locks).
 */
async function openApprovalOnceReCut(deps: Deps, postId: string): Promise<void> {
  if (!(await variantsReady(deps.prisma, postId))) return;
  const events = new EventBatch();
  await deps.prisma.$transaction((tx) => openReCutApproval(tx, deps, postId, events));
  await events.publish(deps);
}

/* ─── frames that won't render ───────────────────────────────────────────────────────────────── */

type FrameForHandOff = Pick<
  Asset,
  "id" | "variantId" | "position" | "version" | "params" | "clientId" | "campaignId" | "postId"
>;

async function frameHandOff(db: Db, frame: FrameForHandOff, reason: string): Promise<HandOff> {
  const variant = frame.variantId
    ? await db.postVariant.findUnique({
        where: { id: frame.variantId },
        select: { platform: true, format: true, post: { select: { ref: true } } },
      })
    : null;
  const place = variant
    ? `the ${PLATFORM_LABEL[variant.platform]} ${VARIANT_FORMAT_ASPECT_RATIO[variant.format]} frame ${(frame.position ?? 0) + 1} of ${variant.post.ref}`
    : "a platform frame";
  return {
    reason: "FRAME_RENDER_FAILED",
    issues: [
      {
        path: `variants.${variant?.platform ?? "?"}.frames[${frame.position ?? 0}]`,
        message: reason,
      },
    ],
    message: `couldn't render ${place} (${reason})`,
  };
}

function frameAlert(frame: FrameForHandOff, handOff: HandOff): AlertPayload {
  return {
    kind: "failed",
    entityType: "Asset",
    entityId: frame.id,
    message: asSentence(`The Adapter ${handOff.message}`),
    clientId: frame.clientId,
    campaignId: frame.campaignId,
  };
}

/**
 * A frame that won't render (its master is gone or unreadable, or its job ran out of retries):
 * FAILED, and the adapt task waiting on it escalated in the same transaction, so every job that
 * could run again finds the frame out of the loop. Outside any plan, an alert instead. Only a
 * current frame still to render moves.
 */
export async function failFrame(deps: Deps, frameId: string, reason: string): Promise<void> {
  const events = new EventBatch();
  const task = await deps.prisma.$transaction(async (tx) => {
    const [failed] = await tx.asset.updateManyAndReturn({
      where: { id: frameId, isCurrent: true, status: { in: ["QUEUED", "RENDERING"] } },
      data: { status: "FAILED" },
    });
    if (!failed) return undefined;
    assetUpdated(events, failed);
    const handOff = await frameHandOff(tx, failed, reason);
    return handOffFrameTask(tx, deps, failed, handOff, events);
  });
  if (task === undefined) return;
  await announce(deps, events, task);
}

/** The sweeper's (and onFrameRendered's) backstop for a FAILED frame whose hand-off was lost. */
export async function handOffFailedFrame(deps: Deps, frame: FrameForHandOff): Promise<boolean> {
  if (!frameTaskId(frame)) return false;
  const events = new EventBatch();
  const task = await deps.prisma.$transaction(async (tx) =>
    handOffFrameTask(
      tx,
      deps,
      frame,
      await frameHandOff(tx, frame, "found failed by the sweeper after its hand-off was lost"),
      events,
    ),
  );
  await announce(deps, events, task);
  return task !== null;
}

/** Escalates the WAITING task of the frame; with no task, the alert goes out on the frame. */
async function handOffFrameTask(
  tx: DbTransaction,
  deps: Pick<Deps, "clock">,
  frame: FrameForHandOff,
  handOff: HandOff,
  events: EventBatch,
): Promise<TaskWithContext | null> {
  const taskId = frameTaskId(frame);
  if (!taskId) {
    events.alert(frameAlert(frame, handOff));
    return null;
  }
  return handOffTaskIn(
    tx,
    deps,
    { taskId, status: "ESCALATED", handOff, alert: "escalated", from: ["WAITING"] },
    events,
  );
}

async function handOffOrAlert(
  deps: Deps,
  taskId: string | null,
  handOff: HandOff,
  alert: AlertPayload,
): Promise<void> {
  const events = new EventBatch();
  const task = taskId
    ? await deps.prisma.$transaction((tx) =>
        handOffTaskIn(
          tx,
          deps,
          { taskId, status: "ESCALATED", handOff, alert: "escalated", from: ["WAITING"] },
          events,
        ),
      )
    : null;
  if (!taskId) events.alert(alert);
  await announce(deps, events, task);
}

async function announce(
  deps: Deps,
  events: EventBatch,
  task: TaskWithContext | null,
): Promise<void> {
  await afterCommit(deps, "announcing a variant that didn't render", () => events.publish(deps));
  if (task) await afterCommit(deps, "reporting a hand-off", () => reportHandOff(deps, task));
}
