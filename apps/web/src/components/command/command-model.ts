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
 * Command Center's overview (UI revision R4, R6): the numbers on the tiles and one status row per
 * client, folded from reads the app already makes (clients, approvals, the calendar's next seven
 * days, the takes in flight, the open alerts, the approved posts). Pure, so it is unit-tested.
 */

/** Jobs still ahead of their slot: what "scheduled" means on the tiles. */
const UPCOMING: ReadonlySet<PublishStatus> = new Set(["SCHEDULED", "QUEUED", "PUBLISHING"]);

export interface Upcoming {
  /** Publish jobs with a slot in the window. */
  scheduled: number;
  /** Planned posts with a target day in the window but no slot yet (the calendar's ghosts). */
  planned: number;
}

export function upcomingCounts(items: readonly CalendarItemDto[]): Upcoming {
  let scheduled = 0;
  let planned = 0;
  for (const item of items) {
    if (item.kind === "ghost") planned += 1;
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
  alerts: readonly Pick<AlertDto, "kind" | "clientId" | "postId">[];
  campaigns?: readonly Pick<CampaignDto, "client" | "status" | "clarifyCount">[];
  /** The posts with status APPROVED (GET /posts?status=APPROVED): approved, not scheduled. */
  approvedPosts?: readonly Pick<PostDto, "id" | "clientId" | "status">[];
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
  const escalated = countBy(
    sources.alerts.filter((alert) => alert.kind === "escalated"),
    (alert) => alert.clientId,
  );
  const asked = countBy(
    (sources.campaigns ?? []).filter(
      (campaign) => campaign.status === "BRIEFING" && campaign.clarifyCount > 0,
    ),
    (campaign) => campaign.client?.id,
  );
  const needsInput = (id: string) => escalated(id) + asked(id);
  const failed = countBy(
    sources.alerts.filter((alert) => alert.kind === "failed" || alert.kind === "stuck"),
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

/** Every source of the rows, each undefined while its read is still loading. */
export type PendingStatusSources = {
  [K in keyof Required<StatusSources>]: Required<StatusSources>[K] | undefined;
};

/** A query's state, as far as the Command Center needs it (TanStack's data and isError). */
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
const RESET = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export function resetLabel(resetsAt: string): string {
  return `resets ${RESET.format(new Date(resetsAt))} UTC`;
}
