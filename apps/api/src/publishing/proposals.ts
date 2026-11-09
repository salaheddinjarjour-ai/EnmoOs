import type { DbTransaction, Prisma, ScheduleProposal } from "@enmo/db";
import { localSlotOf, slotConfidence, type Platform, type SlotSource } from "@enmo/shared";
import type { EventBatch } from "../orchestrator/events";

/*
 * Suggested publishing times (full experience plan, milestone 7; dto/schedule-plan.ts). For a
 * client whose scheduleApproval is on, publisher.schedule stores its time for each platform as a
 * PROPOSED ScheduleProposal instead of a PublishJob; a person approves it in the publishing plan
 * (services/schedule-plan.ts), which makes the job. For a client whose setting is off, the job is
 * made at once and the time recorded here as APPROVED by the setting (decidedBySetting). Whatever
 * calls a post's scheduled publishing off sets its waiting suggestions aside too
 * (orchestrator/publishing.ts cancelScheduledForPost). Every writer holds the post's lock.
 */

/** Tells open screens a suggestion changed: the publishing plan and the calendar refetch. */
export function proposalUpdated(
  events: EventBatch,
  row: Pick<ScheduleProposal, "id" | "clientId">,
): void {
  events.global("entity.updated", {
    entity: "scheduleProposal",
    id: row.id,
    clientId: row.clientId,
    campaignId: null,
  });
}

/**
 * How much of the client's measured history backs `slotStart` on `platform`: its scored posts on
 * the platform in all, and those at the slot's client-local weekday and hour bucket (SlotScore).
 */
export async function slotHistory(
  tx: DbTransaction,
  context: { clientId: string; platform: Platform; timezone: string },
  slotStart: Date,
): Promise<{ measured: number; atSlot: number }> {
  const rows = await tx.slotScore.findMany({
    where: { clientId: context.clientId, platform: context.platform },
    select: { dayOfWeek: true, hourBucket: true, samples: true },
  });
  const local = localSlotOf(slotStart, context.timezone);
  return {
    measured: rows.reduce((sum, row) => sum + row.samples, 0),
    atSlot:
      rows.find((row) => row.dayOfWeek === local.dayOfWeek && row.hourBucket === local.hourBucket)
        ?.samples ?? 0,
  };
}

export interface NewProposal {
  postId: string;
  variantId: string;
  clientId: string;
  platform: Platform;
  slotStart: Date;
  timezone: string;
  source: SlotSource;
  reason: string;
  /** The approval round, and its content hash, the time is for. */
  round: number;
  contentHash: string | null;
  /** The person who chose this time; null for the Publisher's own. */
  createdById: string | null;
}

/**
 * The variant's next version. A time a person chose carries no confidence (it is their call); one
 * the Publisher or the optimizer picked says how much measured history backs it. `approved` records
 * one scheduled at once by the client's setting, with its job: a job row reused after a cancel
 * moves its link here from the older version.
 */
export async function createProposal(
  tx: DbTransaction,
  events: EventBatch,
  input: NewProposal,
  approved?: { at: Date; publishJobId: string },
): Promise<ScheduleProposal> {
  const newest = await tx.scheduleProposal.findFirst({
    where: { variantId: input.variantId },
    orderBy: { version: "desc" },
    select: { version: true },
  });
  const backing =
    input.source === "manual"
      ? null
      : slotConfidence(input.platform, await slotHistory(tx, input, input.slotStart));
  if (approved) {
    await tx.scheduleProposal.updateMany({
      where: { publishJobId: approved.publishJobId },
      data: { publishJobId: null },
    });
  }
  const row = await tx.scheduleProposal.create({
    data: {
      ...input,
      version: (newest?.version ?? 0) + 1,
      confidence: backing?.confidence ?? null,
      confidenceNote: backing?.note ?? null,
      ...(approved
        ? {
            status: "APPROVED" as const,
            decidedAt: approved.at,
            decidedBySetting: true,
            publishJobId: approved.publishJobId,
          }
        : {}),
    },
  });
  proposalUpdated(events, row);
  return row;
}

/** Sets the waiting suggestions `where` selects aside, with the reason; returns how many. */
export async function setAsideProposals(
  tx: DbTransaction,
  events: EventBatch,
  where: Prisma.ScheduleProposalWhereInput,
  reason: string,
): Promise<number> {
  const rows = await tx.scheduleProposal.updateManyAndReturn({
    where: { ...where, status: "PROPOSED" },
    data: { status: "SUPERSEDED", supersededReason: reason },
  });
  for (const row of rows) proposalUpdated(events, row);
  return rows.length;
}
