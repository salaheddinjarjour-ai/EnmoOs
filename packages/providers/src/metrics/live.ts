import { SCORE_AGE_HOURS } from "@enmo/shared";
import type { DecryptedAccount } from "../publish/types";
import { MetricsError } from "./errors";
import type { AccountHistory, AccountHistoryRequest } from "./types";

/*
 * What the live metrics providers (MetaMetrics, TikTokMetrics) share: turning a platform's counts
 * into NormalizedMetrics fields, and the account-history window and mean behind a
 * platform_history baseline.
 */

/** The most media an account-history read measures (newest first). */
export const HISTORY_MEDIA_MAX = 25;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * A count as a platform reported it: a non-negative integer, or null when it reported nothing
 * usable (missing, not a number). Numeric strings count too; some Graph edges send them.
 */
export function countOf(value: unknown): number | null {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^\d+(\.\d+)?$/.test(value)
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : null;
}

export interface HistoryWindow {
  since: Date;
  until: Date;
}

/**
 * The media an account's history baseline is taken from: posted in the trailing `windowDays`
 * before `until`, and at least SCORE_AGE_HOURS before it, so every sample has had as long to
 * gather engagement as a scored variant has. Null when the window is too short to hold any.
 */
export function historyWindow(
  request: Pick<AccountHistoryRequest, "windowDays" | "until">,
): HistoryWindow | null {
  const end = request.until.getTime();
  const since = end - request.windowDays * DAY_MS;
  const until = end - SCORE_AGE_HOURS * HOUR_MS;
  return until > since ? { since: new Date(since), until: new Date(until) } : null;
}

export function inWindow(at: Date, window: HistoryWindow): boolean {
  const time = at.getTime();
  return time >= window.since.getTime() && time <= window.until.getTime();
}

/** The account's mean engagement rate over the media measured; null for none. */
export function historyOf(rates: readonly number[], windowDays: number): AccountHistory | null {
  if (rates.length === 0) return null;
  const mean = rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
  return { engagementRate: mean, sampleSize: rates.length, windowDays };
}

/** The account a live read goes through; reading without one is a caller's mistake. */
export function accountOf(
  account: DecryptedAccount | null,
  platformName: string,
): DecryptedAccount {
  if (!account) {
    throw new MetricsError(
      "NOT_CONFIGURED",
      `Reading ${platformName} metrics needs the account the post went out through`,
    );
  }
  return account;
}
