import { t } from "@/i18n";
import type { AlertDto, AlertKind } from "@enmo/shared";
import type { LiveAlert } from "@/lib/realtime";

/*
 * What the Alerts panel lists, as plain data. The API's open alerts (GET /dashboard/alerts) are
 * the record; an `alert` event refetches them, so a live alert only earns its own row while it is
 * about something the list doesn't carry (yet, or ever: a Manager step that failed before any
 * post existed). Once the list carries it, the live alert is retired (coveredLiveAlerts): when its
 * cause goes away and the list drops it, it must not come back as a live row.
 *
 * The words and colours for each kind live here, so the bell and the Alerts panel say the same
 * thing about the same alert.
 */

/** One word per kind, the same in the bell and the Alerts panel. */
export const ALERT_KIND_LABEL: Readonly<Record<AlertKind, string>> = {
  failed: t("Failed"),
  stuck: t("Stuck"),
  escalated: t("Needs your input"),
  held: t("Held"),
  budget: t("Budget"),
  token_expiring: t("Account"),
  underperforming: t("Below its usual"),
  outperforming: t("Beating its usual"),
};

/** Red for trouble, amber for something to look at or wait on, green for good news. */
export type AlertTone = "red" | "amber" | "green";

export const ALERT_KIND_TONE: Readonly<Record<AlertKind, AlertTone>> = {
  failed: "red",
  stuck: "red",
  token_expiring: "red",
  escalated: "amber",
  held: "amber",
  budget: "amber",
  underperforming: "amber",
  outperforming: "green",
};

/** Whether an alert asks a person for anything. Good news is read, not acted on. */
export function alertNeedsAction(kind: AlertKind): boolean {
  return ALERT_KIND_TONE[kind] !== "green";
}

/** Stable per alert source and entity, as AlertDto.id is on the API's side. */
function entityKey(alert: Pick<AlertDto, "entityType" | "entityId">): string | null {
  return alert.entityId ? `${alert.entityType}:${alert.entityId}` : null;
}

/** Whether the API's list carries a live alert: its entity, or a task's or post's campaign. */
function coverage(open: readonly AlertDto[]): (alert: LiveAlert) => boolean {
  const covered = new Set(open.map(entityKey).filter((key) => key !== null));
  const campaigns = new Set(open.map((alert) => alert.campaignId).filter((id) => id !== null));
  return (alert) => {
    const key = entityKey(alert);
    if (key && covered.has(key)) return true;
    // A task's or post's trouble shows on the API's row for its campaign.
    return (
      (alert.entityType === "AgentTask" || alert.entityType === "Post") &&
      alert.campaignId !== null &&
      campaigns.has(alert.campaignId)
    );
  };
}

export function liveAlertsToShow(
  live: readonly LiveAlert[],
  open: readonly AlertDto[],
  { clientId, showsBudget }: { clientId: string | undefined; showsBudget: boolean },
): LiveAlert[] {
  const covered = coverage(open);
  return live.filter((alert) => {
    if (clientId && alert.clientId !== clientId) return false;
    // The budget line carries today's budget; a task waiting on it is listed by the API.
    if (alert.kind === "budget" && showsBudget) return false;
    return !covered(alert);
  });
}

/**
 * The live alerts the API's list carries (ids): the list is their record from then on, so they are
 * retired from the session's live alerts. Kept, one would come back as its own row once the list,
 * refetched after its cause went away (a metrics read that succeeded, a week whose analysis
 * finished), stopped carrying it.
 */
export function coveredLiveAlerts(live: readonly LiveAlert[], open: readonly AlertDto[]): string[] {
  const covered = coverage(open);
  return live.filter(covered).map((alert) => alert.id);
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
  if (href.startsWith("/brief")) return t("Open thread");
  if (href.startsWith("/calendar")) return t("Open calendar");
  if (href.startsWith("/approvals")) return t("Open approvals");
  if (href.startsWith("/clients")) return t("Open client");
  if (href.startsWith("/results")) return t("Open results");
  if (href.startsWith("/lab") || href.startsWith("/vault")) return t("Open EnmoLab");
  return t("Open");
}
