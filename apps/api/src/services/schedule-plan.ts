import { TZDate } from "@date-fns/tz";
import type { DbClient, DbTransaction, Prisma } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  PLATFORM_LABEL,
  SLOT_RULES,
  SlotSource,
  type ApproveScheduleResponse,
  type ApproveScheduleResult,
  type ChangeScheduleBody,
  type Platform,
  type PostStatus,
  type PublishingAccountCheck,
  type PublishingReadiness,
  type ScheduleProposalDto,
  type SchedulePlanQuery,
  type SchedulePlanResponse,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { calendarDay } from "../lib/clock";
import { conflict, isAppError, notFound, unprocessable } from "../lib/errors";
import { parseStored } from "../lib/stored";
import { afterCommit } from "../orchestrator/after-commit";
import { lockReopenableRounds } from "../orchestrator/approval-round";
import { EventBatch } from "../orchestrator/events";
import { lockPost } from "../orchestrator/locks";
import { postUpdated } from "../orchestrator/post-status";
import { publishUpdated, syncPostPublishStatus } from "../orchestrator/publishing";
import { activeAccountOf, publisherNote } from "../publishing/context";
import { PUBLISHING_POST_STATUSES } from "../publishing/guards";
import { createProposal, proposalUpdated, setAsideProposals } from "../publishing/proposals";
import {
  isUnscheduledAttention,
  localTime,
  UNSCHEDULED_ATTENTION_PREFIXES,
} from "../publishing/schedule";
import { slotIsFree } from "../publishing/slot-optimizer";
import type { ServiceUser } from "./actor";
import { AUDIT_ENTITY, recordAudit } from "./audit";
import { thumbsOf } from "./calendar";
import { clientGateOf } from "./client-gate";
import { fullyScheduled, variantProblemNow } from "./publishing";
import { publishingAccountUnchosen } from "./social-accounts";

/*
 * The publishing plan (full experience plan, milestone 7; dto/schedule-plan.ts):
 *   GET  /schedule-proposals?clientId&campaignId   calendar.read       the times waiting for a
 *                                                                       person, the approved ones
 *                                                                       to come, and the checks
 *   POST /schedule-proposals/approve {ids}          publish.reschedule  each stands or falls alone
 *   POST /schedule-proposals/:id/change             publish.reschedule  another time: a new version
 * Approving a time makes the variant's PublishJob, as publisher.schedule makes one for a client
 * that doesn't ask (publishing/schedule.ts commitSchedule): under the post's locks, on the round
 * and content the time was suggested for, with the client's approval given, at a time still ahead
 * and free. The checks at publishing time (publishing/guards.ts) still decide at the slot.
 */

/** Approved times shown from this long ago on (those still to come, and the ones just out). */
const APPROVED_SHOWN_DAYS = 7;
const APPROVED_SHOWN_MAX = 50;

/** A time that couldn't be approved for a reason of ours, not the plan's: nothing of it stands. */
const APPROVE_FAILED =
  "Something went wrong on our side, so this time wasn't approved and nothing was scheduled for it. Try again.";

const IN_REVIEW: readonly PostStatus[] = [
  "IDEA",
  "DRAFTING",
  "VISUALIZING",
  "ADAPTING",
  "QA",
  "PENDING_APPROVAL",
  "CHANGES_REQUESTED",
];
const OUT: readonly PostStatus[] = ["PUBLISHING", "LIVE", "SCORED"];

const PROPOSAL_INCLUDE = {
  post: {
    select: {
      id: true,
      ref: true,
      hook: true,
      angle: true,
      type: true,
      campaign: { select: { id: true, name: true } },
    },
  },
  client: { select: { timezone: true } },
  createdBy: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
  publishJob: { select: { status: true, scheduledFor: true, dryRun: true } },
} as const satisfies Prisma.ScheduleProposalInclude;

type ProposalRow = Prisma.ScheduleProposalGetPayload<{ include: typeof PROPOSAL_INCLUDE }>;

/** "18:30" in the time zone. */
function clockTime(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);
}

