import type { AlertDto } from "@enmo/shared";
import type { LiveAlert } from "@/lib/realtime";

/*
 * What the Alerts panel lists, as plain data. The API's open alerts (GET /dashboard/alerts) are
 * the record; an `alert` event refetches them, so a live alert only earns its own row while it is
 * about something the list doesn't carry (yet, or ever: a Manager step that failed before any
 * post existed).
 */

/** Stable per alert source and entity, as AlertDto.id is on the API's side. */
function entityKey(alert: Pick<AlertDto, "entityType" | "entityId">): string | null {
  return alert.entityId ? `${alert.entityType}:${alert.entityId}` : null;
}

export function liveAlertsToShow(
  live: readonly LiveAlert[],
  open: readonly AlertDto[],
  { clientId, showsBudget }: { clientId: string | undefined; showsBudget: boolean },
): LiveAlert[] {
  const covered = new Set(open.map(entityKey).filter((key) => key !== null));
  const campaigns = new Set(open.map((alert) => alert.campaignId).filter((id) => id !== null));
  return live.filter((alert) => {
    if (clientId && alert.clientId !== clientId) return false;
    // The budget line carries today's budget; a task waiting on it is listed by the API.
    if (alert.kind === "budget" && showsBudget) return false;
    const key = entityKey(alert);
    if (key && covered.has(key)) return false;
    // A task's or post's trouble shows on the API's row for its campaign.
    if (
      (alert.entityType === "AgentTask" || alert.entityType === "Post") &&
      alert.campaignId &&
      campaigns.has(alert.campaignId)
    ) {
      return false;
    }
    return true;
  });
}

/** The API's rows, less budget ones while the budget line (today's spend and waiting tasks) shows. */
export function openAlertsToShow(
  open: readonly AlertDto[],
  { showsBudget }: { showsBudget: boolean },
): AlertDto[] {
  return showsBudget ? open.filter((alert) => alert.kind !== "budget") : [...open];
}

/** The link text for an alert's way out, from the route it points at. */
export function alertActionLabel(href: string): string {
  if (href.startsWith("/brief")) return "Open thread";
  if (href.startsWith("/calendar")) return "Open calendar";
  if (href.startsWith("/approvals")) return "Open approvals";
  if (href.startsWith("/clients")) return "Open client";
  if (href.startsWith("/vault")) return "Open the Vault";
  return "Open";
}
