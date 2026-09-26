import { OAuthError } from "@enmo/providers";
import {
  can,
  type OAuthCallbackQuery,
  type OAuthResultQuery,
  type OAuthStartResponse,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { AppError } from "../lib/errors";
import { requireEditableClient } from "./clients";
import { oauthResultUrl, type OAuthCallbackResult, type OAuthSessionUser } from "./oauth";
import { beginOAuthFlow, takeOAuthState, type StoredOAuthState } from "./oauth-state";

/*
 * Connecting a TikTok account over OAuth (DESIGN §E "OAuth", §F "TikTok"). Owned by Phase 5 U1;
 * Step A left the route (routes/oauth-tiktok.ts), the start and the state check:
 *   startTikTokOAuth     mints the state and PKCE pair (oauth-state.ts, bound to the admin's
 *                        session and the client) and returns deps.oauth.tiktok's consent URL
 *   completeTikTokOAuth  checks the state against that session (one use only), then
 *                        connectTikTokAccount exchanges the code with the PKCE verifier and stores
 *                        the one account the sign-in names (TikTok's consent is for one creator,
 *                        so there is no pick list) with its encrypted access and refresh tokens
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
export function connectTikTokAccount(
  _deps: Deps,
  _caller: OAuthSessionUser,
  _stored: StoredOAuthState,
  _code: string,
): Promise<number> {
  return Promise.reject(
    new AppError("UNAVAILABLE", "Connecting TikTok accounts isn't available on this server yet."),
  );
}
