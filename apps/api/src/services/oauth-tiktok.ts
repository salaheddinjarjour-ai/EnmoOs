import type { DbTransaction, Prisma } from "@enmo/db";
import { OAuthError, type OAuthAccount } from "@enmo/providers";
import {
  AUDIT_ACTIONS,
  can,
  type OAuthCallbackQuery,
  type OAuthResultQuery,
  type OAuthStartResponse,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { AppError, conflict } from "../lib/errors";
import { auditChange, AUDITED_ENTITY, isPrismaError, requireEditableClient } from "./clients";
import { oauthResultUrl, type OAuthCallbackResult, type OAuthSessionUser } from "./oauth";
import { beginOAuthFlow, takeOAuthState, type StoredOAuthState } from "./oauth-state";
import { lockClientAccounts, settlePrimary, statusFromExpiry } from "./social-accounts";

/*
 * Connecting a TikTok account over OAuth (DESIGN §E "OAuth", §F "TikTok"), behind
 * routes/oauth-tiktok.ts:
 *   startTikTokOAuth      mints the state and PKCE pair (oauth-state.ts, bound to the admin's
 *                         session and the client) and returns deps.oauth.tiktok's consent URL
 *   completeTikTokOAuth   checks the state against that session (one use only), then
 *   connectTikTokAccount  exchanges the code with the PKCE verifier, reads the creator's profile
 *                         and stores them as the client's TikTok SocialAccount (TikTok's consent
 *                         is for one creator, so there is no pick list) with its access and
 *                         refresh tokens encrypted; a creator another client has is refused
 * Every outcome of the callback is a redirect back to the client's accounts tab. Codes, states and
 * tokens never reach a log line, a message or the redirect.
 */

const MESSAGES = {
  missingState: "The TikTok sign-in didn't come back with our state; start the connection again.",
  staleState:
    "This TikTok sign-in expired or was already used; start the connection again from the client's accounts tab.",
  wrongSession:
    "Finish connecting in the same signed-in browser session that started it: sign in and start the connection again.",
  notAllowed: "You no longer have permission to connect social accounts.",
  declined: "The TikTok sign-in was cancelled, so nothing was connected.",
  noCode: "TikTok didn't send a sign-in code back; start the connection again.",
  denied: "TikTok refused the sign-in (it may have expired or been used already); start again.",
  apiError: "TikTok didn't answer as expected; try connecting again in a minute.",
  noAccount: "TikTok didn't say which account signed in; start the connection again.",
  race: "This TikTok account was connected to another client meanwhile; reload and try again.",
  notConfigured:
    "Connecting TikTok accounts isn't set up on this server yet (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET).",
  unexpected: "Something went wrong while connecting the TikTok account; try again.",
} as const;

const MESSAGE_MAX = 500;

function result(
  deps: Deps,
  clientId: string | null,
  outcome: Omit<OAuthResultQuery, "oauth">,
): OAuthCallbackResult {
  const message =
    outcome.message === undefined || outcome.message.length <= MESSAGE_MAX
      ? outcome.message
      : `${outcome.message.slice(0, MESSAGE_MAX - 1)}…`;
  return {
    redirectTo: oauthResultUrl(deps, clientId, {
      oauth: "tiktok",
      ...outcome,
      ...(message === undefined ? {} : { message }),
    }),
  };
}

function failed(deps: Deps, clientId: string | null, message: string): OAuthCallbackResult {
  return result(deps, clientId, { outcome: "error", message });
}

/** GET /oauth/tiktok/start?clientId. NOT_FOUND for an unknown client, CONFLICT for an archived one. */
export async function startTikTokOAuth(
  deps: Deps,
  user: OAuthSessionUser,
  clientId: string,
): Promise<OAuthStartResponse> {
  await requireEditableClient(deps.prisma, clientId);
  const binding = { sessionId: user.sessionId, userId: user.id, clientId };
  try {
    const authorizeUrl = await beginOAuthFlow(deps, "tiktok", binding, (state, pkce) =>
      deps.oauth.tiktok.authorizeUrl(state, pkce),
    );
    return { authorizeUrl };
  } catch (error) {
    if (error instanceof OAuthError && error.code === "NOT_CONFIGURED") {
      throw new AppError("UNAVAILABLE", MESSAGES.notConfigured);
    }
    throw error;
  }
}

/** What TikTok's error redirect (the admin declined, or the consent failed) means for people. */
function declinedMessage(query: OAuthCallbackQuery): string {
  if (query.error === "access_denied") return MESSAGES.declined;
  const detail = query.error_description?.trim() || query.error;
  return `The TikTok sign-in failed: ${detail ?? "no reason given"}.`;
}

/**
 * GET /oauth/tiktok/callback, public (TikTok redirects the browser here) but state-verified:
 * `caller` is the session the browser still carries, or null. Never throws for a bad state or a
 * declined consent: every outcome is a redirect with a message a person can read.
 */
export async function completeTikTokOAuth(
  deps: Deps,
  query: OAuthCallbackQuery,
  caller: OAuthSessionUser | null,
): Promise<OAuthCallbackResult> {
  if (!query.state) return failed(deps, null, MESSAGES.missingState);
  let stored: StoredOAuthState | null;
  try {
    stored = await takeOAuthState(deps, "tiktok", query.state);
  } catch (error) {
    deps.logger.error({ err: error }, "TikTok OAuth: the state store is unavailable");
    return failed(deps, null, MESSAGES.unexpected);
  }
  if (!stored) return failed(deps, null, MESSAGES.staleState);
  // A state from another browser or session proves nothing about who is signed in here.
  if (!caller || caller.sessionId !== stored.sessionId || caller.id !== stored.userId) {
    return failed(deps, null, MESSAGES.wrongSession);
  }
  const { clientId } = stored;
  if (!can(caller.role, "socialAccounts.manage")) {
    return failed(deps, clientId, MESSAGES.notAllowed);
  }
  if (query.error) return failed(deps, clientId, declinedMessage(query));
  if (!query.code) return failed(deps, clientId, MESSAGES.noCode);

  try {
    const connected = await connectTikTokAccount(deps, caller, stored, query.code);
    return result(deps, clientId, { outcome: "connected", connected });
  } catch (error) {
    if (error instanceof AppError) return failed(deps, clientId, error.message);
    if (error instanceof OAuthError && error.code === "NOT_CONFIGURED") {
      return failed(deps, clientId, MESSAGES.notConfigured);
    }
    deps.logger.error({ err: error, clientId }, "TikTok OAuth: connecting the account failed");
    return failed(deps, clientId, MESSAGES.unexpected);
  }
}

/**
 * Code (+ the PKCE verifier) → tokens → the creator's account, stored as the client's TikTok
 * SocialAccount (upserted on platform + open_id, tokens encrypted with deps.tokenCipher, audited,
 * made the client's publishing account when it is its only TikTok account). Returns how many
 * accounts were connected. Throws AppError for a failure people can act on.
 */
export async function connectTikTokAccount(
  deps: Deps,
  caller: OAuthSessionUser,
  stored: StoredOAuthState,
  code: string,
): Promise<number> {
  const account = await signedInAccount(deps, stored, code);
  const { clientId } = stored;
  try {
    await deps.prisma.$transaction(async (tx) => {
      await requireEditableClient(tx, clientId);
      await lockClientAccounts(tx, clientId);
      await upsertAccount(tx, deps, caller, clientId, account);
      const primary = await settlePrimary(tx, clientId, "TIKTOK");
      if (primary) {
        await auditChange(
          tx,
          caller,
          AUDIT_ACTIONS.socialAccountPrimary,
          { type: AUDITED_ENTITY.socialAccount, id: primary.id },
          {
            clientId,
            platform: "TIKTOK",
            previousId: null,
            reason: "the only account on the platform",
          },
        );
      }
    });
  } catch (error) {
    // Lost a race with a concurrent connect of the same creator.
    if (isPrismaError(error, "P2002")) throw conflict(MESSAGES.race);
    throw error;
  }
  deps.logger.info({ clientId }, "TikTok OAuth: account connected");
  return 1;
}

/** The creator the sign-in was for, with their tokens; OAuth failures as messages people can act on. */
async function signedInAccount(
  deps: Deps,
  stored: StoredOAuthState,
  code: string,
): Promise<OAuthAccount> {
  let accounts: OAuthAccount[];
  try {
    const tokens = await deps.oauth.tiktok.exchange(code, { codeVerifier: stored.codeVerifier });
    accounts = await deps.oauth.tiktok.listAccounts(tokens);
  } catch (error) {
    if (!(error instanceof OAuthError) || error.code === "NOT_CONFIGURED") throw error;
    deps.logger.warn(
      { err: error, clientId: stored.clientId },
      "TikTok OAuth: the sign-in couldn't be completed",
    );
    if (error.code === "DENIED") throw new AppError("UNPROCESSABLE", MESSAGES.denied);
    throw new AppError("UNAVAILABLE", MESSAGES.apiError);
  }
  const account = accounts.find((listed) => listed.platform === "TIKTOK");
  if (!account) throw new AppError("UNPROCESSABLE", MESSAGES.noAccount);
  return account;
}

function handleOf(account: Pick<OAuthAccount, "handle">): string {
  return account.handle.startsWith("@") ? account.handle : `@${account.handle}`;
}

/** The creator as the client's SocialAccount, created or refreshed in place; CONFLICT when taken. */
async function upsertAccount(
  tx: DbTransaction,
  deps: Deps,
  caller: OAuthSessionUser,
  clientId: string,
  account: OAuthAccount,
): Promise<void> {
  const existing = await tx.socialAccount.findUnique({
    where: { platform_externalId: { platform: "TIKTOK", externalId: account.externalId } },
    select: { id: true, clientId: true, client: { select: { name: true } } },
  });
  if (existing && existing.clientId !== clientId) {
    throw conflict(
      `The TikTok account ${handleOf(account)} is already connected to ${existing.client.name}. Disconnect it there first; nothing was connected.`,
      { socialAccountId: existing.id, clientId: existing.clientId },
    );
  }
  const now = deps.clock.now();
  const { tokens } = account;
  const fields = {
    handle: account.handle,
    displayName: account.displayName,
    accessTokenEnc: deps.tokenCipher.encrypt(tokens.accessToken),
    refreshTokenEnc:
      tokens.refreshToken === null ? null : deps.tokenCipher.encrypt(tokens.refreshToken),
    tokenExpiresAt: tokens.expiresAt,
    refreshExpiresAt: tokens.refreshExpiresAt,
    scopes: tokens.scopes,
    // SocialAccountMeta is plain JSON: strings plus the loose keys the provider added.
    meta: { ...account.meta, source: "oauth" } as Prisma.InputJsonObject,
    status: statusFromExpiry(
      {
        tokenExpiresAt: tokens.expiresAt,
        refreshExpiresAt: tokens.refreshExpiresAt,
        hasRefreshToken: tokens.refreshToken !== null,
      },
      now,
    ),
    // TikTok just issued the tokens and named the account with them.
    lastCheckedAt: now,
    connectedById: caller.id,
  };
  const row = existing
    ? await tx.socialAccount.update({
        where: { id: existing.id },
        data: fields,
        select: { id: true },
      })
    : await tx.socialAccount.create({
        data: { clientId, platform: "TIKTOK", externalId: account.externalId, ...fields },
        select: { id: true },
      });
  await auditChange(
    tx,
    caller,
    AUDIT_ACTIONS.socialAccountConnect,
    { type: AUDITED_ENTITY.socialAccount, id: row.id },
    {
      clientId,
      platform: "TIKTOK",
      externalId: account.externalId,
      handle: account.handle,
      source: "oauth",
      reconnected: existing !== null,
    },
  );
}
