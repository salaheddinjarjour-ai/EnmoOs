import {
  PLATFORM_LABEL,
  type ApproveScheduleResult,
  type Confidence,
  type PublishingAccountCheck,
  type PublishingReadiness,
  type ScheduleProposalDto,
} from "@enmo/shared";
import { publishMark, type PublishMarkStatus } from "@/components/post/publishing";
import { ApiError, errorMessage } from "@/lib/api";
import { CLIENT_PARAM } from "@/lib/client-param";
import { formatDayTimeIn, formatShortDay } from "./calendar-model";

/*
 * The publishing plan's view model (full experience plan, milestone 7): where the plan lives in
 * the address, how a suggested time reads (its day and hour in the client's zone, where it came
 * from, how much history backs it, its version), what approving one or many did, and the checks
 * that still stand between the plan and real posts, in plain words. Pure, so it is unit-tested.
 * Nothing here calls a suggestion scheduled before a person (or the client's setting) approved it.
 */

/* ── Where it lives ─────────────────────────────────────────────────────────────────────────── */

export const PLAN_PATH = "/calendar/plan";

/** One campaign of the client, in the plan's (and Results') address. */
export const CAMPAIGN_PARAM = "campaign";

/** `/calendar/plan?client=…&campaign=…`; either may be left out. */
export function planHref(clientId: string | null, campaignId?: string | null): string {
  const params = new URLSearchParams();
  if (clientId) params.set(CLIENT_PARAM, clientId);
  if (campaignId) params.set(CAMPAIGN_PARAM, campaignId);
  const search = params.toString();
  return search ? `${PLAN_PATH}?${search}` : PLAN_PATH;
}

/** Where the client's settings say whether a person approves each time. */
export function scheduleSettingHref(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}?tab=client-access`;
}

/** Where the client's publishing accounts are connected. */
export function accountsHref(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}?tab=accounts`;
}

/* ── A suggestion ───────────────────────────────────────────────────────────────────────────── */

type When = Pick<ScheduleProposalDto, "localDate" | "localTime">;

/** "Tue 10 Nov · 18:30": the day and hour in the client's own zone. */
export function proposalWhen(proposal: When): string {
  return `${formatShortDay(proposal.localDate)} · ${proposal.localTime}`;
}

/** Where the time came from, in plain words. */
export function proposalSource(
  proposal: Pick<ScheduleProposalDto, "source" | "createdBy">,
): string {
  switch (proposal.source) {
    case "publisher":
      return "Suggested by the Publisher";
    case "optimizer":
      return "The optimizer's best hour (the Publisher didn't pick one)";
    case "manual":
      return proposal.createdBy ? `Chosen by ${proposal.createdBy.name}` : "Chosen by a teammate";
  }
}

export const CONFIDENCE_LABEL: Readonly<Record<Confidence, string>> = {
  HIGH: "High confidence",
  MEDIUM: "Medium confidence",
  LOW: "Low confidence",
};

/** How much measured history backs the time; null for a time a person chose. */
export function confidenceLabel(proposal: Pick<ScheduleProposalDto, "confidence">): string | null {
  return proposal.confidence === null ? null : CONFIDENCE_LABEL[proposal.confidence];
}

/** "Version 1", then one more for each change. */
export function versionLabel(version: number): string {
  return `Version ${version}`;
}

/**
 * Who decided an approved time: a person, the client's own setting (it scheduled the time at once,
 * with nobody asked), or a teammate who has since left. When the job was moved on the calendar
 * after it was approved, the time that was approved is said with it.
 */
export function decidedLine(
  proposal: Pick<ScheduleProposalDto, "decidedBy" | "decidedBySetting" | "movedFrom" | "timezone">,
): string {
  const who = proposal.decidedBySetting
    ? "Scheduled at once by the client's setting (it didn't ask for approval then)"
    : proposal.decidedBy
      ? `Approved by ${proposal.decidedBy.name}`
      : "Approved by a former teammate";
  if (!proposal.movedFrom) return who;
  const at = formatDayTimeIn(proposal.movedFrom, proposal.timezone);
  return proposal.decidedBySetting
    ? `Scheduled at once by the client's setting for ${at}, moved on the calendar since`
    : `${who} for ${at}, moved on the calendar since`;
}

