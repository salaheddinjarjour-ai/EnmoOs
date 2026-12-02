import { t, tMessage, tPlural } from "@/i18n";
import type {
  ApproveScheduleResult,
  Confidence,
  Platform,
  PublishingAccountCheck,
  PublishingReadiness,
  ScheduleProposalDto,
} from "@enmo/shared";
import { PLATFORM_LABEL } from "@/i18n/shared";
import { SCHEDULE_APPROVAL_LABEL } from "@/components/clients/tabs/access-model";
import { publishMark, type PublishMarkStatus } from "@/components/post/publishing";
import { ApiError, errorMessage } from "@/lib/api";
import { CLIENT_PARAM } from "@/lib/client-param";
import { formatDayTimeIn, formatShortDay } from "./calendar-model";
import { zoneName } from "@/lib/zone-name";
import { commaList } from "@/lib/comma-list";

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

/** "p3 on Instagram, Tue 10 Nov · 18:30": one suggested time, named in a sentence or a label. */
export function timeName(proposal: When & Pick<ScheduleProposalDto, "ref" | "platform">): string {
  return t("{post} on {platform}, {time}", {
    post: proposal.ref,
    platform: PLATFORM_LABEL[proposal.platform],
    time: proposalWhen(proposal),
  });
}

/** Where the time came from, in plain words. */
export function proposalSource(
  proposal: Pick<ScheduleProposalDto, "source" | "createdBy">,
): string {
  switch (proposal.source) {
    case "publisher":
      return t("Suggested by the Publisher");
    case "optimizer":
      return t("The optimizer's best hour (the Publisher didn't pick one)");
    case "manual":
      return proposal.createdBy
        ? t("Chosen by {name}", { name: proposal.createdBy.name })
        : t("Chosen by a teammate");
  }
}

export const CONFIDENCE_LABEL: Readonly<Record<Confidence, string>> = {
  HIGH: t("High confidence"),
  MEDIUM: t("Medium confidence"),
  LOW: t("Low confidence"),
};

/** How much measured history backs the time; null for a time a person chose. */
export function confidenceLabel(proposal: Pick<ScheduleProposalDto, "confidence">): string | null {
  return proposal.confidence === null ? null : CONFIDENCE_LABEL[proposal.confidence];
}

/** "Version 1", then one more for each change. */
export function versionLabel(version: number): string {
  return t("Version {version}", { version });
}

/** What a changed time's toast is titled: which post, and the version the change made. */
export function newVersionTitle(post: string, platform: Platform, version: number): string {
  return t("{post} · {platform}: version {version}", {
    post,
    platform: PLATFORM_LABEL[platform],
    version,
  });
}

/**
 * Who decided an approved time: a person, the client's own setting (it scheduled the time at once,
 * with nobody asked), or a teammate who has since left. When the job was moved on the calendar
 * after it was approved, the time that was approved is said with it.
 */
export function decidedLine(
  proposal: Pick<ScheduleProposalDto, "decidedBy" | "decidedBySetting" | "movedFrom" | "timezone">,
): string {
  const name = proposal.decidedBy?.name;
  if (!proposal.movedFrom) {
    if (proposal.decidedBySetting)
      return t("Scheduled at once by the client's setting (it didn't ask for approval then)");
    return name ? t("Approved by {name}", { name }) : t("Approved by a former teammate");
  }
  const time = formatDayTimeIn(proposal.movedFrom, proposal.timezone);
  if (proposal.decidedBySetting)
    return t("Scheduled at once by the client's setting for {time}, moved on the calendar since", {
      time,
    });
  return name
    ? t("Approved by {name} for {time}, moved on the calendar since", { name, time })
    : t("Approved by a former teammate for {time}, moved on the calendar since", { time });
}

/** The waiting times "Approve all" may send: never one too soon (it can only be changed). */
export function approvable<T extends Pick<ScheduleProposalDto, "tooSoon">>(
  waiting: readonly T[],
  max: number,
): T[] {
  return waiting.filter((proposal) => !proposal.tooSoon).slice(0, max);
}

/** Said on a waiting time that is too soon to approve, or already passed. */
export const TOO_SOON_NOTE = t(
  "This time is too soon or has already passed: change it to a later time before it can be approved.",
);

/** The page's line under its title, as true for this client's setting. */
export function planDescription(settingOn: boolean): string {
  return settingOn
    ? t(
        "The Publisher suggests when each approved post goes out on each platform. A manager approves each time before anything is scheduled.",
      )
    : t(
        "The Publisher suggests when each approved post goes out on each platform. For this client its times are scheduled at once, without anyone approving them first.",
      );
}