function toProposalDto(row: ProposalRow, thumbUrl: string | null, now: Date): ScheduleProposalDto {
  // An approved time reads as what is scheduled now (a calendar move after approval moved it),
  // and says what it was approved for.
  const job = row.status === "APPROVED" ? row.publishJob : null;
  const at = job ? job.scheduledFor : row.slotStart;
  // Read in the client's zone as it is now; the zone it was suggested in stays on the row.
  const zone = row.client.timezone;
  return {
    id: row.id,
    postId: row.postId,
    variantId: row.variantId,
    clientId: row.clientId,
    campaign: row.post.campaign,
    ref: row.post.ref,
    title: row.post.hook?.trim() || row.post.angle?.trim() || row.post.ref,
    postType: row.post.type,
    thumbUrl,
    platform: row.platform,
    version: row.version,
    status: row.status,
    slotStart: at.toISOString(),
    timezone: zone,
    localDate: calendarDay(at, zone),
    localTime: clockTime(at, zone),
    source: parseStored(SlotSource, row.source, `ScheduleProposal ${row.id}.source`),
    reason: row.reason,
    confidence: row.confidence,
    confidenceNote: row.confidenceNote,
    round: row.round,
    createdBy: row.createdBy,
    decidedBy: row.decidedBy,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decidedBySetting: row.decidedBySetting,
    movedFrom:
      job && job.scheduledFor.getTime() !== row.slotStart.getTime()
        ? row.slotStart.toISOString()
        : null,
    tooSoon:
      row.status === "PROPOSED" &&
      row.slotStart.getTime() < now.getTime() + SLOT_RULES.minLeadMinutes * 60_000,
    publishJobId: row.publishJobId,
    publishStatus: job?.status ?? null,
    dryRun: job?.dryRun ?? null,
    supersededReason: row.supersededReason,
    createdAt: row.createdAt.toISOString(),
  };
}

async function proposalDtos(db: DbClient, rows: readonly ProposalRow[], now: Date) {
  const thumbs = await thumbsOf(
    db,
    rows.map((row) => row.postId),
  );
  return rows.map((row) => toProposalDto(row, thumbs.get(row.postId) ?? null, now));
}

async function loadProposalDto(
  db: DbClient,
  id: string,
  now: Date,
): Promise<ScheduleProposalDto | null> {
  const row = await db.scheduleProposal.findUnique({ where: { id }, include: PROPOSAL_INCLUDE });
  return row ? ((await proposalDtos(db, [row], now))[0] ?? null) : null;
}

/** Where one platform's publishing account stands, and whether this server publishes it live. */
async function accountCheck(
  deps: Pick<Deps, "prisma" | "publishers">,
  clientId: string,
  platform: Platform,
): Promise<PublishingAccountCheck> {
  const accounts = await deps.prisma.socialAccount.findMany({
    where: { clientId, platform },
    select: { status: true, isPrimary: true, handle: true, displayName: true },
  });
  const mode = deps.publishers[platform].mode === "live" ? "live" : "test";
  const primary = accounts.find((account) => account.isPrimary === true);
  const name = primary ? primary.displayName?.trim() || primary.handle : null;
  if (accounts.length === 0) return { platform, state: "none", account: null, mode };
  if (!primary) return { platform, state: "choose", account: null, mode };
  const state =
    primary.status === "ACTIVE" ? "ready" : primary.status === "ERROR" ? "error" : "expired";
  return { platform, state, account: name, mode };
}

/** What stands between the plan and real posts, for the client (or one campaign of it). */
async function readinessOf(
  deps: Pick<Deps, "prisma" | "publishers">,
  client: {
    id: string;
    name: string;
    timezone: string;
    scheduleApproval: boolean;
    requireClientApproval: boolean;
    enabledPlatforms: Platform[];
  },
  campaignId: string | null,
): Promise<PublishingReadiness> {
  const posts = await deps.prisma.post.findMany({
    where: {
      clientId: client.id,
      campaign: { status: { not: "ARCHIVED" } },
      ...(campaignId ? { campaignId } : {}),
    },
    select: { id: true, status: true },
  });
  const count = (statuses: readonly PostStatus[]) =>
    posts.filter((post) => statuses.includes(post.status)).length;
  let clientApprovalOwed = 0;
  if (client.requireClientApproval) {
    // The posts whose time waits here: those are the ones a person is about to approve.
    const waiting = await deps.prisma.scheduleProposal.findMany({
      where: {
        clientId: client.id,
        status: "PROPOSED",
        post: {
          campaign: { status: { not: "ARCHIVED" } },
          ...(campaignId ? { campaignId } : {}),
        },
      },
      distinct: ["postId"],
      select: { postId: true },
    });
    for (const { postId } of waiting) {
      if ((await clientGateOf(deps.prisma, postId)).owed) clientApprovalOwed += 1;
    }
  }
  const accounts: PublishingAccountCheck[] = [];
  for (const platform of client.enabledPlatforms) {
    accounts.push(await accountCheck(deps, client.id, platform));
  }
  return {
    client: { id: client.id, name: client.name },
    timezone: client.timezone,
    scheduleApproval: client.scheduleApproval,
    requireClientApproval: client.requireClientApproval,
    clientApprovalOwed,
    posts: {
      inReview: count(IN_REVIEW),
      waitingForTime: count(["APPROVED"]),
      scheduled: count(["SCHEDULED"]),
      published: count(OUT),
    },
    accounts,
  };
}

