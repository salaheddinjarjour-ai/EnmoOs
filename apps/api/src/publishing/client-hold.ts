import type { DbTransaction } from "@enmo/db";
import {
  approvalCreated,
  approvalResolved,
  cancelOpenRounds,
  openApprovalRound,
} from "../orchestrator/approval-round";
import type { EventBatch } from "../orchestrator/events";
import { postUpdated, requireTransition } from "../orchestrator/post-status";
import { cancelScheduledForPost, syncPostPublishStatus } from "../orchestrator/publishing";
import { clientGateOf, type ClientGate } from "../services/client-gate";
import { heldAlert, publisherNote } from "./context";

/*
 * Taking a post off the schedule because its client's answer doesn't (or no longer does) approve
 * it. Four things trigger it, all under the post's locks (rounds first, then the post):
 *   answer  the client asked for changes to a post the team approved, scheduled or not (services/client-reviews);
 *   claim   a job's slot came and the publish guard found the client's approval missing;
 *   switch  the client now requires its approval and a scheduled post doesn't have it (services/clients);
 *   sendOn  a teammate sends a client's change request on for a post that stands approved with
 *           no round open (a client without the approval switch): the round is opened again
 *           whatever the gate says, so the words have somewhere to go (services/client-reviews).
 * The post's waiting jobs are cancelled with the reason the client's approval schedules them again
 * from. When the newest answer is a request for changes nobody dealt with (or the team is sending
 * one on), the post's approval is opened again, so the team's "send on" has a round to send the
 * client's words to; otherwise the post simply waits, approved, for the client
 * (PostDto.clientReview.waiting). Either way the team gets a "held" alert and a Publisher note that
 * name the client's answer as the reason; for a send-on, those say the note was sent on, so the
 * caller writes them once the decision that sends it has gone through (announceSentOnIn), and the
 * post's own note meanwhile says the words are still to be sent on.
 */

export type HoldTrigger = "answer" | "claim" | "switch" | "sendOn";

export interface ClientHold {
  /** Jobs cancelled here (the claimed job of a "claim" is cancelled by its caller). */
  cancelled: number;
  /** The post's approval was opened again for the client's change request. */
  reopened: boolean;
  /** A send-on's alert and note, for announceSentOnIn once the words have gone on. */
  sentOn?: SentOnNote;
}

export interface SentOnNote {
  postId: string;
  clientId: string;
  campaignId: string;
  threadId: string | null;
  message: string;
}

function holdMessage(
  ref: string,
  gate: ClientGate,
  trigger: HoldTrigger,
  cancelled: number,
): string {
  if (trigger === "sendOn") {
    // True until the words have gone on (and if sending them fails): the round is open for them.
    return cancelled > 0
      ? `${ref} was taken off the schedule: the client asked for changes. Their words are under the post; send them on or set them aside.`
      : `${ref}'s approval is open again: the client asked for changes. Their words are under the post; send them on or set them aside.`;
  }
  if (gate.changesRequested) {
    return `${ref} was taken off the schedule: the client asked for changes. Their words are under the post; send them on or set them aside.`;
  }
  const why =
    trigger === "switch"
      ? "the client now requires its approval and hasn't approved this version"
      : "the client hasn't approved this version";
  return `${ref} was taken off the schedule: ${why}.`;
}

export async function holdForClientIn(
  tx: DbTransaction,
  events: EventBatch,
  postId: string,
  now: Date,
  trigger: HoldTrigger,
): Promise<ClientHold> {
  const post = await tx.post.findUniqueOrThrow({
    where: { id: postId },
    select: {
      ref: true,
      status: true,
      clientId: true,
      campaignId: true,
      campaign: { select: { thread: { select: { id: true } } } },
    },
  });
  const cancelled = await cancelScheduledForPost(tx, events, postId, "clientApproval");
  const gate = await clientGateOf(tx, postId);
  const message = holdMessage(post.ref, gate, trigger, cancelled);
  const waiting = post.status === "APPROVED" || post.status === "SCHEDULED";

  let reopened = false;
  if (waiting && (gate.changesOpen || trigger === "sendOn")) {
    const context = { campaignId: post.campaignId, clientId: post.clientId };
    const rounds = await cancelOpenRounds(tx, postId, now);
    const updated = await requireTransition(tx, postId, "PENDING_APPROVAL", {
      approvedAt: null,
      needsAttention: true,
      attentionReason: message,
    });
    const request = await openApprovalRound(tx, updated);
    for (const round of rounds) approvalResolved(events, round, context);
    approvalCreated(events, request, context);
    postUpdated(events, updated);
    reopened = true;
  } else {
    await syncPostPublishStatus(tx, events, postId);
    if (!waiting) {
      // Part of the post is out already (or it failed): nothing here can pull that back.
      postUpdated(
        events,
        await tx.post.update({
          where: { id: postId },
          data: { needsAttention: true, attentionReason: message },
        }),
      );
    }
  }

  if (trigger === "sendOn") {
    const sentOn: SentOnNote = {
      postId,
      clientId: post.clientId,
      campaignId: post.campaignId,
      threadId: post.campaign.thread?.id ?? null,
      message:
        cancelled > 0
          ? `${post.ref} was taken off the schedule: the client asked for changes, and the team sent their note on to the agents.`
          : `${post.ref} went back to the agents: the client asked for changes, and the team sent their note on.`,
    };
    return { cancelled, reopened, sentOn };
  }
  heldAlert(events, { postId, clientId: post.clientId, campaignId: post.campaignId }, message);
  await publisherNote(tx, events, post.campaign.thread?.id, message);
  return { cancelled, reopened };
}

/** A send-on's alert and Publisher note, once the decision that sent the words on committed. */
export async function announceSentOnIn(
  tx: DbTransaction,
  events: EventBatch,
  note: SentOnNote,
): Promise<void> {
  heldAlert(events, note, note.message);
  await publisherNote(tx, events, note.threadId, note.message);
}
