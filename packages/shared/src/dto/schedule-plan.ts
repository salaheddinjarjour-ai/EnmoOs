import { z } from "zod";
import {
  Confidence,
  PLATFORM_LABEL,
  Platform,
  PostType,
  PublishStatus,
  ScheduleProposalStatus,
  type Confidence as ConfidenceLevel,
} from "../enums";
import { Id, IsoDate, IsoDateTime, NamedRef } from "./common";
import { SlotSource } from "./publish-job";

/*
 * The publishing plan (full experience plan, milestone 7). Once a post's content is approved (and
 * the client's own approval given, for a client that asks for it), the Publisher's time on each
 * platform is a suggestion: versioned, with where it came from, why, and how much of the client's
 * measured history backs it. A person approves it before anything is scheduled, unless the
 * client's `scheduleApproval` is off: then it is approved at once by that setting, as before.
 * Approving makes the PublishJob; the checks at publishing time still decide at the slot.
 */

/** A suggested time is approved only by people who may move a scheduled post. */
export const SCHEDULE_APPROVE_CAPABILITY = "publish.reschedule";

/** At most this many suggestions approved in one call. */
export const SCHEDULE_APPROVE_MAX = 50;

/** How much measured history a suggestion's confidence needs (scored posts, see SlotScore). */
export const SLOT_CONFIDENCE = {
  /** Fewer measured posts on the platform than this: low, whatever the hour. */
  someHistory: 10,
  /** At least this many on the platform, and `atSlot` at that day and hour: high. */
  muchHistory: 30,
  atSlot: 3,
} as const;

/**
 * How much the client's own measured posts back a time on a platform: `measured` scored posts on
 * the platform in all, `atSlot` of them at the time's weekday and hour bucket. In plain words, so
 * nobody reads a guess as a finding.
 */
export function slotConfidence(
  platform: Platform,
  history: { measured: number; atSlot: number },
): { confidence: ConfidenceLevel; note: string } {
  const label = PLATFORM_LABEL[platform];
  const { measured, atSlot } = history;
  if (measured < SLOT_CONFIDENCE.someHistory) {
    return {
      confidence: "LOW",
      note:
        measured === 0
          ? `None of this client's ${label} posts has been measured yet: the time comes from ${label}'s usual good hours and the client's time zone.`
          : `Only ${measured} of this client's ${label} posts measured so far: the time leans on ${label}'s usual good hours and the client's time zone.`,
    };
  }
  const there =
    atSlot === 0 ? "none of them at this day and hour" : `${atSlot} of them at this day and hour`;
  if (measured >= SLOT_CONFIDENCE.muchHistory && atSlot >= SLOT_CONFIDENCE.atSlot) {
    return { confidence: "HIGH", note: `${measured} measured ${label} posts, ${there}.` };
  }
  return { confidence: "MEDIUM", note: `${measured} measured ${label} posts, ${there}.` };
}

/** One suggested time for one platform of one post. */
export const ScheduleProposalDto = z.object({
  id: Id,
  postId: Id,
  variantId: Id,
  clientId: Id,
  campaign: NamedRef,
  /** "p3": the post within its campaign. */
  ref: z.string(),
  /** The post's hook, else its angle, else its ref. */
  title: z.string(),
  postType: PostType,
  /** The post's first current take (poster for a video); null when it has none. */
  thumbUrl: z.string().nullable(),
  platform: Platform,
  /** 1 for the first suggestion for this platform of the post, then one more for each change. */
  version: z.int().positive(),
  status: ScheduleProposalStatus,
  /** The time; on an approved one, when its job is scheduled now (see movedFrom). */
  slotStart: IsoDateTime,
  /**
   * The client's IANA time zone as it is now: the day and time below are read in it, and a change
   * is read in it too (the zone it was suggested in stays on record).
   */
  timezone: z.string(),
  localDate: IsoDate,
  /** HH:MM, 24-hour, in `timezone`. */
  localTime: z.string(),
  /** publisher | optimizer (the Publisher failed) | manual (a person chose it). */
  source: SlotSource,
  reason: z.string(),
  /** How much measured history backs the time; null for a time a person chose. */
  confidence: Confidence.nullable(),
  confidenceNote: z.string().nullable(),
  /** The approval round of the post it was suggested for. */
  round: z.int().positive(),
  /** Who changed it to this time; null for the Publisher's own. */
  createdBy: NamedRef.nullable(),
  /** Who approved it; null when the client's setting did (decidedBySetting), or they left. */
  decidedBy: NamedRef.nullable(),
  decidedAt: IsoDateTime.nullable(),
  /** Scheduled at once because the client's setting didn't ask a person to approve it then. */
  decidedBySetting: z.boolean(),
  /**
   * An approved time someone moved on the calendar since: the time it was approved for (slotStart
   * is where its job is now). Null otherwise.
   */
  movedFrom: IsoDateTime.nullable(),
  /**
   * A waiting time that is too soon (inside the 30-minute lead) or already passed: it can't be
   * approved as it is, only changed. The post is flagged once it gets there.
   */
  tooSoon: z.boolean(),
  publishJobId: Id.nullable(),
  /**
   * On an approved one, where its publish job stands now (it may have gone out, failed or been
   * called off since), and whether it is a test run; null on one still waiting or set aside.
   */
  publishStatus: PublishStatus.nullable(),
  dryRun: z.boolean().nullable(),
  /** Why it was set aside, in plain words; null unless SUPERSEDED. */
  supersededReason: z.string().nullable(),
  createdAt: IsoDateTime,
});
export type ScheduleProposalDto = z.infer<typeof ScheduleProposalDto>;