/** GET /schedule-proposals. NOT_FOUND for an unknown client, or a campaign not of it. */
export async function getSchedulePlan(
  deps: Pick<Deps, "prisma" | "publishers" | "clock">,
  query: SchedulePlanQuery,
): Promise<SchedulePlanResponse> {
  const db = deps.prisma;
  const client = await db.client.findUnique({
    where: { id: query.clientId },
    select: {
      id: true,
      name: true,
      timezone: true,
      scheduleApproval: true,
      requireClientApproval: true,
      enabledPlatforms: true,
    },
  });
  if (!client) throw notFound("Client");
  const campaign = query.campaignId
    ? await db.campaign.findFirst({
        where: { id: query.campaignId, clientId: client.id },
        select: { id: true, name: true },
      })
    : null;
  if (query.campaignId && !campaign) throw notFound("Campaign");
  const scope = {
    clientId: client.id,
    // An archived campaign's suggestions were set aside with it; one that slipped past is moot.
    post: {
      campaign: { status: { not: "ARCHIVED" } },
      ...(campaign ? { campaignId: campaign.id } : {}),
    },
  } satisfies Prisma.ScheduleProposalWhereInput;
  const now = deps.clock.now();
  const since = new Date(now.getTime() - APPROVED_SHOWN_DAYS * 86_400_000);
  const waiting = await db.scheduleProposal.findMany({
    where: { ...scope, status: "PROPOSED" },
    orderBy: [{ slotStart: "asc" }, { id: "asc" }],
    include: PROPOSAL_INCLUDE,
  });
  // The ones still to come first (a busy client's next times are never cut off by last week's).
  const upcoming = await db.scheduleProposal.findMany({
    where: {
      ...scope,
      status: "APPROVED",
      publishJob: { is: { status: { not: "CANCELLED" }, scheduledFor: { gte: now } } },
    },
    orderBy: [{ publishJob: { scheduledFor: "asc" } }, { id: "asc" }],
    take: APPROVED_SHOWN_MAX,
    include: PROPOSAL_INCLUDE,
  });
  const recent =
    upcoming.length < APPROVED_SHOWN_MAX
      ? await db.scheduleProposal.findMany({
          where: {
            ...scope,
            status: "APPROVED",
            publishJob: {
              is: { status: { not: "CANCELLED" }, scheduledFor: { gte: since, lt: now } },
            },
          },
          orderBy: [{ publishJob: { scheduledFor: "desc" } }, { id: "asc" }],
          take: APPROVED_SHOWN_MAX - upcoming.length,
          include: PROPOSAL_INCLUDE,
        })
      : [];
  return {
    readiness: await readinessOf(deps, client, campaign?.id ?? null),
    campaign,
    waiting: await proposalDtos(db, waiting, now),
    approved: await proposalDtos(db, [...upcoming, ...recent], now),
  };
}

type Approval = { outcome: "approved" | "already" } | { outcome: "refused"; message: string };

