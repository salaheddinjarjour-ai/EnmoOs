import { intlLocale, t } from "@/i18n";
import type {
  AlertDto,
  ApprovalRequestDto,
  AssetDto,
  CalendarItemDto,
  CampaignDto,
  ClientListItem,
  PostDto,
  PublishStatus,
} from "@enmo/shared";

/*
 * Overview's overview (UI revision R4, R6): the numbers on the tiles, one status row per
 * client and the campaigns not on the board yet, folded from reads the app already makes (clients,
 * campaigns, approvals, the calendar's next seven days, the takes in flight, the open alerts, the
 * approved posts). Pure, so it is unit-tested.
 */

/** Jobs still ahead of their slot: what "scheduled" means on the tiles. */
const UPCOMING: ReadonlySet<PublishStatus> = new Set(["SCHEDULED", "QUEUED", "PUBLISHING"]);

export interface Upcoming {
  /** Publish jobs with a slot in the window. */
  scheduled: number;
  /**
   * Planned posts with a target day in the window but no slot yet (the calendar's ghosts), and
   * times the Publisher suggested that nobody has approved yet: neither is scheduled.
   */
  planned: number;
}

export function upcomingCounts(items: readonly CalendarItemDto[]): Upcoming {
  let scheduled = 0;
  let planned = 0;
  for (const item of items) {
    if (item.kind !== "job") planned += 1;
    else if (UPCOMING.has(item.status)) scheduled += 1;
  }
  return { scheduled, planned };
}

export interface ClientStatusRow {
  id: string;
  name: string;
  posts: number;
  /** Approval rounds waiting on the viewer. */
  waiting: number;
  scheduled: number;
  rendering: number;
  /**
   * Questions only a person can answer: escalated tasks, and briefs where the Manager asked its
   * one question and is still waiting for the answer.
   */
  needsInput: number;
  /** Failed or stuck tasks and publish jobs, and briefs or plans the Manager failed on. */
  failed: number;
  /** Posts taken off the schedule (held alerts): waiting for the client, or sent back. */
  held: number;
  /**
   * Approved posts nobody has put on a day yet (status APPROVED: approved, nothing scheduled), less
   * the held ones: a post held for its client is counted once, as held.
   */
  unscheduled: number;
  /** Nothing waiting, failing, held, unscheduled or asking. */
  quiet: boolean;
}

export interface StatusSources {
  approvals: readonly Pick<ApprovalRequestDto, "client" | "canDecide">[];
  calendar: readonly CalendarItemDto[];
  rendering: readonly Pick<AssetDto, "client">[];
  alerts: readonly StatusAlert[];
  campaigns?: readonly Pick<CampaignDto, "id" | "client" | "status" | "clarifyCount">[];
  /** The posts with status APPROVED (GET /posts?status=APPROVED): approved, not scheduled. */
  approvedPosts?: readonly Pick<PostDto, "id" | "clientId" | "status">[];
}

type StatusAlert = Pick<AlertDto, "kind" | "entityType" | "clientId" | "campaignId" | "postId">;

/**
 * A Manager step (intake, plan) that failed on a campaign (GET /dashboard/alerts' Campaign alerts):
 * escalated or failed, it is a brief or a plan that didn't happen, so it counts as a failure.
 */
function isFailedStep(alert: StatusAlert): boolean {
  return alert.entityType === "Campaign" && (alert.kind === "escalated" || alert.kind === "failed");
}

/** The campaigns a Manager step failed on. */
function failedStepCampaigns(alerts: readonly StatusAlert[]): Set<string> {
  return new Set(
    alerts.filter(isFailedStep).flatMap((alert) => (alert.campaignId ? [alert.campaignId] : [])),
  );
}

function countBy<T>(items: readonly T[], key: (item: T) => string | null | undefined) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const id = key(item);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return (id: string) => counts.get(id) ?? 0;
}

/**
 * One row per client, the ones that need someone first (questions, then failures, then held and
 * unscheduled posts, then waiting approvals), then by name.
 */
export function clientStatusRows(
  clients: readonly Pick<ClientListItem, "id" | "name" | "counts">[],
  sources: StatusSources,
): ClientStatusRow[] {
  const waiting = countBy(
    sources.approvals.filter((request) => request.canDecide),
    (request) => request.client.id,
  );
  const scheduled = countBy(
    sources.calendar.filter((item) => item.kind === "job" && UPCOMING.has(item.status)),
    (item) => item.clientId,
  );
  const rendering = countBy(sources.rendering, (take) => take.client.id);
  const failedSteps = failedStepCampaigns(sources.alerts);
  const escalated = countBy(
    sources.alerts.filter((alert) => alert.kind === "escalated" && !isFailedStep(alert)),
    (alert) => alert.clientId,
  );
  // A brief whose next turn failed isn't waiting on the answer: it counts once, as failed.
  const asked = countBy(
    (sources.campaigns ?? []).filter(
      (campaign) =>
        campaign.status === "BRIEFING" &&
        campaign.clarifyCount > 0 &&
        !failedSteps.has(campaign.id),
    ),
    (campaign) => campaign.client?.id,
  );
  const needsInput = (id: string) => escalated(id) + asked(id);
  const failed = countBy(
    sources.alerts.filter(
      (alert) => alert.kind === "failed" || alert.kind === "stuck" || isFailedStep(alert),
    ),
    (alert) => alert.clientId,
  );
  const heldAlerts = sources.alerts.filter((alert) => alert.kind === "held");
  const held = countBy(heldAlerts, (alert) => alert.clientId);
  const heldPosts = new Set(heldAlerts.map((alert) => alert.postId));
  const unscheduled = countBy(
    (sources.approvedPosts ?? []).filter(
      (post) => post.status === "APPROVED" && !heldPosts.has(post.id),
    ),
    (post) => post.clientId,
  );

  return clients
    .map((client): ClientStatusRow => {
      const row = {
        id: client.id,
        name: client.name,
        posts: client.counts.posts,
        waiting: waiting(client.id),
        scheduled: scheduled(client.id),
        rendering: rendering(client.id),
        needsInput: needsInput(client.id),
        failed: failed(client.id),
        held: held(client.id),
        unscheduled: unscheduled(client.id),
      };
      return {
        ...row,
        quiet: row.waiting + row.needsInput + row.failed + row.held + row.unscheduled === 0,
      };
    })
    .sort(
      (a, b) =>
        b.needsInput - a.needsInput ||
        b.failed - a.failed ||
        b.held + b.unscheduled - (a.held + a.unscheduled) ||
        b.waiting - a.waiting ||
        a.name.localeCompare(b.name),
    );
}