/** What the "Approved" list holds, and what it doesn't. */
export const APPROVED_NOTE = t(
  "Times approved here, or scheduled at once by the client's setting. A post put on a day from the calendar shows on the calendar.",
);

/** When the answer to approving never came back: some may have gone through. */
export const APPROVE_UNANSWERED = {
  title: t("The answer didn't come back"),
  description: t(
    "Some of these times may have been approved. The list now shows where each one stands.",
  ),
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
  return { title: t("Nothing was approved"), description: errorMessage(error) };
}

/** A change of time refused after its form was gone (its row or dialog closed while it saved). */
export function changeRefusedTitle(where: string): string {
  return t("{where}: the time wasn't changed", { where });
}

/**
 * The time a person was changing left the waiting list while its form was open: someone else
 * changed or approved it, or its post changed. Their form is gone, so the page says why.
 */
export function changeGoneNote(where: string): string {
  return t(
    "The time you were changing ({where}) isn't waiting any more: someone else changed or approved it, or its post changed. The list shows where it stands now.",
    { where },
  );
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
            mark: { label: t("Time passed"), tone: "cancelled" },
            note: t("its slot has passed: the calendar shows how it went out."),
            test,
          }
        : { mark: { label: t("Scheduled"), tone: "waiting" }, note: null, test };
    case "PUBLISHED":
      return test
        ? {
            mark: { label: t("Not posted (test)"), tone: "waiting" },
            note: t("a test run: its time came and nothing was posted."),
            test,
          }
        : { mark: publishMark("PUBLISHED"), note: t("it went out."), test };
    case "FAILED":
      return {
        mark: publishMark("FAILED"),
        note: t("publishing failed: open it on the calendar to retry."),
        test,
      };
    case "CANCELLED":
      return { mark: publishMark("CANCELLED"), note: t("its publishing was called off."), test };
    case "SCHEDULED":
    case "QUEUED":
      // Still waiting to go out well after its time: publishing hasn't picked it up.
      return nowMs > Date.parse(proposal.slotStart) + LATE_AFTER_MS
        ? {
            mark: { label: t("Late"), tone: "failed" },
            note: t("it should have gone out at its time, and publishing hasn't picked it up."),
            test,
          }
        : { mark: publishMark(proposal.publishStatus), note: null, test };
    case "PUBLISHING":
      return { mark: publishMark(proposal.publishStatus), note: null, test };
  }
}

/** "Approve all 3"; "Approve" for one. */
export function approveAllLabel(count: number): string {
  return count === 1 ? t("Approve") : t("Approve all {count}", { count });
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
          ? t("Approved: scheduled for {time} ({timezone})", {
              time: proposalWhen(result.proposal),
              timezone: result.proposal.timezone,
            })
          : t("Approved: scheduled"),
      };
    case "already":
      return { tone: "info", text: t("It was already approved.") };
    case "refused":
      return {
        tone: "error",
        text: result.message ? tMessage(result.message) : t("It wasn't approved."),
      };
  }
}

/** A refusal said above the list, once its own row is gone: which time, and the server's words. */
export function refusalLine(result: ApproveScheduleResult): string {
  const message = result.message ? tMessage(result.message) : null;
  if (!result.proposal) {
    return message
      ? t("A suggested time wasn't approved: {message}", { message })
      : t("A suggested time wasn't approved: no reason was given.");
  }
  const which = {
    post: result.proposal.ref,
    platform: PLATFORM_LABEL[result.proposal.platform],
    time: proposalWhen(result.proposal),
    version: result.proposal.version,
  };
  return message
    ? t("{post} on {platform}, {time} (version {version}) wasn't approved: {message}", {
        ...which,
        message,
      })
    : t(
        "{post} on {platform}, {time} (version {version}) wasn't approved: no reason was given.",
        which,
      );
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
  const parts = [
    approved > 0
      ? tPlural(approved, { one: "{count} time approved", other: "{count} times approved" })
      : null,
    already > 0
      ? tPlural(already, { one: "1 was already approved", other: "{count} were already approved" })
      : null,
    refused > 0
      ? tPlural(refused, { one: "{count} time not approved", other: "{count} times not approved" })
      : null,
  ].filter((part): part is string => part !== null);
  const title = parts.length > 0 ? commaList(parts) : t("Nothing to approve");
  if (refused > 0) {
    return {
      tone: approved === 0 && already === 0 ? "error" : "info",
      title,
      description:
        refused === 1 ? t("The one not approved says why.") : t("Each one not approved says why."),
    };
  }
  return approved > 0
    ? {
        tone: "success",
        title,
        description: t(
          "The posts are scheduled. The checks at publishing time still decide at the slot.",
        ),
      }
    : { tone: "info", title, description: t("Nothing changed.") };
}