/** One suggestion approved, in its own transaction: the job made at its time, the post SCHEDULED. */
async function approveOne(
  deps: Deps,
  user: ServiceUser,
  id: string,
  events: EventBatch,
): Promise<Approval> {
  return deps.prisma.$transaction(async (tx: DbTransaction): Promise<Approval> => {
    const head = await tx.scheduleProposal.findUnique({ where: { id }, select: { postId: true } });
    if (!head) throw notFound("Suggested time");
    await lockReopenableRounds(tx, head.postId);
    await lockPost(tx, head.postId);
    const proposal = await tx.scheduleProposal.findUniqueOrThrow({
      where: { id },
      include: {
        variant: { include: { publishJob: true } },
        post: {
          include: {
            client: {
              select: { name: true, archivedAt: true, timezone: true, bannedWords: true },
            },
            campaign: { select: { status: true, thread: { select: { id: true } } } },
            approvalRequests: {
              orderBy: { round: "desc" },
              take: 1,
              select: { round: true, status: true, contentHash: true },
            },
          },
        },
      },
    });
    if (proposal.status === "APPROVED") return { outcome: "already" };
    if (proposal.status === "SUPERSEDED") {
      throw conflict(
        proposal.supersededReason
          ? `This time was set aside (${proposal.supersededReason.replace(/^Set aside: /, "")}); approve the newest one`
          : "This time was set aside for a newer one; approve that one",
      );
    }
    const { post, platform } = proposal;
    const label = PLATFORM_LABEL[platform];
    // Read in the client's zone as it is now, as the plan shows it.
    const zone = post.client.timezone;
    const at = localTime(proposal.slotStart, zone);
    if (post.campaign.status === "ARCHIVED" || post.client.archivedAt) {
      throw conflict(
        `The ${post.client.archivedAt ? "client" : "campaign"} is archived, so nothing of it publishes any more`,
      );
    }
    const round = post.approvalRequests[0];
    if (
      !PUBLISHING_POST_STATUSES.has(post.status) ||
      round?.round !== proposal.round ||
      round.status !== "APPROVED" ||
      (proposal.contentHash !== null && round.contentHash !== proposal.contentHash)
    ) {
      // The approval it was suggested for doesn't stand as it was: set aside, never scheduled.
      await setAsideProposals(
        tx,
        events,
        { id: proposal.id },
        "Set aside: the post changed after this time was suggested",
      );
      return {
        outcome: "refused",
        message:
          "The post changed after this time was suggested, so it was set aside. A new time is suggested once the post is approved again.",
      };
    }
    if ((await clientGateOf(tx, post.id)).owed) {
      throw conflict(
        "This client approves each post before it is scheduled, and hasn't approved this one yet",
      );
    }
    // Banned words added since it was suggested, say: the publish guard would stop it at the slot.
    const problem = await variantProblemNow(deps, tx, post, proposal.variant);
    if (problem) throw unprocessable(`It can't go out on ${label}: ${problem}`);
    const now = deps.clock.now();
    if (proposal.slotStart.getTime() < now.getTime() + SLOT_RULES.minLeadMinutes * 60_000) {
      throw conflict(`${at} (${zone}) is too soon or has passed; change it to a later time`);
    }
    const current = proposal.variant.publishJob;
    if (current && current.status !== "CANCELLED") {
      throw conflict(`This post is already scheduled on ${label}; move it on the calendar instead`);
    }
    const free = await slotIsFree(
      tx,
      {
        clientId: proposal.clientId,
        platform,
        timezone: zone,
        now,
        excludeProposalId: proposal.id,
      },
      proposal.slotStart,
    );
    if (!free) {
      throw conflict(
        `Another of ${post.client.name}'s ${label} posts is scheduled too close to ${at}; change the time`,
      );
    }
    const account = await activeAccountOf(tx, proposal.clientId, platform);
    const liveMode = deps.publishers[platform].mode === "live";
    if (
      liveMode &&
      !account &&
      (await publishingAccountUnchosen(tx, proposal.clientId, platform))
    ) {
      throw conflict(
        `Several ${label} accounts are connected to this client and none is chosen to publish through; choose one in the client's accounts first`,
      );
    }
    const fields = {
      socialAccountId: account?.id ?? null,
      platform,
      status: "SCHEDULED" as const,
      scheduledFor: proposal.slotStart,
      slotSource: proposal.source,
      slotReason: `${proposal.reason} Approved by ${user.name}.`,
      slottedAt: now,
      // A forecast: the claim settles it with the mode and account there are at the slot.
      dryRun: !liveMode || !account,
      // Never back to an attempt whose run id BullMQ may still hold (see publisher.schedule).
      attempts: current ? current.attempts + 1 : 0,
      containerId: null,
      externalId: null,
      liveUrl: null,
      lastError: null,
      publishedAt: null,
    };
    const job = current
      ? await tx.publishJob.update({ where: { id: current.id }, data: fields })
      : await tx.publishJob.create({ data: { variantId: proposal.variantId, ...fields } });
    publishUpdated(events, job, post.id);
    // A job row reused after a cancel moves its link here from an older version.
    await tx.scheduleProposal.updateMany({
      where: { publishJobId: job.id, id: { not: proposal.id } },
      data: { publishJobId: null },
    });
    const approved = await tx.scheduleProposal.update({
      where: { id: proposal.id },
      data: { status: "APPROVED", decidedById: user.id, decidedAt: now, publishJobId: job.id },
    });
    proposalUpdated(events, approved);
    await syncPostPublishStatus(tx, events, post.id);
    if (
      post.needsAttention &&
      isUnscheduledAttention(post.attentionReason) &&
      (await fullyScheduled(tx, post.id))
    ) {
      const answered = await tx.post.update({
        where: { id: post.id },
        data: { needsAttention: false, attentionReason: null },
      });
      postUpdated(events, answered);
    }
    await recordAudit(tx, {
      actorId: user.id,
      ip: user.ip,
      action: AUDIT_ACTIONS.publishScheduleApprove,
      entityType: AUDIT_ENTITY.scheduleProposal,
      entityId: proposal.id,
      data: {
        postId: post.id,
        platform,
        version: proposal.version,
        jobId: job.id,
        at: proposal.slotStart.toISOString(),
      },
    });
    await publisherNote(
      tx,
      events,
      post.campaign.thread?.id,
      `${user.name} approved the time for ${post.ref} on ${label}: ${at} (${zone}).${job.dryRun ? " It goes out as a test run." : ""}`,
    );
    return { outcome: "approved" };
  });
}

