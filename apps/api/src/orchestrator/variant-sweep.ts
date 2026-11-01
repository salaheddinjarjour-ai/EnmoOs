import { Prisma } from "@enmo/db";
import { PostVariantOverlay } from "@enmo/shared";
import type { Deps } from "../deps";
import {
  JOB,
  enqueueAdaptRender,
  enqueueVariantReAdapt,
  enqueueVideoAssemble,
  jobIds,
  type RequeueToken,
} from "../jobs/queues";
import { afterCommit } from "./after-commit";
import { EventBatch } from "./events";
import { FROZEN_POST_STATUSES } from "./post-status";
import { UNFINISHED_STATUSES } from "./tasks";
import { openReCutApproval } from "./variant-approval";
import { completeAdaptIfReady, frameTaskId, handOffFailedFrame } from "./variant-completion";
import { CURRENT_FRAME_WHERE, frameOrder, isVideoPostType } from "./variant-frames";
import { assembledFromFrames, variantsInStep, variantsReady } from "./variant-plan";

/*
 * tick.sweeper's part of the Adapter's loop (DESIGN §D "Sweeper"). A frame's render and a video
 * variant's assembly are queued after the commit that made them due, so Redis losing data or an
 * enqueue failing leaves them without a job; one that has had none for ADAPT_STALE_AFTER_MS gets it
 * again, unless its assembly already gave up on those frames for good (PostVariantOverlay
 * .videoFailure). A WAITING adapt task whose completion or hand-off was lost is moved on. So is a
 * re-cut outside any plan whose job or round opening was lost (driveStaleReCuts).
 */

/** A frame or video whose job hasn't shown up for this long may have lost it. */
export const ADAPT_STALE_AFTER_MS = 5 * 60_000;

const LIVE_JOB_STATES = [
  "active",
  "waiting",
  "delayed",
  "prioritized",
  "waiting-children",
] as const;

/** How many frames one sweep re-drives at most; the next sweep takes the rest. */
const REDRIVE_LIMIT = 500;

interface LiveJobs {
  frames: Set<string>;
  videos: Set<string>;
}

function videoFailureOf(variant: { overlay: Prisma.JsonValue | null }) {
  const parsed = PostVariantOverlay.safeParse(variant.overlay ?? {});
  return parsed.success ? parsed.data.videoFailure : null;
}

/** adapt.render and video.assemble jobs that will still run, by their job ids without requeue. */
async function liveMediaJobs(deps: Deps): Promise<LiveJobs> {
  const live: LiveJobs = { frames: new Set(), videos: new Set() };
  const jobs = await deps.queues.queue("media").getJobs([...LIVE_JOB_STATES]);
  for (const job of jobs) {
    const data = job?.data as Record<string, unknown> | undefined;
    if (!data) continue;
    const { variantId, position, version } = data;
    if (typeof variantId !== "string" || typeof version !== "number") continue;
    if (job.name === JOB.adaptRender && typeof position === "number") {
      live.frames.add(jobIds.adaptRender({ taskId: null, variantId, position, version }));
    } else if (job.name === JOB.videoAssemble) {
      live.videos.add(jobIds.videoAssemble({ variantId, version }));
    }
  }
  return live;
}

/**
 * Re-queues the lost jobs of frames and videos someone waits on (a WAITING adapt task's, or a
 * re-adapt's outside any plan), then moves on stale WAITING adapt tasks. Returns how many jobs it
 * queued and tasks it moved on.
 */
