import type {
  AlertDto,
  ApprovalRequestDto,
  AssetDto,
  CalendarItemDto,
  CampaignDto,
  ClientListItem,
  PublishStatus,
} from "@enmo/shared";

/*
 * Command Center's overview (UI revision R4, R6): the numbers on the tiles and one status row per
 * client, folded from reads the app already makes (clients, approvals, the calendar's next seven
 * days, the takes in flight, the open alerts). Pure, so it is unit-tested.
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
  /** Nothing waiting, failing or asking. */
  quiet: boolean;
}

export interface StatusSources {
  approvals: readonly Pick<ApprovalRequestDto, "client" | "canDecide">[];
  calendar: readonly CalendarItemDto[];
  rendering: readonly Pick<AssetDto, "client">[];
  alerts: readonly Pick<AlertDto, "kind" | "clientId">[];
  campaigns?: readonly Pick<CampaignDto, "client" | "status" | "clarifyCount">[];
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
 * One row per client, the ones that need someone first (questions, then failures, then waiting
 * approvals), then by name.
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
      };
      return { ...row, quiet: row.waiting + row.needsInput + row.failed === 0 };
    })
    .sort(
      (a, b) =>
        b.needsInput - a.needsInput ||
        b.failed - a.failed ||
        b.waiting - a.waiting ||
        a.name.localeCompare(b.name),
    );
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
