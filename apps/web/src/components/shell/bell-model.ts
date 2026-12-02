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

/** The API's alerts less the dismissed ones (by dismissalKey), split into current and older. */
export function bellAlerts(
  alerts: readonly AlertDto[],
  dismissed: ReadonlySet<string>,
  now: Date,
): BellAlerts {
  const kept = alerts.filter((alert) => !dismissed.has(dismissalKey(alert)));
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

/**
 * The badge's colours for its tone: a solid ground with text that keeps 4.5:1 on it in both
 * appearances (theme-contrast.test.ts reads them). Solid, so nothing scrolling under the top bar's
 * see-through ground changes it.
 */
export const BELL_BADGE_CLASS: Readonly<Record<AlertTone, string>> = {
  red: "bg-red-700 text-white",
  amber: "bg-amber-400 text-black",
  green: "bg-enmo text-on-enmo",
};

function strongest(tones: readonly AlertTone[]): AlertTone | null {
  return tones.reduce<AlertTone | null>(
    (best, tone) => (best === null || TONE_RANK[tone] > TONE_RANK[best] ? tone : best),
    null,
  );
}

/**
 * What the badge says: every approval waiting on the viewer (green), every client ask and declined
 * agreement and, for an admin, every teammate locked out (amber: a person is waiting), and the current alerts that ask for something.
 * Good news ("Beating its usual") and older alerts are listed but don't count, and a held post
 * that is back in approval and waiting on the viewer counts once, as the approval.
 */
export function bellBadge({
  alerts,
  approvals,
  approvalPostIds = [],
  clientAsks,
  declined,
  resetRequests = 0,
}: {
  alerts: readonly Pick<AlertDto, "kind" | "postId">[];
  approvals: number;
  /** The posts of the approvals waiting on the viewer. */
  approvalPostIds?: readonly string[];
  clientAsks: number;
  declined: number;
  /** Teammates who forgot their password and wait for an admin's link (admins only). */
  resetRequests?: number;
}): BellBadge {
  const awaiting = new Set(approvalPostIds);
  const counted = alerts.filter(
    (alert) =>
      alertNeedsAction(alert.kind) &&
      !(alert.kind === "held" && alert.postId !== null && awaiting.has(alert.postId)),
  );
  const tones: AlertTone[] = counted.map((alert) => ALERT_KIND_TONE[alert.kind]);
  if (approvals > 0) tones.push("green");
  if (clientAsks + declined + resetRequests > 0) tones.push("amber");
  return {
    count: counted.length + approvals + clientAsks + declined + resetRequests,
    tone: strongest(tones),
  };
}

/* ─── dismissed alerts, this browser's ───────────────────────────────────────────────────────── */

/*
 * An alert's id names its cause (a task, a post, "budget"), so the same id comes back each time
 * the cause does. A dismissal hides one occurrence: it is kept under the alert's id and createdAt,
 * and forgotten once the alert is no longer open (prunedDismissed, on every fetch). An alert that
 * comes back, even between two fetches, is shown and counted again.
 */

/** The localStorage key prefix; each signed-in person has their own list (dismissedAlertsKey). */
export const DISMISSED_ALERTS_KEY = "enmo-dismissed-alerts";
/** Dismissals kept, oldest dropped first. */
export const DISMISSED_ALERTS_MAX = 200;

/** Where `userId`'s dismissals are kept in this browser. */
export function dismissedAlertsKey(userId: string): string {
  return `${DISMISSED_ALERTS_KEY}:${userId}`;
}

/** What a dismissal of this occurrence of the alert is kept as. */
export function dismissalKey(alert: Pick<AlertDto, "id" | "createdAt">): string {
  return `${alert.id}@${alert.createdAt}`;
}

/** The stored list (a JSON array of dismissal keys); anything else reads as none. */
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
 * The list with `key` added, less dismissals of alerts the open list no longer carries (that
 * occurrence is over, so the dismissal is spent), capped at DISMISSED_ALERTS_MAX.
 */
export function withDismissed(
  keys: readonly string[],
  key: string,
  open: readonly Pick<AlertDto, "id" | "createdAt">[],
): string[] {
  const openKeys = new Set(open.map(dismissalKey));
  const kept = keys.filter((existing) => existing !== key && openKeys.has(existing));
  return [...kept, key].slice(-DISMISSED_ALERTS_MAX);
}

/**
 * The list less dismissals of alerts no longer open, for each fresh fetch of the open alerts; null
 * when every one still stands (nothing to write).
 */
export function prunedDismissed(
  keys: readonly string[],
  open: readonly Pick<AlertDto, "id" | "createdAt">[],
): string[] | null {
  const openKeys = new Set(open.map(dismissalKey));
  const kept = keys.filter((key) => openKeys.has(key));
  return kept.length === keys.length ? null : kept;
}
