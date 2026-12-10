import type { Prisma } from "@enmo/db";
import {
  ApprovalChain,
  AUDIT_ACTIONS,
  canDecideStep,
  CLIP_POST_CHANGES_NOTE,
  type ClientReviewDto,
  type ClientReviewListQuery,
  type HandleClientReviewRequest,
  type PublicReviewPost,
  type PublicReviewResponse,
  type SubmitClientReviewRequest,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { enqueuePublisherSchedule } from "../jobs/queues";
import { conflict, forbidden, notFound } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { afterCommit } from "../orchestrator/after-commit";
import { isoDate } from "../orchestrator/context";
import { lockReopenableRounds } from "../orchestrator/approval-round";
import { EventBatch } from "../orchestrator/events";
import { plannedGraphOf } from "../orchestrator/feedback";
import { lockPost } from "../orchestrator/locks";
import { refNumber } from "../orchestrator/progress";
import { announceSentOnIn, holdForClientIn, type SentOnNote } from "../publishing/client-hold";
import { entityUpdated } from "../realtime/entity";
import type { ServiceUser } from "./actor";
import { decide } from "./approvals";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { clientGateOf, clientReleaseToken } from "./client-gate";
import {
  REVIEWABLE_STATUSES,
  reviewPlatforms,
  reviewStage,
  reviewVersion,
} from "./client-review-model";
import { POST_INCLUDE, postViewOf, type PostRow } from "./posts";
import { invalidShareLink, resolveShareLink, type ResolvedShareLink } from "./share-links";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * Approval by link (Phase 2, unit A; docs/PHASE_2_PLAN.md). A client opens /review/<token> with no
 * account, sees the posts of one campaign that are ready for them and answers each: approved, or
 * changes wanted in their own words. The team sees the answer where it already works (the post's
 * tile, the bell) and deals with a change request: sends it on as a normal "Request changes", or
 * sets it aside. The newest answer about a post wins, whichever link it came through, and it
 * belongs to the version of the post the client saw (client-review-model.ts), so a later edit
 * shows it as out of date.
 *
 * When a client has `requireClientApproval`, publisher.schedule holds an approved post until the
 * client approved the same version (awaitingClientApproval); the client's later approval starts
 * the scheduling (submitPublicReview). The rule is "a post goes out only if the client's newest
 * answer about its current version is APPROVED", and it is checked again where it could be
 * overtaken: when scheduling commits (publishing/schedule.ts), when a job is claimed for publishing
 * (publishing/guards.ts), when the client asks for changes to an approved post, and when the
 * switch is turned on over posts that are already scheduled (publishing/client-hold.ts).
 */

/* ─── the public side ────────────────────────────────────────────────────────────────────────── */

/**
 * The campaign behind an approval link. A campaign that is gone or archived is no longer reviewed:
 * the client gets the same "no longer valid" answer as for a revoked link.
 */
async function campaignOf(
  deps: Pick<Deps, "prisma">,
  link: ResolvedShareLink,
): Promise<{ id: string; name: string }> {
  if (!link.campaignId) throw invalidShareLink();
  const campaign = await deps.prisma.campaign.findUnique({
    where: { id: link.campaignId },
    select: { id: true, name: true, status: true, clientId: true },
  });
  if (!campaign || campaign.status === "ARCHIVED" || campaign.clientId !== link.clientId) {
    throw invalidShareLink();
  }
  return { id: campaign.id, name: campaign.name };
}

/** One post as its client sees it: its words and pictures per platform, and their own answer. */
function toPublicPost(row: PostRow): PublicReviewPost {
  const view = postViewOf(row);
  const version = reviewVersion(view);
  const answer = row.clientReviews[0];
  return {
    id: row.id,
    ref: row.ref,
    type: row.type,
    stage: reviewStage(row.status) ?? "REVIEW",
    targetDate: row.targetDate ? isoDate(row.targetDate) : null,
    platforms: reviewPlatforms(view),
    version,
    answer: answer
      ? {
          decision: answer.decision,
          comment: answer.comment,
          reviewerName: answer.reviewerName,
          answeredAt: answer.createdAt.toISOString(),
          outOfDate: answer.contentHash !== version,
        }
      : null,
  };
}

/** GET /public/review/:token. The first thing a page does, so it also counts the link as opened. */
export async function getPublicReview(
  deps: Pick<Deps, "prisma" | "clock">,
  token: string,
): Promise<PublicReviewResponse> {
  const link = await resolveShareLink(deps, token, "APPROVAL", { countOpen: true });
  const campaign = await campaignOf(deps, link);
  const rows = await deps.prisma.post.findMany({
    where: {
      campaignId: campaign.id,
      clientId: link.clientId,
      status: { in: [...REVIEWABLE_STATUSES] },
    },
    include: POST_INCLUDE,
  });
  rows.sort((a, b) => refNumber(a.ref) - refNumber(b.ref));
  return { header: link.header, campaignName: campaign.name, posts: rows.map(toPublicPost) };
}

/** What a stale page gets when the post changed under it. */
const POST_CHANGED = "This post changed while you were looking at it. Reload the page to see it.";

/**
 * POST /public/review/:token/posts/:postId. Stores the answer about the version of the post the
 * page showed (refused with a 409 when the post has changed since), and audits it with the client's
 * address. The same answer as the newest one on file for the post and version is not stored again:
 * it comes back as it is, with no audit row and no event. A post that isn't in this link's campaign, or isn't ready for the client, is 404 like
 * any other id that isn't theirs. An approval that completes what a client requires starts the
 * scheduling the team's own approval was waiting to do.
 */
export async function submitPublicReview(
  deps: Deps,
  token: string,
  postId: string,
  body: SubmitClientReviewRequest,
  ip: string | null,
): Promise<PublicReviewPost> {
  const link = await resolveShareLink(deps, token, "APPROVAL");
  const campaign = await campaignOf(deps, link);
  const events = new EventBatch();

  const { row, review, repeated } = await deps.prisma.$transaction(async (tx) => {
    const ours = {
      id: postId,
      campaignId: campaign.id,
      clientId: link.clientId,
      status: { in: [...REVIEWABLE_STATUSES] },
    };
    if (!(await tx.post.findFirst({ where: ours, select: { id: true } }))) throw notFound("Post");
    // The post's locks, rounds first (locks.ts): a scheduling that commits or a publish that is
    // claimed either runs wholly before this answer or sees it.
    await lockReopenableRounds(tx, postId);
    await lockPost(tx, postId);
    // The time of the answer is taken here, once this transaction holds the locks: "the newest
    // answer wins" must mean the one that committed last, and a time taken before a wait for the
    // lock could put a later answer behind an earlier one.
    const now = deps.clock.now();
    const found = await tx.post.findFirst({ where: ours, include: POST_INCLUDE });
    if (!found) throw notFound("Post");
    const version = reviewVersion(postViewOf(found));
    if (body.version !== version) throw conflict(POST_CHANGED);

    // The same answer again (a double click, a retry, a loop): it is already on file.
    const newest = found.clientReviews[0];
    if (
      newest &&
      newest.contentHash === version &&
      newest.decision === body.decision &&
      newest.comment === (body.comment ?? null) &&
      newest.reviewerName === body.reviewerName
    ) {
      return { row: found, review: newest, repeated: true };
    }

    const created = await tx.clientReview.create({
      data: {
        linkId: link.id,
        postId,
        decision: body.decision,
        comment: body.comment ?? null,
        reviewerName: body.reviewerName,
        contentHash: version,
        createdAt: now,
      },
      select: POST_INCLUDE.clientReviews.select,
    });
    await recordAudit(tx, {
      actorId: null,
      action: AUDIT_ACTIONS.clientReview,
      entityType: AUDIT_ENTITY.clientReview,
      entityId: created.id,
      data: {
        decision: body.decision,
        postId,
        ref: found.ref,
        linkId: link.id,
        clientId: link.clientId,
        reviewerName: body.reviewerName,
      },
      ip,
    });
    // A client that requires its approval asked for changes to a post the team approved, whether
    // it is scheduled or not (held for the client, or not scheduled yet): it comes off the
    // schedule and its approval opens again, and the team hears why (publishing/client-hold.ts).
    if (
      body.decision === "CHANGES_REQUESTED" &&
      (found.status === "SCHEDULED" || found.status === "APPROVED") &&
      found.client.requireClientApproval
    ) {
      await holdForClientIn(tx, events, postId, now, "answer");
      const held = await tx.post.findUniqueOrThrow({
        where: { id: postId },
        include: POST_INCLUDE,
      });
      return { row: held, review: created, repeated: false };
    }
    return { row: found, review: created, repeated: false };
  });

  if (repeated) return toPublicPost({ ...row, clientReviews: [review] });
  await events.publish(deps);
  await entityUpdated(deps, "clientReview", {
    id: review.id,
    clientId: link.clientId,
    campaignId: campaign.id,
  });
  if (body.decision === "APPROVED") {
    await releaseOrRaise(deps, postId, clientReleaseToken(review.id));
  }
  return toPublicPost({ ...row, clientReviews: [review] });
}

/* ─── scheduling (the client-approval gate) ─────────────────────────────────────────────────── */

/**
 * publisher.schedule's gate: the team approved the post, its client requires its own approval, and
 * that approval of this version isn't there (no answer, a request for changes, or an answer about
 * an older version). False for every other post, so a client without the switch is untouched.
 */
export async function awaitingClientApproval(
  deps: Pick<Deps, "prisma">,
  postId: string,
): Promise<boolean> {
  const row = await deps.prisma.post.findUnique({
    where: { id: postId },
    select: { status: true },
  });
  if (row?.status !== "APPROVED") return false;
  return (await clientGateOf(deps.prisma, postId)).owed;
}

/**
 * Queues publisher.schedule again for a post the gate was holding, once nothing holds it: the
 * client approved it, or the client no longer requires approval. `token` makes it a new job (the
 * held one has finished). Does nothing for a post that isn't approved and waiting.
 */
async function releaseHeldPost(deps: Deps, postId: string, token: string): Promise<boolean> {
  const post = await deps.prisma.post.findUnique({
    where: { id: postId },
    select: {
      status: true,
      client: { select: { archivedAt: true } },
      campaign: { select: { status: true } },
      approvalRequests: {
        orderBy: { round: "desc" },
        take: 1,
        select: { round: true, status: true },
      },
    },
  });
  const round = post?.approvalRequests[0];
  if (
    post?.status !== "APPROVED" ||
    round?.status !== "APPROVED" ||
    post.client.archivedAt !== null ||
    post.campaign.status === "ARCHIVED"
  ) {
    return false;
  }
  if (await awaitingClientApproval(deps, postId)) return false;
  await enqueuePublisherSchedule(deps.queues, { postId, round: round.round }, { requeue: token });
  return true;
}

/**
 * releaseHeldPost after the change that cleared the post has committed. The change stands whether
 * or not the queue takes the job, so a failure is raised as an alert for the team (the same kind
 * as a Publisher that couldn't schedule); tick.publish finds the post unscheduled and tries again
 * (publishing/publish-service.ts redriveLostSchedules).
 */
async function releaseOrRaise(deps: Deps, postId: string, token: string): Promise<boolean> {
  try {
    return await releaseHeldPost(deps, postId, token);
  } catch (error) {
    deps.logger.warn(
      { err: error, postId },
      "scheduling a post the client released failed after its change committed",
    );
    try {
      const post = await deps.prisma.post.findUnique({
        where: { id: postId },
        select: { ref: true, clientId: true, campaignId: true },
      });
      if (post) {
        await new EventBatch()
          .alert({
            kind: "failed",
            entityType: "Post",
            entityId: postId,
            message: `${post.ref} is cleared to be scheduled, but the Publisher couldn't be queued for it. It will be tried again within a few minutes; if it stays unscheduled, pick its days on the calendar.`,
            clientId: post.clientId,
            campaignId: post.campaignId,
          })
          .publish(deps);
      }
    } catch (alertError) {
      deps.logger.warn(
        { err: alertError, postId },
        "could not raise the alert for a failed release",
      );
    }
    return false;
  }
}

/**
 * For a client that stopped requiring approval: starts the scheduling of every post that was held
 * for it. Returns how many were queued; one that can't be queued is raised and left to tick.publish.
 */
export async function releaseHeldPosts(deps: Deps, clientId: string): Promise<number> {
  const posts = await deps.prisma.post.findMany({
    where: { clientId, status: "APPROVED", needsAttention: false },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  const token = `release-${deps.clock.now().getTime()}`;
  let queued = 0;
  for (const { id } of posts) {
    if (await releaseOrRaise(deps, id, token)) queued += 1;
  }
  return queued;
}

/* ─── the team's side ────────────────────────────────────────────────────────────────────────── */

const REVIEW_SELECT = {
  id: true,
  postId: true,
  decision: true,
  comment: true,
  reviewerName: true,
  contentHash: true,
  handledAt: true,
  createdAt: true,
  handledBy: { select: { id: true, name: true } },
  link: { select: { label: true } },
  post: {
    select: {
      id: true,
      ref: true,
      campaign: { select: { id: true, name: true } },
      client: { select: { id: true, name: true } },
    },
  },
} as const satisfies Prisma.ClientReviewSelect;

/** Rows to DTOs: whether each is the newest answer about its post, and about the post as it is now. */
async function toDtos(
  deps: Pick<Deps, "prisma">,
  rows: readonly Prisma.ClientReviewGetPayload<{ select: typeof REVIEW_SELECT }>[],
): Promise<ClientReviewDto[]> {
  const postIds = [...new Set(rows.map((row) => row.postId))];
  if (postIds.length === 0) return [];
  const posts = await deps.prisma.post.findMany({
    where: { id: { in: postIds } },
    include: POST_INCLUDE,
  });
  const versions = new Map(posts.map((post) => [post.id, reviewVersion(postViewOf(post))]));
  const newest = await deps.prisma.clientReview.findMany({
    where: { postId: { in: postIds } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    distinct: ["postId"],
    select: { id: true },
  });
  const newestIds = new Set(newest.map((review) => review.id));
  return rows.map((row) => ({
    id: row.id,
    client: row.post.client,
    campaign: row.post.campaign,
    post: { id: row.post.id, ref: row.post.ref },
    decision: row.decision,
    comment: row.comment,
    reviewerName: row.reviewerName,
    linkLabel: row.link.label,
    outOfDate: row.contentHash !== versions.get(row.postId),
    latest: newestIds.has(row.id),
    handledAt: row.handledAt?.toISOString() ?? null,
    handledBy: row.handledBy,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** GET /client-reviews: newest first, narrowed by any of the filters. */
export async function listClientReviews(
  deps: Pick<Deps, "prisma">,
  query: ClientReviewListQuery,
  viewer: Viewer = ANYONE,
): Promise<ClientReviewDto[]> {
  const rows = await deps.prisma.clientReview.findMany({
    where: {
      postId: query.postId,
      post: withinScope(viewer, { clientId: query.clientId, campaignId: query.campaignId }),
      ...(query.unhandled ? { decision: "CHANGES_REQUESTED", handledAt: null } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
    select: REVIEW_SELECT,
  });
  const dtos = await toDtos(deps, rows);
  return query.unhandled ? dtos.filter((dto) => dto.latest) : dtos;
}

async function getClientReview(deps: Pick<Deps, "prisma">, id: string): Promise<ClientReviewDto> {
  const row = await deps.prisma.clientReview.findUnique({ where: { id }, select: REVIEW_SELECT });
  if (!row) throw notFound("Client answer");
  const [dto] = await toDtos(deps, [row]);
  return dto!;
}

const NO_ROUND_TO_SEND_TO =
  "This post has no approval round open to send the changes to. Edit it yourself, or set the request aside.";

/** Post statuses in which a client's change request can still pull the post back. */
const HOLDABLE_STATUSES: ReadonlySet<string> = new Set(["APPROVED", "SCHEDULED"]);

/**
 * The round to send a client's words to, for a post that stands approved (scheduled or not) with
 * no round open: the case of a client without the approval switch, whose request held nothing
 * when it came in. The post is held now, as holdForClientIn holds one for a client with the
 * switch: its waiting jobs come off the schedule, its approval opens again and the team hears
 * why in the thread and the bell. Checked first, so the hold never lands without the words
 * following it: the sender must be an approver of the chain's first step (else `decide` would
 * refuse them), and the post must have agents to send the words to. Null when the post isn't in
 * a state a hold can pull back.
 */
async function reopenForSendOn(
  deps: Deps,
  user: ServiceUser,
  postId: string,
): Promise<{ id: string; sentOn: SentOnNote | null } | null> {
  const post = await deps.prisma.post.findUnique({
    where: { id: postId },
    select: { status: true, clientId: true, client: { select: { approvalChain: true } } },
  });
  if (!post || !HOLDABLE_STATUSES.has(post.status)) return null;
  const chain = parseStored(
    ApprovalChain,
    post.client.approvalChain,
    `Client ${post.clientId}.approvalChain`,
  );
  if (!canDecideStep(user, chain, 0)) {
    throw forbidden(
      "You're not an approver for the first step of this client's chain, so you can't send the client's words on; set the request aside, or ask an approver to send it",
    );
  }
  if ((await plannedGraphOf(deps.prisma, postId)) === null) throw conflict(CLIP_POST_CHANGES_NOTE);

  const events = new EventBatch();
  const round = await deps.prisma.$transaction(async (tx) => {
    await lockReopenableRounds(tx, postId);
    await lockPost(tx, postId);
    const current = await tx.post.findUniqueOrThrow({
      where: { id: postId },
      select: { status: true },
    });
    if (!HOLDABLE_STATUSES.has(current.status)) return null;
    const held = await holdForClientIn(tx, events, postId, deps.clock.now(), "sendOn");
    if (!held.reopened) return null;
    const open = await tx.approvalRequest.findFirst({
      where: { postId, status: "PENDING" },
      orderBy: { round: "desc" },
      select: { id: true },
    });
    return open ? { id: open.id, sentOn: held.sentOn ?? null } : null;
  });
  await events.publish(deps);
  return round;
}

/** The team hears that the client's words went on: only once the decision that sent them has. */
async function announceSentOn(deps: Deps, note: SentOnNote): Promise<void> {
  const events = new EventBatch();
  await deps.prisma.$transaction((tx) => announceSentOnIn(tx, events, note));
  await events.publish(deps);
}

/**
 * POST /client-reviews/:id/handle. A change request is dealt with once: SET_ASIDE closes it,
 * REQUEST_CHANGES first sends the client's words, as the handling teammate's own decision, to the
 * post's open approval round (so the chain's rules apply to them: 403 when they aren't an
 * approver, 409 when no round is open), then closes it. A post that stands approved with no
 * round open is held first (reopenForSendOn), so a client's objection never dead-ends while the
 * post waits to go out. Anything else the client said needs no handling.
 */
export async function handleClientReview(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: HandleClientReviewRequest,
): Promise<ClientReviewDto> {
  const review = await deps.prisma.clientReview.findUnique({
    where: { id },
    select: {
      decision: true,
      comment: true,
      contentHash: true,
      handledAt: true,
      postId: true,
      link: { select: { clientId: true, campaignId: true } },
    },
  });
  if (!review) throw notFound("Client answer");
  if (review.decision !== "CHANGES_REQUESTED") {
    throw conflict("Only a request for changes needs handling");
  }
  if (review.handledAt) throw conflict("This request was already handled");

  if (body.action === "REQUEST_CHANGES") {
    // The comment is about the version the client saw. If the post has changed since, applying it
    // to the new version would be a wasted revision: say so, and let the team set it aside.
    const current = await deps.prisma.post.findUnique({
      where: { id: review.postId },
      include: POST_INCLUDE,
    });
    if (!current || review.contentHash !== reviewVersion(postViewOf(current))) {
      throw conflict(
        "The post has changed since the client wrote this, so their comment was about an earlier version and was not sent on. Set it aside, or ask the client again.",
      );
    }
    const round: { id: string; sentOn?: SentOnNote | null } | null =
      (await deps.prisma.approvalRequest.findFirst({
        where: { postId: review.postId, status: "PENDING" },
        orderBy: { round: "desc" },
        select: { id: true },
      })) ?? (await reopenForSendOn(deps, user, review.postId));
    if (!round) throw conflict(NO_ROUND_TO_SEND_TO);
    // The client's words, not the teammate's: the agents fence them and bound what they change.
    await decide(
      deps,
      user,
      round.id,
      { decision: "REQUEST_CHANGES", feedback: review.comment ?? "", target: body.target },
      "CLIENT",
    );
    // A hold made for this send-on says the words went on only now that they have.
    const { sentOn } = round;
    if (sentOn) {
      await afterCommit(deps, "telling the team the client's words went on", () =>
        announceSentOn(deps, sentOn),
      );
    }
  }

  const now = deps.clock.now();
  const claimed = await deps.prisma.$transaction(async (tx) => {
    const { count } = await tx.clientReview.updateMany({
      where: { id, handledAt: null },
      data: { handledAt: now, handledById: user.id },
    });
    if (count === 0) return false;
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.clientReviewHandle,
      entityType: AUDIT_ENTITY.clientReview,
      entityId: id,
      data: { action: body.action, postId: review.postId },
      ip: user.ip,
    });
    return true;
  });
  if (claimed) {
    await entityUpdated(deps, "clientReview", {
      id,
      clientId: review.link.clientId,
      campaignId: review.link.campaignId,
    });
  }
  return getClientReview(deps, id);
}