/** Where a platform's publishing account stands for scheduling. */
export const PublishingAccountState = z.enum([
  /** An active account publishes this platform. */
  "ready",
  /** No account connected: the post goes out as a test run, never really published. */
  "none",
  /** Several connected and none chosen to publish through. */
  "choose",
  /** The account's access ran out or was taken back: reconnect it. */
  "expired",
  "error",
]);
export type PublishingAccountState = z.infer<typeof PublishingAccountState>;

export const PublishingAccountCheck = z.object({
  platform: Platform,
  state: PublishingAccountState,
  /** The account's name on the platform; null when there is none. */
  account: z.string().nullable(),
  /** Whether this server publishes this platform for real ("live") or only as a test ("test"). */
  mode: z.enum(["live", "test"]),
});
export type PublishingAccountCheck = z.infer<typeof PublishingAccountCheck>;

/** What stands between the plan and real posts, read as it is now. */
export const PublishingReadiness = z.object({
  client: NamedRef,
  timezone: z.string(),
  /** A person approves each suggested time (Client.scheduleApproval). */
  scheduleApproval: z.boolean(),
  /** The client approves each post by link first (Client.requireClientApproval). */
  requireClientApproval: z.boolean(),
  /** Posts with a time waiting here whose client hasn't approved them (by link) yet. */
  clientApprovalOwed: z.int().nonnegative(),
  /** The posts in scope by where they stand. */
  posts: z.object({
    /** Still being made, or in review. */
    inReview: z.int().nonnegative(),
    /** Content approved, no time approved yet. */
    waitingForTime: z.int().nonnegative(),
    scheduled: z.int().nonnegative(),
    published: z.int().nonnegative(),
  }),
  accounts: z.array(PublishingAccountCheck),
});
export type PublishingReadiness = z.infer<typeof PublishingReadiness>;

/** GET /v1/schedule-proposals: one client's plan, or one campaign's. */
export const SchedulePlanQuery = z.object({ clientId: Id, campaignId: Id.optional() });
export type SchedulePlanQuery = z.infer<typeof SchedulePlanQuery>;

export const SchedulePlanResponse = z.object({
  readiness: PublishingReadiness,
  /** The campaign the plan is narrowed to; null for the client's whole plan. */
  campaign: NamedRef.nullable(),
  /** Suggestions waiting for a person, earliest time first. */
  waiting: z.array(ScheduleProposalDto),
  /**
   * Times approved here (or by the client's setting): those still to come, soonest first, then
   * those that went out in the last 7 days, newest first; 50 at most. A post scheduled straight
   * from the calendar has no suggestion, so it is on the calendar, not here.
   */
  approved: z.array(ScheduleProposalDto),
});
export type SchedulePlanResponse = z.infer<typeof SchedulePlanResponse>;

/** POST /v1/schedule-proposals/approve: each suggestion stands or falls alone. */
export const ApproveScheduleBody = z.object({
  ids: z.array(Id).min(1).max(SCHEDULE_APPROVE_MAX),
});
export type ApproveScheduleBody = z.infer<typeof ApproveScheduleBody>;

export const ApproveScheduleResult = z.object({
  id: Id,
  /** approved now; already approved before; refused (see message). */
  outcome: z.enum(["approved", "already", "refused"]),
  /** Why it was refused, in the server's words; null otherwise. */
  message: z.string().nullable(),
  /** The suggestion as it stands after the call; null when it doesn't exist. */
  proposal: ScheduleProposalDto.nullable(),
});
export type ApproveScheduleResult = z.infer<typeof ApproveScheduleResult>;

export const ApproveScheduleResponse = z.object({ results: z.array(ApproveScheduleResult) });
export type ApproveScheduleResponse = z.infer<typeof ApproveScheduleResponse>;

/** POST /v1/schedule-proposals/:id/change: another time, in the client's time zone. */
export const ChangeScheduleBody = z.object({
  date: IsoDate,
  /** HH:MM, 24-hour. */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time like 18:30"),
  /** Why, in the person's words; kept with the new version. */
  note: z.string().trim().max(300).optional(),
});
export type ChangeScheduleBody = z.infer<typeof ChangeScheduleBody>;