/* ─── campaigns ─────────────────────────────────────────────────────────────────────────────── */

/**
 * The campaigns Overview counts: not archived, of an active client or with no client named
 * yet. The board shows the posts of those past planning; campaignsBeforeBoard lists the rest, so
 * the count and what is shown agree.
 */
export function campaignsInFlight<T extends Pick<CampaignDto, "status" | "client">>(
  campaigns: readonly T[],
  activeClientIds: ReadonlySet<string>,
): T[] {
  return campaigns.filter(
    (campaign) =>
      campaign.status !== "ARCHIVED" &&
      (!campaign.client || activeClientIds.has(campaign.client.id)),
  );
}

/** A campaign has no posts until its plan is approved: these are never on the board. */
const BEFORE_BOARD: ReadonlySet<CampaignDto["status"]> = new Set(["BRIEFING", "PLANNING"]);

export interface BeforeBoardRow {
  id: string;
  name: string;
  client: CampaignDto["client"];
  /** Where it stands, in a word or three. */
  label: string;
  /** red: the Manager failed on it; green: a plan to approve; amber: a question; null: underway. */
  tone: "red" | "amber" | "green" | null;
}

type BeforeBoardCampaign = Pick<
  CampaignDto,
  "id" | "name" | "client" | "status" | "clarifyCount" | "latestGraph" | "updatedAt"
>;

function standing(
  campaign: BeforeBoardCampaign,
  failed: boolean,
): Pick<BeforeBoardRow, "label" | "tone"> {
  const briefing = campaign.status === "BRIEFING";
  if (failed) return { label: briefing ? t("Brief failed") : t("Plan failed"), tone: "red" };
  if (!briefing && campaign.latestGraph?.status === "PROPOSED") {
    return { label: t("Plan to approve"), tone: "green" };
  }
  if (briefing && campaign.clarifyCount > 0) return { label: t("Question for you"), tone: "amber" };
  return { label: briefing ? t("Briefing") : t("Planning"), tone: null };
}

/** Failures first, then a plan to approve, then a question, then the rest. */
const TONE_RANK = { red: 0, green: 1, amber: 2 } as const;
const rank = (tone: BeforeBoardRow["tone"]) => (tone === null ? 3 : TONE_RANK[tone]);

/**
 * The campaigns in briefing or planning, which the board can't show, newest first within each
 * standing: the Manager failed on the brief or the plan (its Campaign alert), a plan waits for
 * approval, the Manager asked its question, or it is still at it.
 */
export function campaignsBeforeBoard(
  campaigns: readonly BeforeBoardCampaign[],
  alerts: readonly StatusAlert[],
): BeforeBoardRow[] {
  const failedSteps = failedStepCampaigns(alerts);
  return campaigns
    .filter((campaign) => BEFORE_BOARD.has(campaign.status))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((campaign) => ({
      id: campaign.id,
      name: campaign.name,
      client: campaign.client,
      ...standing(campaign, failedSteps.has(campaign.id)),
    }))
    .sort((a, b) => rank(a.tone) - rank(b.tone));
}

/** Every source of the rows, each undefined while its read is still loading. */
export type PendingStatusSources = {
  [K in keyof Required<StatusSources>]: Required<StatusSources>[K] | undefined;
};

/** A query's state, as far as Overview needs it (TanStack's data and isError). */
type Read<T> = { data?: T | undefined; isError: boolean };

/**
 * A read that failed with nothing loaded. A failed background refetch keeps its last data, which
 * stays on screen rather than giving way to an error.
 */
export function readFailed(read: Read<unknown>): boolean {
  return read.isError && read.data === undefined;
}

/** A source for settledStatusRows: its data, empty once its read has failed with none, else undefined. */
export function settledRead<T>(read: Read<T[]>): T[] | undefined {
  return read.data ?? (read.isError ? [] : undefined);
}

/**
 * The rows once the clients and every source have been read (the caller passes a failed read as
 * empty, settledRead), else null. Rows drawn before then would gain pills and change places as each read
 * landed, moving the whole list under the reader.
 */
export function settledStatusRows(
  clients: Parameters<typeof clientStatusRows>[0] | undefined,
  sources: PendingStatusSources,
): ClientStatusRow[] | null {
  const { approvals, calendar, rendering, alerts, campaigns, approvedPosts } = sources;
  if (!clients || !approvals || !calendar || !rendering || !alerts || !campaigns || !approvedPosts)
    return null;
  return clientStatusRows(clients, {
    approvals,
    calendar,
    rendering,
    alerts,
    campaigns,
    approvedPosts,
  });
}

/** "Resets at 03:00 UTC" style time for the budget tile. */
const RESET = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

export function resetLabel(resetsAt: string): string {
  return t("resets {time} UTC", { time: RESET.format(new Date(resetsAt)) });
}