/* ── Changing a time ────────────────────────────────────────────────────────────────────────── */

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Why a changed time can't be sent yet; null when it can (the server has the last word). */
export function changeError(date: string, time: string): string | null {
  if (!date) return t("Pick a day.");
  if (!TIME_PATTERN.test(time)) return t("Pick a time like 18:30.");
  return null;
}

/** Whether the form still holds the suggestion's own time (nothing to change). */
export function sameTime(proposal: When, date: string, time: string): boolean {
  return proposal.localDate === date && proposal.localTime === time;
}

/* ── The checks ─────────────────────────────────────────────────────────────────────────────── */

/** Said once under the checks, so an approved time is never read as "it will go out". */
export const CHECKS_NOTE = t(
  "Approving a time doesn't skip the checks at publishing time: the post, its account and the platform's rules are checked again at the slot.",
);

/** What a viewer who can't approve times is told. */
export const READ_ONLY_NOTE = t("A manager approves publishing times; you can see the plan here.");

/**
 * The client's setting is off: new times are scheduled at once. Times suggested before it was
 * turned off still wait for a manager, and the note says so when there are any.
 */
export function settingOffNote(clientName: string, waiting = 0): string {
  const note = t(
    "{client}'s publishing times are scheduled at once: nobody approves them first. Turn on \"{setting}\" in the client's settings to review them here.",
    { client: clientName, setting: SCHEDULE_APPROVAL_LABEL },
  );
  if (waiting === 0) return note;
  return `${note} ${tPlural(waiting, {
    one: "The time below was suggested before it was turned off and still waits for a manager.",
    other:
      "The {count} times below were suggested before it was turned off and still wait for a manager.",
  })}`;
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
  const account = check.account ?? t("The {platform} account", { platform });
  switch (check.state) {
    case "ready":
      return {
        badge: t("Ready"),
        tone: "ok",
        note: check.account
          ? t("Publishes through {account}.", { account: check.account })
          : t("A {platform} account is connected.", { platform }),
      };
    case "none":
      return {
        badge: t("No account"),
        tone: "attention",
        note: t(
          "Nothing is connected for {platform}: posts there go out as a test, never really published.",
          { platform },
        ),
      };
    case "choose":
      return {
        badge: t("Choose one"),
        tone: "attention",
        note: t(
          "Several {platform} accounts are connected and none is chosen to publish through.",
          { platform },
        ),
      };
    case "expired":
      return {
        badge: t("Reconnect"),
        tone: "attention",
        note: t("{account}'s access ran out or was taken back: reconnect it before the slot.", {
          account,
        }),
      };
    case "error":
      return {
        badge: t("Needs a look"),
        tone: "attention",
        note: t("{account} reported a problem: check it before the slot.", { account }),
      };
  }
}

/** Whether this server publishes the platform for real or only as a test. */
export function modeLabel(check: Pick<PublishingAccountCheck, "mode">): string {
  return check.mode === "live" ? t("Live##mode") : t("Test only");
}

/** The client's own approval by link, when it asks for it. */
export function clientApprovalCheck(
  readiness: Pick<PublishingReadiness, "requireClientApproval" | "clientApprovalOwed">,
): CheckLine {
  if (!readiness.requireClientApproval) {
    return {
      badge: t("Off"),
      tone: "neutral",
      note: t("The client doesn't approve posts by link before they are scheduled."),
    };
  }
  const owed = readiness.clientApprovalOwed;
  return owed === 0
    ? {
        badge: t("Nothing owed"),
        tone: "ok",
        note: t("The client approves each post by link first."),
      }
    : {
        badge: t("{count} waiting", { count: owed }),
        tone: "attention",
        note: tPlural(owed, {
          one: "The client approves each post by link first: 1 post waits for them.",
          other: "The client approves each post by link first: {count} posts wait for them.",
        }),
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
    { label: t("In review"), value: posts.inReview },
    { label: t("Waiting for a time"), value: posts.waitingForTime },
    { label: t("Scheduled"), value: posts.scheduled },
    { label: t("Out"), value: posts.published },
  ];
}

/** "Times are in Asia/Riyadh, the client's time zone." */
export function timezoneNote(timezone: string): string {
  return t("Times are in {timezone}, the client's time zone.", {
    timezone: zoneName(timezone),
  });
}
