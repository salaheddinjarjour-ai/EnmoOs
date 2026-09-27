import type { AccountStatus, DbTransaction } from "@enmo/db";
import { OAuthError, type OAuthTokens } from "@enmo/providers";
import {
  missingPublishScopes,
  PLATFORM_LABEL,
  TIKTOK_TOKEN_RULES,
  tiktokTokenDueForRefresh,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { DAY_MS, MINUTE_MS } from "../lib/clock";
import { TokenCryptoError } from "../lib/crypto";
import { EventBatch } from "../orchestrator/events";
import { accountAlert } from "./context";
import { TOKEN_EXPIRY_WARNING_MS } from "./tokens";

/*
 * TikTok token renewal (DESIGN §F "TikTok OAuth"): tick.tokens' TikTok part, called from
 * jobs/processors/tick-tokens.ts next to the Meta check, and the on-demand renewal the publish
 * service asks for before a TikTok job goes out and when TikTok refuses a token.
 *
 * TikTok access tokens last 24 hours and refresh tokens 365 days (TIKTOK_TOKEN_RULES): each ACTIVE
 * TikTok account whose access token is due (tiktokTokenDueForRefresh: within 2 hours of expiry, or
 * past it while the refresh token still holds) is refreshed through deps.oauth.tiktok.refresh and
 * its new tokens stored encrypted. A refresh token that lapsed, that TikTok refuses, or that is
 * missing once the access token lapsed marks the account EXPIRED (ERROR when the tokens no longer
 * decrypt) with a `token_expiring` alert: nothing else does, so an access token that merely lapsed
 * (a missed tick, TikTok briefly out of reach) never costs the account. A refresh token about to
 * lapse, or a token without the publishing scopes, gets the alert on its refresh (about once a
 * day) while the account stays ACTIVE. TikTok out of reach leaves the account for the next try;
 * without a TikTok app configured nothing is refreshed.
 *
 * Renewals of one account are serialised (an advisory lock held across the refresh): TikTok may
 * rotate the refresh token, so a second refresh sent with the old one would be refused, and would
 * wrongly expire the account. Each renewal re-reads the account under the lock.
 */

export interface TikTokTokenReport {
  /** Accounts whose tokens were refreshed. */
  refreshed: number;
  /** Accounts that left ACTIVE. */
  deactivated: number;
  /** ACTIVE accounts that got a warning. */
  warned: number;
  /** Accounts left for the next tick (TikTok unreachable). */
  skipped: number;
}

/**
 * What an on-demand renewal made of the account:
 * - untouched: not due (or, forced, nothing to renew it with: no refresh token while the access
 *   token still holds), or no longer an ACTIVE TikTok account
 * - refreshed: new tokens are stored
 * - deactivated: the account left ACTIVE (EXPIRED or ERROR) with its alert
 * - unreachable: TikTok couldn't be asked (or no app is configured); the account is as it was
 */
export type TikTokRenewal = "untouched" | "refreshed" | "deactivated" | "unreachable";

const DUE_ACCOUNT_SELECT = {
  id: true,
  clientId: true,
  handle: true,
  accessTokenEnc: true,
  refreshTokenEnc: true,
  tokenExpiresAt: true,
  refreshExpiresAt: true,
  scopes: true,
} as const;

interface DueAccount {
  id: string;
  clientId: string;
  handle: string;
  accessTokenEnc: string;
  refreshTokenEnc: string | null;
  tokenExpiresAt: Date | null;
  refreshExpiresAt: Date | null;
  scopes: string[];
}

/** What becomes of a due account. */
type Verdict =
  | { kind: "refreshed"; tokens: OAuthTokens }
  | { kind: "deactivated"; status: AccountStatus; reason: string }
  /** Nothing to do yet: no refresh token, but the access token still holds. */
  | { kind: "waiting" }
  /** TikTok couldn't be asked; the next tick tries again. */
  | { kind: "skipped" }
  /** No TikTok app is configured: nothing can be refreshed at all. */
  | { kind: "unconfigured" };

/** How one renewal ended, for the tick's report and the on-demand caller. */
type Settlement =
  | { kind: "untouched" }
  | { kind: "refreshed"; warned: boolean }
  | { kind: "deactivated" }
  | { kind: "skipped" }
  | { kind: "unconfigured" };

/**
 * A renewal holds its lock (and a connection) across one refresh, answered within the TikTok
 * client's own timeout, and may first wait for one other renewal of the account.
 */
const RENEWAL_TX_TIMEOUT_MS = 2 * MINUTE_MS;

function lapsed(at: Date | null, now: Date): boolean {
  return at !== null && at.getTime() <= now.getTime();
}

function labelOf(account: Pick<DueAccount, "handle">): string {
  const handle = account.handle.startsWith("@") ? account.handle : `@${account.handle}`;
  return `${PLATFORM_LABEL.TIKTOK} account ${handle}`;
}

async function assess(deps: Deps, account: DueAccount, now: Date): Promise<Verdict> {
  let refreshToken: string | null;
  try {
    deps.tokenCipher.decrypt(account.accessTokenEnc);
    refreshToken =
      account.refreshTokenEnc === null ? null : deps.tokenCipher.decrypt(account.refreshTokenEnc);
  } catch (error) {
    if (!(error instanceof TokenCryptoError)) throw error;
    return {
      kind: "deactivated",
      status: "ERROR",
      reason: "its tokens can't be decrypted with the current key",
    };
  }
  if (refreshToken === null) {
    return lapsed(account.tokenExpiresAt, now)
      ? {
          kind: "deactivated",
          status: "EXPIRED",
          reason: "its access token expired and it has no refresh token",
        }
      : { kind: "waiting" };
  }
  const { refreshExpiresAt } = account;
  if (refreshExpiresAt && lapsed(refreshExpiresAt, now)) {
    return {
      kind: "deactivated",
      status: "EXPIRED",
      reason: `its refresh token expired on ${refreshExpiresAt.toISOString().slice(0, 10)}`,
    };
  }
  const refresh = deps.oauth.tiktok.refresh?.bind(deps.oauth.tiktok);
  if (!refresh) return { kind: "unconfigured" };
  try {
    return { kind: "refreshed", tokens: await refresh(refreshToken) };
  } catch (error) {
    if (error instanceof OAuthError && error.code === "NOT_CONFIGURED") {
      return { kind: "unconfigured" };
    }
    if (error instanceof OAuthError && error.code === "DENIED") {
      return {
        kind: "deactivated",
        status: "EXPIRED",
        reason: "TikTok refused to refresh its token (the creator may have removed the app)",
      };
    }
    deps.logger.warn(
      { err: error, socialAccountId: account.id },
      "TikTok token refresh failed; trying again later",
    );
    return { kind: "skipped" };
  }
}

/** What an account whose tokens were just refreshed should hear about, if anything. */
function warningFor(tokens: OAuthTokens, previous: DueAccount, now: Date): string | null {
  const scopes = tokens.scopes.length > 0 ? tokens.scopes : previous.scopes;
  const missing = scopes.length > 0 ? missingPublishScopes("TIKTOK", scopes) : [];
  if (missing.length > 0) return `its token lacks ${missing.join(", ")}; reconnect it`;
  const at = tokens.refreshExpiresAt ?? previous.refreshExpiresAt;
  if (at && at.getTime() - now.getTime() <= TOKEN_EXPIRY_WARNING_MS) {
    const days = Math.max(1, Math.round((at.getTime() - now.getTime()) / DAY_MS));
    return `its sign-in runs out in ${days === 1 ? "1 day" : `${days} days`} (TikTok refresh tokens last ${TIKTOK_TOKEN_RULES.refreshTokenTtlSec / (DAY_MS / 1_000)} days); reconnect it before then`;
  }
  return null;
}

/** Stores refreshed tokens, unless a reconnect wrote others meanwhile. Whether it stored them. */
async function storeRefreshed(
  tx: DbTransaction,
  deps: Deps,
  account: DueAccount,
  tokens: OAuthTokens,
  now: Date,
): Promise<boolean> {
  const { count } = await tx.socialAccount.updateMany({
    where: {
      id: account.id,
      status: "ACTIVE",
      accessTokenEnc: account.accessTokenEnc,
      refreshTokenEnc: account.refreshTokenEnc,
    },
    data: {
      accessTokenEnc: deps.tokenCipher.encrypt(tokens.accessToken),
      // TikTok may hand back the same refresh token, or none: the stored one then still holds.
      ...(tokens.refreshToken === null
        ? {}
        : { refreshTokenEnc: deps.tokenCipher.encrypt(tokens.refreshToken) }),
      tokenExpiresAt: tokens.expiresAt,
      ...(tokens.refreshExpiresAt === null ? {} : { refreshExpiresAt: tokens.refreshExpiresAt }),
      ...(tokens.scopes.length > 0 ? { scopes: tokens.scopes } : {}),
      lastCheckedAt: now,
    },
  });
  return count > 0;
}

/** Marks the account, unless a reconnect gave it new tokens meanwhile. Whether it did. */
async function deactivate(
  tx: DbTransaction,
  account: DueAccount,
  status: AccountStatus,
  now: Date,
): Promise<boolean> {
  const { count } = await tx.socialAccount.updateMany({
    where: {
      id: account.id,
      status: "ACTIVE",
      accessTokenEnc: account.accessTokenEnc,
      refreshTokenEnc: account.refreshTokenEnc,
    },
    data: { status, lastCheckedAt: now },
  });
  return count > 0;
}

/**
 * One renewal of the account, under its lock: re-read (still an ACTIVE TikTok account, and still
 * `due` now that any renewal before this one has stored its tokens), then refresh and store what
 * came of it. The alerts go out once it committed.
 */
async function renewLocked(
  deps: Deps,
  accountId: string,
  due: (account: DueAccount, now: Date) => boolean,
): Promise<Settlement> {
  const events = new EventBatch();
  const settlement = await deps.prisma.$transaction(
    async (tx): Promise<Settlement> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`tiktok-token:${accountId}`}))`;
      const account = await tx.socialAccount.findFirst({
        where: { id: accountId, platform: "TIKTOK", status: "ACTIVE" },
        select: DUE_ACCOUNT_SELECT,
      });
      const now = deps.clock.now();
      if (!account || !due(account, now)) return { kind: "untouched" };
      const verdict = await assess(deps, account, now);
      const label = labelOf(account);
      switch (verdict.kind) {
        case "waiting":
          return { kind: "untouched" };
        case "skipped":
        case "unconfigured":
          return { kind: verdict.kind };
        case "deactivated":
          if (!(await deactivate(tx, account, verdict.status, now))) return { kind: "untouched" };
          accountAlert(
            events,
            account,
            `${label} is ${verdict.status.toLowerCase()}: ${verdict.reason}. Reconnect it; nothing can publish through it until then.`,
          );
          return { kind: "deactivated" };
        case "refreshed": {
          if (!(await storeRefreshed(tx, deps, account, verdict.tokens, now))) {
            return { kind: "untouched" };
          }
          const warning = warningFor(verdict.tokens, account, now);
          if (warning) accountAlert(events, account, `${label}: ${warning}.`);
          return { kind: "refreshed", warned: warning !== null };
        }
      }
    },
    { timeout: RENEWAL_TX_TIMEOUT_MS },
  );
  await events.publish(deps);
  return settlement;
}

function isDue(account: DueAccount, now: Date): boolean {
  return tiktokTokenDueForRefresh(account.tokenExpiresAt, now);
}

/** tick.tokens' TikTok part: refreshes the tokens that are due. */
export async function refreshTikTokTokens(deps: Deps): Promise<TikTokTokenReport> {
  const report: TikTokTokenReport = { refreshed: 0, deactivated: 0, warned: 0, skipped: 0 };
  const now = deps.clock.now();
  const candidates = await deps.prisma.socialAccount.findMany({
    where: {
      platform: "TIKTOK",
      status: "ACTIVE",
      tokenExpiresAt: {
        lte: new Date(now.getTime() + TIKTOK_TOKEN_RULES.refreshWithinSec * 1_000),
      },
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });

  for (const [index, { id }] of candidates.entries()) {
    const settled = await renewLocked(deps, id, isDue);
    switch (settled.kind) {
      case "unconfigured":
        report.skipped += candidates.length - index;
        return report;
      case "skipped":
        report.skipped += 1;
        break;
      case "deactivated":
        report.deactivated += 1;
        break;
      case "refreshed":
        report.refreshed += 1;
        if (settled.warned) report.warned += 1;
        break;
      case "untouched":
        break;
    }
  }
  return report;
}

/**
 * Renews one TikTok account's tokens now, for the publish service: `force: false` only when the
 * access token is due (within 2 hours of expiry, or lapsed), before a job goes out through it;
 * `force: true` whatever its expiry, once TikTok refused the access token. Only a refresh TikTok
 * refuses, or a refresh token that lapsed, leaves the account EXPIRED.
 */
export async function renewTikTokToken(
  deps: Deps,
  accountId: string,
  { force }: { force: boolean },
): Promise<TikTokRenewal> {
  const settled = await renewLocked(deps, accountId, (account, now) =>
    force ? true : isDue(account, now),
  );
  switch (settled.kind) {
    case "refreshed":
    case "deactivated":
    case "untouched":
      return settled.kind;
    case "skipped":
    case "unconfigured":
      return "unreachable";
  }
}