/** POST /schedule-proposals/approve. Refusals carry the reason; nothing of one touches another. */
export async function approveScheduleProposals(
  deps: Deps,
  user: ServiceUser,
  ids: readonly string[],
): Promise<ApproveScheduleResponse> {
  const results: ApproveScheduleResult[] = [];
  for (const id of new Set(ids)) {
    const events = new EventBatch();
    let approval: Approval;
    try {
      approval = await approveOne(deps, user, id, events);
      await afterCommit(deps, "announcing an approved time", () => events.publish(deps));
    } catch (error) {
      if (isAppError(error)) {
        approval = { outcome: "refused", message: error.message };
      } else {
        // Its transaction rolled back, so nothing of this one stands; the ones before it did
        // commit, and the answer says so for each, instead of a bare error for the lot.
        deps.logger.error({ err: error, proposalId: id }, "approving a suggested time failed");
        approval = { outcome: "refused", message: APPROVE_FAILED };
      }
    }
    let proposal: ScheduleProposalDto | null = null;
    try {
      proposal = await loadProposalDto(deps.prisma, id, deps.clock.now());
    } catch (error) {
      deps.logger.warn({ err: error, proposalId: id }, "reading an approved time back failed");
    }
    results.push({
      id,
      outcome: approval.outcome,
      message: approval.outcome === "refused" ? approval.message : null,
      proposal,
    });
  }
  return { results };
}

/**
 * POST /schedule-proposals/:id/change: a waiting suggestion moved to `date` `time` in its time zone,
 * as a new version (the person's choice: no confidence); the old one set aside. CONFLICT unless it
 * still waits, or when the time doesn't exist there (the clocks change), is too soon, or is taken.
 */
