import type { AccountStatus } from "@enmo/db";
import { OAuthError, type OAuthTokens } from "@enmo/providers";
import {
  missingPublishScopes,
  PLATFORM_LABEL,
  TIKTOK_TOKEN_RULES,
  tiktokTokenDueForRefresh,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { DAY_MS } from "../lib/clock";
import { TokenCryptoError } from "../lib/crypto";
import { EventBatch } from "../orchestrator/events";
import { accountAlert } from "./context";
import { TOKEN_EXPIRY_WARNING_MS } from "./tokens";

/*
 * tick.tokens' TikTok part (DESIGN §F "TikTok OAuth"), called from jobs/processors/tick-tokens.ts
 * next to the Meta check.
 *
 * TikTok access tokens last 24 hours and refresh tokens 365 days (TIKTOK_TOKEN_RULES): each ACTIVE
 * TikTok account whose access token is due (tiktokTokenDueForRefresh: within 2 hours of expiry, or
 * past it while the refresh token still holds) is refreshed through deps.oauth.tiktok.refresh and
 * its new tokens stored encrypted. A refresh token that lapsed, that TikTok refuses, or that is
 * missing once the access token lapsed marks the account EXPIRED (ERROR when the tokens no longer
 * decrypt) with a `token_expiring` alert. A refresh token about to lapse, or a token without the
 * publishing scopes, gets the alert on its refresh (about once a day) while the account stays
 * ACTIVE. TikTok out of reach leaves the account for the next tick; without a TikTok app
 * configured nothing is refreshed.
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
      "TikTok token refresh failed; trying again next tick",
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
  deps: Deps,
  account: DueAccount,
  tokens: OAuthTokens,
  now: Date,
): Promise<boolean> {
  const { count } = await deps.prisma.socialAccount.updateMany({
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
  deps: Deps,
  account: DueAccount,
  status: AccountStatus,
  now: Date,
): Promise<boolean> {
  const { count } = await deps.prisma.socialAccount.updateMany({
    where: { id: account.id, status: "ACTIVE", accessTokenEnc: account.accessTokenEnc },
    data: { status, lastCheckedAt: now },
  });
  return count > 0;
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
    select: {
      id: true,
      clientId: true,
      handle: true,
      accessTokenEnc: true,
      refreshTokenEnc: true,
      tokenExpiresAt: true,
      refreshExpiresAt: true,
      scopes: true,
    },
    orderBy: { id: "asc" },
  });
  const due = candidates.filter((account) => tiktokTokenDueForRefresh(account.tokenExpiresAt, now));

  for (const [index, account] of due.entries()) {
    const verdict = await assess(deps, account, now);
    if (verdict.kind === "unconfigured") {
      report.skipped += due.length - index;
      break;
    }
    if (verdict.kind === "waiting") continue;
    if (verdict.kind === "skipped") {
      report.skipped += 1;
      continue;
    }
    const events = new EventBatch();
    const label = labelOf(account);
    if (verdict.kind === "deactivated") {
      if (!(await deactivate(deps, account, verdict.status, now))) continue;
      report.deactivated += 1;
      accountAlert(
        events,
        account,
        `${label} is ${verdict.status.toLowerCase()}: ${verdict.reason}. Reconnect it; nothing can publish through it until then.`,
      );
    } else {
      if (!(await storeRefreshed(deps, account, verdict.tokens, now))) continue;
      report.refreshed += 1;
      const warning = warningFor(verdict.tokens, account, now);
      if (warning) {
        report.warned += 1;
        accountAlert(events, account, `${label}: ${warning}.`);
      }
    }
    await events.publish(deps);
  }
  return report;
}
