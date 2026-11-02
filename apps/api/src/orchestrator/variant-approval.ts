import type { DbTransaction } from "@enmo/db";
import type { PostStatus } from "@enmo/shared";
import type { Deps } from "../deps";
import {
  approvalCreated,
  approvalResolved,
  cancelOpenRounds,
  currentContentHash,
  lockReopenableRounds,
  openApprovalRound,
} from "./approval-round";
import type { EventBatch } from "./events";
import { lockPost, shareLockCampaign } from "./locks";
import { postUpdated, requireTransition, transitionPost } from "./post-status";
import { cancelScheduledForPost, type PublishCancelReason } from "./publishing";
import { UNFINISHED_STATUSES } from "./tasks";
import { variantsInStep, variantsReady } from "./variant-plan";

/*
 * The approval of a post outside any plan whose variants are cut again (variants.ts
 * reAdaptForPost): a round only ever covers frames that were planned from what the post shows and
 * are all rendered, their videos assembled, so nobody approves (and nothing publishes) frames of
 * a take the post no longer shows, words it no longer has, or a frame that hasn't rendered.
 *
 *   - The change that makes the frames stale (a Vault take promoted, a copy edit of the frames'
 *     words) holds the approval in its own transaction (holdApprovalForReCut): its open or
 *     approved rounds are cancelled with any scheduled publishing, and no new round opens. A post
 *     outside any plan that waits on approval without an open round is owed its re-cut, which is
 *     what lets the sweeper finish one whose job was lost (variant-sweep.ts driveStaleReCuts).
 *   - Once the re-cut's variants are in step with the post and can all publish, its round opens
 *     (openReCutApproval): at once when the Adapter kept every frame, else when the last frame
 *     renders or the last video is assembled (variant-completion.ts).
 */

/** Statuses of a post outside any plan that waits on, or is past, its approval. */
export const REVIEWABLE_STATUSES: ReadonlySet<PostStatus> = new Set([
  "PENDING_APPROVAL",
  "APPROVED",
  "SCHEDULED",
]);

/**
 * The frames of a post outside any plan are about to be cut again: its open or approved rounds are
 * cancelled with any scheduled publishing, and the post waits on approval without a round until
 * the re-cut opens one. The caller holds the campaign, round and post locks (locks.ts order).
 */
export async function holdApprovalForReCut(
  tx: DbTransaction,
  deps: Pick<Deps, "clock">,
  postId: string,
  reason: PublishCancelReason,
  events: EventBatch,
): Promise<void> {
  const cancelled = await cancelOpenRounds(tx, postId, deps.clock.now());
  // Whatever its rounds: a post going back to approval has nothing on the calendar (one brought in
  // by the client import may have been scheduled with no round under an earlier version).
  await cancelScheduledForPost(tx, events, postId, reason);
  // Moved even from PENDING_APPROVAL, so its updatedAt says since when it waits on the re-cut.
  const post = await transitionPost(tx, postId, "PENDING_APPROVAL", { approvedAt: null });
  if (!post) return;
  const context = { campaignId: post.campaignId, clientId: post.clientId };
  for (const round of cancelled) approvalResolved(events, round, context);
  postUpdated(events, post);
}

export interface OpenReCutOptions {
  /**
   * Open the round over what the post shows even though its variants aren't in step with it: the
   * Adapter can't plan them again (it escalated, or has nothing to cut from), so the post keeps
   * the frames it has, and people were told why.
   */
  keepFrames?: boolean;
}

/**
 * Opens the approval of a re-cut post once its variants are in step with it and can all publish
 * (or `keepFrames`): rounds that no longer cover what it shows are cancelled with any scheduled
 * publishing, and round N+1 opens on it. Only while no agent is still owed work on the post (a
 * task in flight would store its own frames over the round): a post outside any plan, or one
 * whose plan finished with it and that the Studio's editor cut again. Takes the campaign, round
 * and post locks itself, in that order. Returns whether a round opened.
 */
export async function openReCutApproval(
  tx: DbTransaction,
  deps: Pick<Deps, "clock">,
  postId: string,
  events: EventBatch,
  options: OpenReCutOptions = {},
): Promise<boolean> {
  const post = await tx.post.findUnique({ where: { id: postId }, select: { campaignId: true } });
  if (!post) return false;
  // Campaign, rounds, then the post: the order every other writer takes them in (locks.ts).
  await shareLockCampaign(tx, post.campaignId);
  await lockReopenableRounds(tx, postId);
  await lockPost(tx, postId);
  const current = await tx.post.findUniqueOrThrow({
    where: { id: postId },
    include: { campaign: { select: { status: true } } },
  });
  if (current.campaign.status === "ARCHIVED" || !REVIEWABLE_STATUSES.has(current.status))
    return false;
  const owed = await tx.agentTask.count({
    where: { postId, status: { in: [...UNFINISHED_STATUSES] } },
  });
  if (owed > 0) return false;
  if (!(await variantsReady(tx, postId))) return false;
  if (!options.keepFrames && !(await variantsInStep(tx, current))) return false;

  const open = await tx.approvalRequest.findMany({
    where: { postId, status: { in: ["PENDING", "APPROVED"] } },
    select: { contentHash: true },
  });
  const hash = await currentContentHash(tx, postId);
  if (open.length > 0 && open.every((round) => round.contentHash === hash)) return false;
  const cancelled = await cancelOpenRounds(tx, postId, deps.clock.now());
  if (cancelled.length > 0) await cancelScheduledForPost(tx, events, postId, "variantsRecut");
  const updated = await requireTransition(tx, postId, "PENDING_APPROVAL", { approvedAt: null });
  const request = await openApprovalRound(tx, updated);
  const context = { campaignId: updated.campaignId, clientId: updated.clientId };
  for (const round of cancelled) approvalResolved(events, round, context);
  approvalCreated(events, request, context);
  postUpdated(events, updated);
  return true;
}