/** The waiting times "Approve all" may send: never one too soon (it can only be changed). */
export function approvable<T extends Pick<ScheduleProposalDto, "tooSoon">>(
  waiting: readonly T[],
  max: number,
): T[] {
  return waiting.filter((proposal) => !proposal.tooSoon).slice(0, max);
}

/** Said on a waiting time that is too soon to approve, or already passed. */
export const TOO_SOON_NOTE =
  "This time is too soon or has already passed: change it to a later time before it can be approved.";

/** The page's line under its title, as true for this client's setting. */
export function planDescription(settingOn: boolean): string {
  return settingOn
    ? "The Publisher suggests when each approved post goes out on each platform. A manager approves each time before anything is scheduled."
    : "The Publisher suggests when each approved post goes out on each platform. For this client its times are scheduled at once, without anyone approving them first.";
}

/** What the "Approved" list holds, and what it doesn't. */
export const APPROVED_NOTE =
  "Times approved here, or scheduled at once by the client's setting. A post put on a day from the calendar shows on the calendar.";

/** When the answer to approving never came back: some may have gone through. */
export const APPROVE_UNANSWERED = {
  title: "The answer didn't come back",
  description:
    "Some of these times may have been approved. The list now shows where each one stands.",
} as const;

/**
 * Statuses that are no answer from the API: a timeout (408), and a gateway or proxy that couldn't
 * reach it or gave up waiting (502, 503, 504). The API may still have done the work, so they are
 * no more an answer than a lost connection (status 0) is.
 */
const NO_ANSWER_STATUSES: ReadonlySet<number> = new Set([0, 408, 502, 503, 504]);

/**
 * What a failed approve says, by what failed. No answer at all (the connection, a timeout, a
 * gateway that gave up waiting, an answer that couldn't be read): some times may have gone
 * through, and the list, read again, says which. The API's own refusal of the whole request (403,
 * 400, 409, a 500): nothing was approved, in the server's words.
 */
export function approveFailure(error: unknown): { title: string; description: string } {
  const answered = error instanceof ApiError && !NO_ANSWER_STATUSES.has(error.status);
  if (!answered) {
    return {
      title: APPROVE_UNANSWERED.title,
      description: `${APPROVE_UNANSWERED.description} (${errorMessage(error)})`,
    };
  }
  return { title: "Nothing was approved", description: errorMessage(error) };
}

/** A change of time refused after its form was gone (its row or dialog closed while it saved). */
export function changeRefusedTitle(where: string): string {
  return `${where}: the time wasn't changed`;
}

/**
 * The time a person was changing left the waiting list while its form was open: someone else
 * changed or approved it, or its post changed. Their form is gone, so the page says why.
 */
export function changeGoneNote(where: string): string {
  return `The time you were changing (${where}) isn't waiting any more: someone else changed or approved it, or its post changed. The list shows where it stands now.`;
}

/** An approved time whose slot has passed: the calendar says how it went out. */
export function slotPassed(proposal: Pick<ScheduleProposalDto, "slotStart">, nowMs: number) {
  return Date.parse(proposal.slotStart) <= nowMs;
}

/**
 * Where an approved time's post stands now, from its publish job (publishStatus, dryRun): a test
 * run whose time came reads "Not posted (test)", one that went out "Live", a failed or called-off
 * one says so. Never "Scheduled" once its job has moved on. Without the job's state (an older
 * answer), a passed slot reads "Time passed" and the calendar says how it went.
 */
/** How long after its slot a job may still be on its way before it counts as late. */
export const LATE_AFTER_MS = 5 * 60_000;

