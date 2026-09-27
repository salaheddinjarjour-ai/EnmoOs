import { z } from "zod";
import { TIKTOK_SCOPES, type SocialAccountMeta } from "@enmo/shared";
import {
  TIKTOK_DEFAULT_TIMEOUT_MS,
  TikTokApiError,
  TikTokClient,
  isTikTokError,
  type TikTokRequest,
} from "../publish/tiktok-client";
import { TIKTOK_PATHS, tiktokConfigured, tiktokUrl, type TikTokConfig } from "../tiktok/config";
import {
  OAuthError,
  type OAuthAccount,
  type OAuthErrorCode,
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
 * /v2/user/info/ names the account (open_id, display name) with creator_info giving its username.
 * tick.tokens refreshes an access token within 2 hours of expiry (grant_type=refresh_token). TikTok
 * has no token introspection, so debugToken() asks /v2/user/info/ whether the token still works.
 */

export interface TikTokOAuthOptions extends TikTokConfig {
  fetch: typeof globalThis.fetch;
  /** Per-request timeout. */
  timeoutMs?: number;
  /** What token lifetimes count from; the wall clock unless a test pins it. */
  now?: () => Date;
}

/**
 * What /v2/user/info/ is asked for: the user.info.basic fields. TikTok refuses the whole call
 * (scope_not_authorized) when a field needs a scope the token lacks, and `username` needs
 * user.info.profile, which TIKTOK_SCOPES doesn't ask for: the username comes from creator_info.
 */
export const TIKTOK_USER_FIELDS = ["open_id", "union_id", "avatar_url", "display_name"] as const;

/** POST /v2/oauth/token/, for either grant (flat, not in the posting API's envelope). */
const TokenResponse = z.looseObject({
  access_token: z.string().min(1),
  /** Seconds; 86400 for TikTok's access tokens. */
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  /** Seconds; a year for a fresh refresh token, what is left of it after a refresh. */
  refresh_expires_in: z.number().positive().optional(),
  open_id: z.string().min(1).optional(),
  /** Comma-separated granted scopes. */
  scope: z.string().optional(),
  token_type: z.string().optional(),
});

const UserInfo = z.object({
  user: z.looseObject({
    open_id: z.string().min(1),
    union_id: z.string().optional(),
    avatar_url: z.string().optional(),
    display_name: z.string().optional(),
  }),
});

/** The part of creator_info/query (the Content Posting API, video.publish) that names the creator. */
const CreatorName = z.looseObject({ creator_username: z.string() });

/** The token endpoint's refusals of a code or refresh token that no retry fixes. */
const REFUSED_GRANTS: ReadonlySet<string> = new Set(["invalid_grant", "access_denied"]);
const NOTHING_DENIED: ReadonlySet<string> = new Set();
/** The user endpoint's answers for a token TikTok no longer honours. */
const INVALID_TOKEN_CODES: ReadonlySet<string> = new Set([
  "access_token_invalid",
  "scope_not_authorized",
]);

function asOAuthError(error: unknown, operation: string, denied: ReadonlySet<string>): OAuthError {
  if (error instanceof OAuthError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const code: OAuthErrorCode =
    error instanceof TikTokApiError && denied.has(error.code) ? "DENIED" : "API_ERROR";
  const status = error instanceof TikTokApiError ? error.status : null;
  return new OAuthError(code, `${operation}: ${message}`, {
    status,
    cause: isTikTokError(error) ? error : undefined,
  });
}

function scopesOf(scope: string | undefined): string[] {
  return (scope ?? "")
    .split(/[,\s]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export class TikTokOAuthProvider implements OAuthProvider {
  readonly name = "tiktok" as const;
  readonly options: TikTokOAuthOptions;
  readonly #client: TikTokClient;

  constructor(options: TikTokOAuthOptions) {
    this.options = options;
    this.#client = new TikTokClient({
      fetch: options.fetch,
      timeoutMs: options.timeoutMs ?? TIKTOK_DEFAULT_TIMEOUT_MS,
    });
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

  async exchange(code: string, pkce?: PkceVerifier): Promise<OAuthTokens> {
    const { clientKey, clientSecret } = this.#app();
    return this.#token("TikTok refused the sign-in code", {
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: this.options.redirectUri,
      ...(pkce ? { code_verifier: pkce.codeVerifier } : {}),
    });
  }

  async listAccounts(tokens: OAuthTokens): Promise<OAuthAccount[]> {
    this.#app();
    const { user } = await this.#userInfo(tokens.accessToken, TIKTOK_USER_FIELDS);
    const username = await this.#creatorUsername(tokens.accessToken);
    const displayName = user.display_name?.trim() || null;
    const meta: SocialAccountMeta = {
      openId: user.open_id,
      ...(username ? { username } : {}),
      ...(user.union_id ? { unionId: user.union_id } : {}),
      source: "oauth",
    };
    // TikTok's consent is for one creator: the token reaches exactly one account.
    return [
      {
        platform: "TIKTOK",
        externalId: user.open_id,
        handle: username ?? displayName ?? user.open_id,
        displayName,
        tokens,
        meta,
      },
    ];
  }

  async refresh(refreshToken: string): Promise<OAuthTokens> {
    const { clientKey, clientSecret } = this.#app();
    return this.#token("TikTok refused to refresh the token", {
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
  }

  async debugToken(accessToken: string): Promise<TokenInfo> {
    this.#app();
    try {
      const { user } = await this.#userInfo(accessToken, ["open_id"]);
      return { valid: true, expiresAt: null, scopes: [], subjectId: user.open_id, error: null };
    } catch (error) {
      const cause = error instanceof OAuthError ? error.cause : undefined;
      if (cause instanceof TikTokApiError && INVALID_TOKEN_CODES.has(cause.code)) {
        return {
          valid: false,
          expiresAt: null,
          scopes: [],
          subjectId: null,
          error: cause.detail ?? `TikTok answered ${cause.code}`,
        };
      }
      throw error;
    }
  }

  async #token(operation: string, form: Record<string, string>): Promise<OAuthTokens> {
    const request: TikTokRequest = {
      method: "POST",
      url: tiktokUrl(this.options.baseUrl, TIKTOK_PATHS.token),
      form,
    };
    let body: z.output<typeof TokenResponse>;
    try {
      body = await this.#client.oauth(request, TokenResponse);
    } catch (error) {
      throw asOAuthError(error, operation, REFUSED_GRANTS);
    }
    const now = (this.options.now ?? (() => new Date()))().getTime();
    const at = (seconds: number | undefined) =>
      seconds === undefined ? null : new Date(now + seconds * 1_000);
    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token ?? null,
      expiresAt: at(body.expires_in),
      refreshExpiresAt: at(body.refresh_expires_in),
      scopes: scopesOf(body.scope),
    };
  }

  /**
   * The creator's @username, from creator_info (what the publisher reads before every post). Null
   * when TikTok won't say (the admin declined video.publish, TikTok out of reach): the handle falls
   * back to the display name, and the publisher asks creator_info again for the live URL.
   */
  async #creatorUsername(accessToken: string): Promise<string | null> {
    try {
      const creator = await this.#client.envelope(
        {
          method: "POST",
          url: tiktokUrl(this.options.baseUrl, TIKTOK_PATHS.creatorInfo),
          token: accessToken,
          json: {},
        },
        CreatorName,
      );
      return creator.creator_username.trim() || null;
    } catch {
      return null;
    }
  }

  async #userInfo(
    accessToken: string,
    fields: readonly string[],
  ): Promise<z.output<typeof UserInfo>> {
    try {
      return await this.#client.envelope(
        {
          method: "GET",
          url: tiktokUrl(this.options.baseUrl, TIKTOK_PATHS.userInfo, { fields: fields.join(",") }),
          token: accessToken,
        },
        UserInfo,
      );
    } catch (error) {
      throw asOAuthError(error, "TikTok would not describe the account", NOTHING_DENIED);
    }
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
