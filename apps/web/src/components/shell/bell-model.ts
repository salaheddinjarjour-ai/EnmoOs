import type { AlertDto } from "@enmo/shared";
import {
  ALERT_KIND_TONE,
  alertNeedsAction,
  type AlertTone,
} from "@/components/dashboard/alerts-model";

/*
 * The bell as plain data (UI revision R3; final review S5-1): what counts on the badge and what
 * colour it takes, which alerts have aged out, and which were dismissed in this browser. The API
 * has no dismiss (an alert stays open exactly as long as its cause), so a dismissal is this
 * browser's, kept in localStorage; an alert older than BELL_STALE_DAYS is still listed, under
 * "Older", but no longer counts. Pure, so it is unit-tested.
 */

/** Alerts older than this are listed under "Older" and don't count on the badge. */
export const BELL_STALE_DAYS = 14;
const DAY_MS = 86_400_000;

export function isStaleAlert(alert: Pick<AlertDto, "createdAt">, now: Date): boolean {
  return now.getTime() - new Date(alert.createdAt).getTime() > BELL_STALE_DAYS * DAY_MS;
}

export interface BellAlerts {
  /** Open alerts to list and, when they ask for something, to count. */
  current: AlertDto[];
  /** Open alerts older than BELL_STALE_DAYS: listed, not counted. */
  older: AlertDto[];
}

/** The API's alerts less the dismissed ones, split into current and older. */
export function bellAlerts(
  alerts: readonly AlertDto[],
  dismissed: ReadonlySet<string>,
  now: Date,
): BellAlerts {
  const kept = alerts.filter((alert) => !dismissed.has(alert.id));
  return {
    current: kept.filter((alert) => !isStaleAlert(alert, now)),
    older: kept.filter((alert) => isStaleAlert(alert, now)),
  };
}

export interface BellBadge {
  count: number;
  /** The strongest tone among what is counted; null when nothing is. */
  tone: AlertTone | null;
}

const TONE_RANK: Readonly<Record<AlertTone, number>> = { red: 3, amber: 2, green: 1 };

function strongest(tones: readonly AlertTone[]): AlertTone | null {
  return tones.reduce<AlertTone | null>(
    (best, tone) => (best === null || TONE_RANK[tone] > TONE_RANK[best] ? tone : best),
    null,
  );
}

/**
 * What the badge says: every approval waiting on the viewer (green), every client ask and declined
 * agreement (amber: a person outside is waiting), and the current alerts that ask for something.
 * Good news ("Beating its usual") and older alerts are listed but don't count, and a held post
 * that is back in approval and waiting on the viewer counts once, as the approval.
 */
export function bellBadge({
  alerts,
  approvals,
  approvalPostIds = [],
  clientAsks,
  declined,
}: {
  alerts: readonly Pick<AlertDto, "kind" | "postId">[];
  approvals: number;
  /** The posts of the approvals waiting on the viewer. */
  approvalPostIds?: readonly string[];
  clientAsks: number;
  declined: number;
}): BellBadge {
  const awaiting = new Set(approvalPostIds);
  const counted = alerts.filter(
    (alert) =>
      alertNeedsAction(alert.kind) &&
      !(alert.kind === "held" && alert.postId !== null && awaiting.has(alert.postId)),
  );
  const tones: AlertTone[] = counted.map((alert) => ALERT_KIND_TONE[alert.kind]);
  if (approvals > 0) tones.push("green");
  if (clientAsks + declined > 0) tones.push("amber");
  return { count: counted.length + approvals + clientAsks + declined, tone: strongest(tones) };
}

/* ─── dismissed alerts, this browser's ───────────────────────────────────────────────────────── */

export const DISMISSED_ALERTS_KEY = "enmo-dismissed-alerts";
/** Ids kept, oldest dropped first; the list is pruned to open alerts whenever one is added. */
export const DISMISSED_ALERTS_MAX = 200;

/** The stored list (a JSON array of alert ids); anything else reads as none. */
export function parseDismissed(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The list with `id` added, less ids the open list no longer carries (their cause is gone, so the
 * dismissal is spent), capped at DISMISSED_ALERTS_MAX.
 */
export function withDismissed(
  ids: readonly string[],
  id: string,
  open: readonly Pick<AlertDto, "id">[],
): string[] {
  const openIds = new Set(open.map((alert) => alert.id));
  const kept = ids.filter((existing) => existing !== id && openIds.has(existing));
  return [...kept, id].slice(-DISMISSED_ALERTS_MAX);
}