export async function driveStaleAdapts(deps: Deps): Promise<number> {
  const now = deps.clock.now();
  const cutoff = new Date(now.getTime() - ADAPT_STALE_AFTER_MS);
  const requeue: RequeueToken = `drive-${now.getTime().toString(36)}`;
  const waiting = await deps.prisma.agentTask.findMany({
    where: { status: "WAITING", agent: "ADAPTER", action: "adapt" },
    select: { id: true, postId: true, updatedAt: true },
  });
  const waitingPosts = waiting.flatMap((task) => (task.postId ? [task.postId] : []));
  const awaited: Prisma.AssetWhereInput = {
    OR: [
      { postId: { in: waitingPosts } },
      { params: { path: ["taskId"], equals: Prisma.AnyNull } },
    ],
  };
  let live: LiveJobs | null = null;
  let driven = 0;

  const frames = await deps.prisma.asset.findMany({
    where: {
      AND: [
        CURRENT_FRAME_WHERE,
        { status: { in: ["QUEUED", "RENDERING"] }, updatedAt: { lt: cutoff } },
        { NOT: { campaign: { status: "ARCHIVED" } } },
        awaited,
      ],
    },
    select: { id: true, variantId: true, position: true, version: true, params: true },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: REDRIVE_LIMIT,
  });
  for (const frame of frames) {
    if (frame.variantId === null || frame.position === null) continue;
    const data = {
      taskId: frameTaskId(frame),
      variantId: frame.variantId,
      position: frame.position,
      version: frame.version,
    };
    live ??= await liveMediaJobs(deps);
    if (live.frames.has(jobIds.adaptRender(data))) continue;
    try {
      await enqueueAdaptRender(deps.queues, data, { requeue });
      driven += 1;
    } catch (error) {
      deps.logger.warn({ err: error, assetId: frame.id }, "could not re-drive a frame render");
    }
  }

  // Video variants whose frames all rendered a while ago without their video being assembled.
  const variants = await deps.prisma.postVariant.findMany({
    where: {
      post: {
        type: { in: ["REEL", "TIKTOK"] },
        status: { notIn: [...FROZEN_POST_STATUSES] },
        campaign: { status: { not: "ARCHIVED" } },
      },
      frames: { some: { AND: [CURRENT_FRAME_WHERE, awaited] } },
    },
    select: {
      id: true,
      overlay: true,
      post: { select: { type: true } },
      frames: {
        where: CURRENT_FRAME_WHERE,
        orderBy: frameOrder(),
        select: { status: true, parentAssetId: true, version: true, updatedAt: true },
      },
    },
  });
  for (const variant of variants) {
    if (!isVideoPostType(variant.post.type)) continue;
    const { frames: current } = variant;
    if (current.length === 0 || current.some((frame) => frame.status !== "READY")) continue;
    if (current.some((frame) => frame.updatedAt >= cutoff)) continue;
    if (assembledFromFrames(variant, current)) continue;
    const data = { variantId: variant.id, version: current[0]!.version };
    // Its assembly gave up for good on these frames (and said so once): only a re-cut retries it.
    if (videoFailureOf(variant)?.version === data.version) continue;
    live ??= await liveMediaJobs(deps);
    if (live.videos.has(jobIds.videoAssemble(data))) continue;
    try {
      await enqueueVideoAssemble(deps.queues, data, { requeue });
      driven += 1;
    } catch (error) {
      deps.logger.warn({ err: error, variantId: variant.id }, "could not re-drive a video");
    }
  }

  for (const task of waiting.filter((candidate) => candidate.updatedAt < cutoff)) {
    if (await completeAdaptIfReady(deps, task.id)) {
      driven += 1;
      continue;
    }
    if (!task.postId) continue;
    const failed = await deps.prisma.asset.findFirst({
      where: {
        AND: [
          CURRENT_FRAME_WHERE,
          { postId: task.postId, status: "FAILED" },
          { params: { path: ["taskId"], equals: task.id } },
        ],
      },
    });
    if (failed && (await handOffFailedFrame(deps, failed))) driven += 1;
  }
  return driven;
}

/** Re-cut jobs that will still run, by the post they are for. */
async function liveReCuts(deps: Deps): Promise<Set<string>> {
  const live = new Set<string>();
  const jobs = await deps.queues.queue("agents").getJobs([...LIVE_JOB_STATES]);
  for (const job of jobs) {
    const data = job?.data as Record<string, unknown> | undefined;
    if (job?.name === JOB.variantReAdapt && typeof data?.postId === "string") {
      live.add(data.postId);
    }
  }
  return live;
}

/**
 * A post with no agent work owed that waits on approval without a round is owed a re-cut
 * (variant-approval.ts): the change that made its frames stale held its approval and queued the
 * re-cut after it committed, which a crash or a lost enqueue can drop, as it can the round the last
 * frame or video opens. Once such a post has been quiet for ADAPT_STALE_AFTER_MS, with no re-cut
 * job live and no frame still rendering (driveStaleAdapts' part): variants in step with the post
 * and ready get their round opened, and variants out of step get their re-cut queued again. A
 * re-cut that gave up (a frame that won't render, a video that won't assemble) is left to people,
 * who were alerted once. Returns how many posts it moved on.
 */
export async function driveStaleReCuts(deps: Deps): Promise<number> {
  const now = deps.clock.now();
  const cutoff = new Date(now.getTime() - ADAPT_STALE_AFTER_MS);
  const requeue: RequeueToken = `drive-${now.getTime().toString(36)}`;
  const posts = await deps.prisma.post.findMany({
    where: {
      status: "PENDING_APPROVAL",
      updatedAt: { lt: cutoff },
      campaign: { status: { not: "ARCHIVED" } },
      // No agent still owed work on it: outside any plan, or its plan done with it.
      tasks: { none: { status: { in: [...UNFINISHED_STATUSES] } } },
      assets: { some: CURRENT_FRAME_WHERE },
      approvalRequests: { none: { status: { in: ["PENDING", "APPROVED"] } } },
    },
    select: {
      id: true,
      copy: true,
      assets: { where: CURRENT_FRAME_WHERE, select: { status: true, updatedAt: true } },
    },
    orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    take: REDRIVE_LIMIT,
  });
  let live: Set<string> | null = null;
  let driven = 0;
  for (const post of posts) {
    const inFlight = post.assets.some(
      (frame) =>
        frame.updatedAt >= cutoff || frame.status === "QUEUED" || frame.status === "RENDERING",
    );
    if (inFlight) continue;
    live ??= await liveReCuts(deps);
    if (live.has(post.id)) continue;
    try {
      if (!(await variantsInStep(deps.prisma, post))) {
        await enqueueVariantReAdapt(
          deps.queues,
          { postId: post.id, reason: "outOfStep" },
          { token: requeue },
        );
        driven += 1;
        continue;
      }
      if (!(await variantsReady(deps.prisma, post.id))) continue;
      const events = new EventBatch();
      const opened = await deps.prisma.$transaction((tx) =>
        openReCutApproval(tx, deps, post.id, events),
      );
      await afterCommit(deps, "announcing a re-cut post's round", () => events.publish(deps));
      if (opened) driven += 1;
    } catch (error) {
      deps.logger.warn({ err: error, postId: post.id }, "could not move a stale re-cut on");
    }
  }
  return driven;
}