export async function changeScheduleProposal(
  deps: Deps,
  user: ServiceUser,
  id: string,
  body: ChangeScheduleBody,
): Promise<ScheduleProposalDto> {
  const events = new EventBatch();
  const newId = await deps.prisma.$transaction(async (tx: DbTransaction) => {
    const head = await tx.scheduleProposal.findUnique({ where: { id }, select: { postId: true } });
    if (!head) throw notFound("Suggested time");
    await lockPost(tx, head.postId);
    const proposal = await tx.scheduleProposal.findUniqueOrThrow({
      where: { id },
      include: {
        post: {
          select: {
            needsAttention: true,
            attentionReason: true,
            campaign: { select: { status: true } },
            client: { select: { name: true, timezone: true, archivedAt: true } },
          },
        },
      },
    });
    if (proposal.status === "APPROVED") {
      throw conflict(
        "This time is already approved; move the scheduled post on the calendar instead",
      );
    }
    if (proposal.status === "SUPERSEDED") {
      throw conflict("This time was set aside for a newer one; change that one");
    }
    const { client } = proposal.post;
    if (proposal.post.campaign.status === "ARCHIVED" || client.archivedAt) {
      throw conflict(
        `The ${client.archivedAt ? "client" : "campaign"} is archived, so nothing of it publishes any more`,
      );
    }
    // The person's day and time are read in the client's zone as it is now, as the plan shows it.
    const zone = client.timezone;
    const [year, month, day] = body.date.split("-").map(Number) as [number, number, number];
    const [hour, minute] = body.time.split(":").map(Number) as [number, number];
    const slotStart = new Date(new TZDate(year, month - 1, day, hour, minute, zone).getTime());
    if (calendarDay(slotStart, zone) !== body.date || clockTime(slotStart, zone) !== body.time) {
      throw conflict(
        `${body.date} ${body.time} doesn't exist in ${zone} (the clocks change then); pick another time`,
      );
    }
    const now = deps.clock.now();
    if (slotStart.getTime() < now.getTime() + SLOT_RULES.minLeadMinutes * 60_000) {
      throw conflict(
        `${body.date} ${body.time} (${zone}) is too soon or has passed; pick a later time`,
      );
    }
    const label = PLATFORM_LABEL[proposal.platform];
    const free = await slotIsFree(
      tx,
      {
        clientId: proposal.clientId,
        platform: proposal.platform,
        timezone: zone,
        now,
        excludeProposalId: proposal.id,
      },
      slotStart,
    );
    if (!free) {
      throw conflict(
        `Another of ${client.name}'s ${label} posts is too close to ${body.date} ${body.time}: posts on one platform go out at least ${SLOT_RULES.minSpacingHours} hours apart, ${SLOT_RULES.maxPerDayPerClientPlatform} a day at most; pick another time`,
      );
    }
    const at = localTime(slotStart, zone);
    await setAsideProposals(
      tx,
      events,
      { id: proposal.id },
      `Set aside: ${user.name} changed it to ${at}`,
    );
    const created = await createProposal(tx, events, {
      postId: proposal.postId,
      variantId: proposal.variantId,
      clientId: proposal.clientId,
      platform: proposal.platform,
      slotStart,
      timezone: zone,
      source: "manual",
      reason: body.note ? `${user.name}: ${body.note}` : `Chosen by ${user.name}.`,
      round: proposal.round,
      contentHash: proposal.contentHash,
      createdById: user.id,
    });
    await recordAudit(tx, {
      actorId: user.id,
      ip: user.ip,
      action: AUDIT_ACTIONS.publishScheduleChange,
      entityType: AUDIT_ENTITY.scheduleProposal,
      entityId: created.id,
      data: {
        postId: proposal.postId,
        platform: proposal.platform,
        from: proposal.slotStart.toISOString(),
        to: slotStart.toISOString(),
        replaces: proposal.id,
      },
    });
    // A later time answers the flag the tick raised when the old one ran out, once none of the
    // post's other waiting times has run out too.
    if (
      proposal.post.needsAttention &&
      proposal.post.attentionReason?.startsWith(UNSCHEDULED_ATTENTION_PREFIXES[2]) &&
      (await tx.scheduleProposal.count({
        where: {
          postId: proposal.postId,
          status: "PROPOSED",
          slotStart: { lt: new Date(now.getTime() + SLOT_RULES.minLeadMinutes * 60_000) },
        },
      })) === 0
    ) {
      const answered = await tx.post.update({
        where: { id: proposal.postId },
        data: { needsAttention: false, attentionReason: null },
      });
      postUpdated(events, answered);
    }
    return created.id;
  });
  await afterCommit(deps, "announcing a changed time", () => events.publish(deps));
  const dto = await loadProposalDto(deps.prisma, newId, deps.clock.now());
  if (!dto) throw notFound("Suggested time");
  return dto;
}