export function approvedState(
  proposal: Pick<ScheduleProposalDto, "slotStart" | "publishStatus" | "dryRun">,
  nowMs: number,
): { mark: PublishMarkStatus; note: string | null; test: boolean } {
  const test = proposal.dryRun === true;
  switch (proposal.publishStatus) {
    case null:
      return slotPassed(proposal, nowMs)
        ? {
            mark: { label: "Time passed", tone: "cancelled" },
            note: "its slot has passed: the calendar shows how it went out.",
            test,
          }
        : { mark: { label: "Scheduled", tone: "waiting" }, note: null, test };
    case "PUBLISHED":
      return test
        ? {
            mark: { label: "Not posted (test)", tone: "waiting" },
            note: "a test run: its time came and nothing was posted.",
            test,
          }
        : { mark: publishMark("PUBLISHED"), note: "it went out.", test };
    case "FAILED":
      return {
        mark: publishMark("FAILED"),
        note: "publishing failed: open it on the calendar to retry.",
        test,
      };
    case "CANCELLED":
      return { mark: publishMark("CANCELLED"), note: "its publishing was called off.", test };
    case "SCHEDULED":
    case "QUEUED":
      // Still waiting to go out well after its time: publishing hasn't picked it up.
      return nowMs > Date.parse(proposal.slotStart) + LATE_AFTER_MS
        ? {
            mark: { label: "Late", tone: "failed" },
            note: "it should have gone out at its time, and publishing hasn't picked it up.",
            test,
          }
        : { mark: publishMark(proposal.publishStatus), note: null, test };
    case "PUBLISHING":
      return { mark: publishMark(proposal.publishStatus), note: null, test };
  }
}

/** "Approve all 3"; "Approve" for one. */
export function approveAllLabel(count: number): string {
  return count === 1 ? "Approve" : `Approve all ${count}`;
}

/* ── Approving ──────────────────────────────────────────────────────────────────────────────── */

export interface RowOutcome {
  tone: "success" | "info" | "error";
  text: string;
}

/** What approving did to one suggestion: approved now, already, or refused in the server's words. */
export function approveOutcome(result: ApproveScheduleResult): RowOutcome {
  switch (result.outcome) {
    case "approved":
      return {
        tone: "success",
        text: result.proposal
          ? `Approved: scheduled for ${proposalWhen(result.proposal)} (${result.proposal.timezone})`
          : "Approved: scheduled",
      };
    case "already":
      return { tone: "info", text: "It was already approved." };
    case "refused":
      return { tone: "error", text: result.message ?? "It wasn't approved." };
  }
}

/**
 * The toast after approving one or many: how many were approved now, how many already were, and
 * how many weren't, each counted on its own and only when there are some, in plain words.
 */
export function approveSummary(results: readonly ApproveScheduleResult[]): {
  tone: "success" | "error" | "info";
  title: string;
  description: string;
} {
  const approved = results.filter((result) => result.outcome === "approved").length;
  const already = results.filter((result) => result.outcome === "already").length;
  const refused = results.filter((result) => result.outcome === "refused").length;
  const times = (count: number) => `${count} ${count === 1 ? "time" : "times"}`;
  const parts = [
    approved > 0 ? `${times(approved)} approved` : null,
    already > 0 ? `${already === 1 ? "1 was" : `${already} were`} already approved` : null,
    refused > 0 ? `${times(refused)} not approved` : null,
  ].filter((part): part is string => part !== null);
  const title = parts.length > 0 ? parts.join(", ") : "Nothing to approve";
  const capital = title.charAt(0).toUpperCase() + title.slice(1);
  if (refused > 0) {
    return {
      tone: approved === 0 && already === 0 ? "error" : "info",
      title: capital,
      description:
        refused === 1 ? "The one not approved says why." : "Each one not approved says why.",
    };
  }
  return approved > 0
    ? {
        tone: "success",
        title: capital,
        description:
          "The posts are scheduled. The checks at publishing time still decide at the slot.",
      }
    : { tone: "info", title: capital, description: "Nothing changed." };
}

/* ── Changing a time ────────────────────────────────────────────────────────────────────────── */

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Why a changed time can't be sent yet; null when it can (the server has the last word). */
export function changeError(date: string, time: string): string | null {
  if (!date) return "Pick a day.";
  if (!TIME_PATTERN.test(time)) return "Pick a time like 18:30.";
  return null;
}

