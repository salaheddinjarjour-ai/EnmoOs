import { TIKTOK_SCOPES } from "@enmo/shared";
import { TIKTOK_PATHS, tiktokConfigured, tiktokUrl, type TikTokConfig } from "../tiktok/config";
import {
  OAuthError,
  type OAuthAccount,
  type OAuthProvider,
  type OAuthTokens,
  type PkceChallenge,
  type PkceVerifier,
  type TokenInfo,
} from "./types";

/*
 * TikTok OAuth (DESIGN §F "TikTok"): the consent screen at {authBaseUrl}/v2/auth/authorize/ asks
 * for TIKTOK_SCOPES with a PKCE S256 challenge; the callback exchanges the code (and verifier) at
 * POST {baseUrl}/v2/oauth/token/ for a 24-hour access token and a 365-day refresh token, and
 * /v2/user/info/ names the account (open_id, username). tick.tokens refreshes an access token
 * within 2 hours of expiry (grant_type=refresh_token). Phase 5 U1 implements the token calls.
 */

export interface TikTokOAuthOptions extends TikTokConfig {
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
}

export class TikTokOAuthProvider implements OAuthProvider {
  readonly name = "tiktok" as const;
  readonly options: TikTokOAuthOptions;

  constructor(options: TikTokOAuthOptions) {
    this.options = options;
  }

  authorizeUrl(state: string, pkce?: PkceChallenge): string {
    const { clientKey } = this.#app();
    return tiktokUrl(this.options.authBaseUrl, TIKTOK_PATHS.authorize, {
      client_key: clientKey,
      scope: TIKTOK_SCOPES.join(","),
      response_type: "code",
      redirect_uri: this.options.redirectUri,
      state,
      ...(pkce ? { code_challenge: pkce.codeChallenge, code_challenge_method: "S256" } : {}),
    });
  }

  exchange(_code: string, _pkce?: PkceVerifier): Promise<OAuthTokens> {
    return this.#notImplemented("exchange");
  }

  listAccounts(_tokens: OAuthTokens): Promise<OAuthAccount[]> {
    return this.#notImplemented("listAccounts");
  }

  refresh(_refreshToken: string): Promise<OAuthTokens> {
    return this.#notImplemented("refresh");
  }

  debugToken(_accessToken: string): Promise<TokenInfo> {
    return this.#notImplemented("debugToken");
  }

  #notImplemented<T>(operation: string): Promise<T> {
    try {
      this.#app();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return Promise.reject(
      new OAuthError("API_ERROR", `TikTok ${operation} is not implemented yet`),
    );
  }

  #app(): { clientKey: string; clientSecret: string } {
    const { clientKey, clientSecret } = this.options;
    if (!tiktokConfigured(this.options) || !clientKey || !clientSecret) {
      throw new OAuthError(
        "NOT_CONFIGURED",
        "Connecting TikTok accounts needs TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET",
      );
    }
    return { clientKey, clientSecret };
  }
}