/** Whether the form still holds the suggestion's own time (nothing to change). */
export function sameTime(proposal: When, date: string, time: string): boolean {
  return proposal.localDate === date && proposal.localTime === time;
}

/* ── The checks ─────────────────────────────────────────────────────────────────────────────── */

/** Said once under the checks, so an approved time is never read as "it will go out". */
export const CHECKS_NOTE =
  "Approving a time doesn't skip the checks at publishing time: the post, its account and the platform's rules are checked again at the slot.";

/** What a viewer who can't approve times is told. */
export const READ_ONLY_NOTE = "A manager approves publishing times; you can see the plan here.";

/**
 * The client's setting is off: new times are scheduled at once. Times suggested before it was
 * turned off still wait for a manager, and the note says so when there are any.
 */
export function settingOffNote(clientName: string, waiting = 0): string {
  const note = `${clientName}'s publishing times are scheduled at once: nobody approves them first. Turn on "Approve each publishing time first" in the client's settings to review them here.`;
  if (waiting === 0) return note;
  const these = waiting === 1 ? "The time below was" : `The ${waiting} times below were`;
  return `${note} ${these} suggested before it was turned off and still ${waiting === 1 ? "waits" : "wait"} for a manager.`;
}

export interface CheckLine {
  /** A short word or two for the badge. */
  badge: string;
  tone: "ok" | "attention" | "neutral";
  /** The sentence beside it. */
  note: string;
}

/** Where a platform's publishing account stands, in plain words. */
export function accountCheck(check: PublishingAccountCheck): CheckLine {
  const platform = PLATFORM_LABEL[check.platform];
  const named = check.account ?? `The ${platform} account`;
  switch (check.state) {
    case "ready":
      return {
        badge: "Ready",
        tone: "ok",
        note: check.account
          ? `Publishes through ${check.account}.`
          : `A ${platform} account is connected.`,
      };
    case "none":
      return {
        badge: "No account",
        tone: "attention",
        note: `Nothing is connected for ${platform}: posts there go out as a test, never really published.`,
      };
    case "choose":
      return {
        badge: "Choose one",
        tone: "attention",
        note: `Several ${platform} accounts are connected and none is chosen to publish through.`,
      };
    case "expired":
      return {
        badge: "Reconnect",
        tone: "attention",
        note: `${named}'s access ran out or was taken back: reconnect it before the slot.`,
      };
    case "error":
      return {
        badge: "Needs a look",
        tone: "attention",
        note: `${named} reported a problem: check it before the slot.`,
      };
  }
}

/** Whether this server publishes the platform for real or only as a test. */
export function modeLabel(check: Pick<PublishingAccountCheck, "mode">): string {
  return check.mode === "live" ? "Live" : "Test only";
}

/** The client's own approval by link, when it asks for it. */
export function clientApprovalCheck(
  readiness: Pick<PublishingReadiness, "requireClientApproval" | "clientApprovalOwed">,
): CheckLine {
  if (!readiness.requireClientApproval) {
    return {
      badge: "Off",
      tone: "neutral",
      note: "The client doesn't approve posts by link before they are scheduled.",
    };
  }
  const owed = readiness.clientApprovalOwed;
  return owed === 0
    ? { badge: "Nothing owed", tone: "ok", note: "The client approves each post by link first." }
    : {
        badge: `${owed} waiting`,
        tone: "attention",
        note: `The client approves each post by link first: ${owed === 1 ? "1 post waits" : `${owed} posts wait`} for them.`,
      };
}

export interface PostCounts {
  label: string;
  value: number;
}

/** The posts in scope by where they stand, in the plan's order. */
export function postCounts(readiness: Pick<PublishingReadiness, "posts">): PostCounts[] {
  const { posts } = readiness;
  return [
    { label: "In review", value: posts.inReview },
    { label: "Waiting for a time", value: posts.waitingForTime },
    { label: "Scheduled", value: posts.scheduled },
    { label: "Out", value: posts.published },
  ];
}

/** "Times are in Asia/Riyadh, the client's time zone." */
export function timezoneNote(timezone: string): string {
  return `Times are in ${timezone}, the client's time zone.`;
}
