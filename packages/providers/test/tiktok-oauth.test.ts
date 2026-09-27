import { describe, expect, it } from "vitest";
import {
  OAuthError,
  TIKTOK_API_DEFAULT_BASE_URL,
  TIKTOK_AUTH_DEFAULT_BASE_URL,
  TikTokOAuthProvider,
  type OAuthTokens,
  type TikTokConfig,
} from "../src";

/*
 * TikTokOAuthProvider's token calls against a scripted fetch (DESIGN §F "TikTok OAuth"): the code
 * and refresh grants go form-encoded to /v2/oauth/token/ (the PKCE verifier with the code), the
 * lifetimes come back as absolute expiries, /v2/user/info/ and creator_info name the one creator
 * the consent was for, and TikTok's refusals become OAuthErrors that never repeat a secret.
 */

const NOW = new Date("2027-03-01T06:00:00.000Z");
const config: TikTokConfig = {
  clientKey: "ck",
  clientSecret: "cs-secret",
  baseUrl: TIKTOK_API_DEFAULT_BASE_URL,
  authBaseUrl: TIKTOK_AUTH_DEFAULT_BASE_URL,
  redirectUri: "https://api.enmo.marketing/v1/oauth/tiktok/callback",
  audited: false,
};

interface Answer {
  status?: number;
  body?: unknown;
  error?: Error;
}

interface Sent {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: string | null;
}

function urlOf(input: string | URL | Request): string {
  return input instanceof Request ? input.url : input.toString();
}

function scripted(...answers: Answer[]) {
  const sent: Sent[] = [];
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    sent.push({
      method: init?.method ?? "GET",
      url: new URL(urlOf(input)),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === "string" ? init.body : null,
    });
    const answer = answers.shift();
    if (!answer) return Promise.reject(new Error(`Unscripted call to ${urlOf(input)}`));
    if (answer.error) return Promise.reject(answer.error);
    return Promise.resolve(
      new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 }),
    );
  };
  return { fetch, sent };
}

function provider(fetch: typeof globalThis.fetch, overrides: Partial<TikTokConfig> = {}) {
  return new TikTokOAuthProvider({ ...config, ...overrides, fetch, now: () => NOW });
}

const TOKEN_BODY = {
  access_token: "act.new",
  expires_in: 86_400,
  refresh_token: "rft.new",
  refresh_expires_in: 31_536_000,
  open_id: "open-1",
  scope: "user.info.basic,video.publish,video.upload",
  token_type: "Bearer",
};

const user = (fields: Record<string, string>) => ({
  body: { data: { user: fields }, error: { code: "ok", message: "", log_id: "l" } },
});

const creator = (fields: Record<string, unknown>) => ({
  body: { data: fields, error: { code: "ok", message: "", log_id: "l" } },
});

async function rejection(promise: Promise<unknown>): Promise<OAuthError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(OAuthError);
  return error as OAuthError;
}

describe("TikTokOAuthProvider.exchange", () => {
  it("posts the code and PKCE verifier form-encoded and answers absolute expiries", async () => {
    const http = scripted({ body: TOKEN_BODY });
    const tokens = await provider(http.fetch).exchange("code-1", { codeVerifier: "verifier-1" });

    expect(tokens).toEqual({
      accessToken: "act.new",
      refreshToken: "rft.new",
      expiresAt: new Date(NOW.getTime() + 86_400_000),
      refreshExpiresAt: new Date(NOW.getTime() + 31_536_000_000),
      scopes: ["user.info.basic", "video.publish", "video.upload"],
    });
    const [call] = http.sent;
    expect(`${call!.method} ${call!.url.origin}${call!.url.pathname}`).toBe(
      "POST https://open.tiktokapis.com/v2/oauth/token/",
    );
    expect(call!.url.search).toBe("");
    expect(call!.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(new URLSearchParams(call!.body ?? ""))).toEqual({
      client_key: "ck",
      client_secret: "cs-secret",
      code: "code-1",
      grant_type: "authorization_code",
      redirect_uri: config.redirectUri,
      code_verifier: "verifier-1",
    });
  });

  it("says DENIED for a code TikTok refuses, API_ERROR for anything else, and never echoes a secret", async () => {
    const denied = await rejection(
      provider(
        scripted({
          status: 400,
          body: {
            error: "invalid_grant",
            error_description: "Authorization code is expired.",
            log_id: "l",
          },
        }).fetch,
      ).exchange("code-1", { codeVerifier: "v" }),
    );
    expect(denied.code).toBe("DENIED");
    expect(denied.message).toContain("Authorization code is expired");

    const client = await rejection(
      provider(
        scripted({ status: 401, body: { error: "invalid_client", error_description: "bad key" } })
          .fetch,
      ).exchange("code-1"),
    );
    expect(client.code).toBe("API_ERROR");

    const down = await rejection(
      provider(scripted({ error: new TypeError("fetch failed") }).fetch).exchange("code-1"),
    );
    expect(down.code).toBe("API_ERROR");
    for (const error of [denied, client, down]) {
      expect(error.message).not.toMatch(/cs-secret|code-1/);
    }
  });

  it("needs the app's credentials, and says so without calling out", async () => {
    const http = scripted();
    const error = await rejection(provider(http.fetch, { clientSecret: null }).exchange("c"));
    expect(error.code).toBe("NOT_CONFIGURED");
    expect((await rejection(provider(http.fetch, { clientKey: null }).refresh("r"))).code).toBe(
      "NOT_CONFIGURED",
    );
    expect(http.sent).toEqual([]);
  });
});

describe("TikTokOAuthProvider.listAccounts", () => {
  const tokens: OAuthTokens = {
    accessToken: "act.new",
    refreshToken: "rft.new",
    expiresAt: null,
    refreshExpiresAt: null,
    scopes: ["user.info.basic", "video.publish"],
  };

  it("names the one creator the consent was for: open_id from user info, username from creator_info", async () => {
    const http = scripted(
      user({
        open_id: "open-1",
        union_id: "union-1",
        avatar_url: "https://p16.tiktokcdn.com/a.jpg",
        display_name: "Qahwa Co",
      }),
      creator({ creator_username: "qahwa.co", creator_nickname: "Qahwa Co" }),
    );
    expect(await provider(http.fetch).listAccounts(tokens)).toEqual([
      {
        platform: "TIKTOK",
        externalId: "open-1",
        handle: "qahwa.co",
        displayName: "Qahwa Co",
        tokens,
        meta: { openId: "open-1", username: "qahwa.co", unionId: "union-1", source: "oauth" },
      },
    ]);
    const [info, name] = http.sent;
    expect(info!.method).toBe("GET");
    expect(info!.url.pathname).toBe("/v2/user/info/");
    // Only user.info.basic fields: `username` needs user.info.profile, which isn't asked for, and
    // TikTok refuses the whole call for a field outside the token's scopes.
    expect(info!.url.searchParams.get("fields")).toBe("open_id,union_id,avatar_url,display_name");
    expect(info!.headers.authorization).toBe("Bearer act.new");
    expect(`${name!.method} ${name!.url.pathname}`).toBe(
      "POST /v2/post/publish/creator_info/query/",
    );
    expect(name!.headers.authorization).toBe("Bearer act.new");
  });

  it("falls back to the display name when creator_info can't name the creator", async () => {
    const declined = scripted(user({ open_id: "open-2", display_name: "Qahwa Events" }), {
      status: 401,
      body: {
        data: {},
        error: { code: "scope_not_authorized", message: "no video.publish", log_id: "l" },
      },
    });
    const [account] = await provider(declined.fetch).listAccounts(tokens);
    expect(account).toMatchObject({
      handle: "Qahwa Events",
      meta: { openId: "open-2", source: "oauth" },
    });
    expect(account!.meta.username).toBeUndefined();

    const down = scripted(user({ open_id: "open-3" }), { error: new TypeError("socket hang up") });
    expect((await provider(down.fetch).listAccounts(tokens))[0]).toMatchObject({
      handle: "open-3",
      displayName: null,
    });
  });

  it("reports a refused token as API_ERROR", async () => {
    const http = scripted({
      status: 401,
      body: { data: {}, error: { code: "access_token_invalid", message: "expired", log_id: "l" } },
    });
    expect((await rejection(provider(http.fetch).listAccounts(tokens))).code).toBe("API_ERROR");
  });
});

describe("TikTokOAuthProvider.refresh", () => {
  it("trades the refresh token for new tokens", async () => {
    const http = scripted({ body: { ...TOKEN_BODY, refresh_expires_in: 3_600 } });
    const tokens = await provider(http.fetch).refresh("rft.old");
    expect(tokens).toMatchObject({
      accessToken: "act.new",
      refreshToken: "rft.new",
      refreshExpiresAt: new Date(NOW.getTime() + 3_600_000),
    });
    expect(Object.fromEntries(new URLSearchParams(http.sent[0]!.body ?? ""))).toEqual({
      client_key: "ck",
      client_secret: "cs-secret",
      grant_type: "refresh_token",
      refresh_token: "rft.old",
    });
  });

  it("says DENIED when TikTok refuses the refresh token, API_ERROR when it can't be asked", async () => {
    const refused = scripted({
      body: { error: "invalid_grant", error_description: "Refresh token is invalid or expired." },
    });
    const error = await rejection(provider(refused.fetch).refresh("rft.old"));
    expect(error.code).toBe("DENIED");
    expect(error.message).not.toContain("rft.old");

    const outage = scripted({ status: 503, body: "unavailable" });
    expect((await rejection(provider(outage.fetch).refresh("rft.old"))).code).toBe("API_ERROR");
  });
});

describe("TikTokOAuthProvider.debugToken", () => {
  it("asks /v2/user/info/ whether the token still works", async () => {
    const valid = scripted(user({ open_id: "open-1" }));
    expect(await provider(valid.fetch).debugToken("act.new")).toEqual({
      valid: true,
      expiresAt: null,
      scopes: [],
      subjectId: "open-1",
      error: null,
    });
    expect(valid.sent[0]!.url.searchParams.get("fields")).toBe("open_id");

    const invalid = scripted({
      status: 401,
      body: {
        data: {},
        error: {
          code: "access_token_invalid",
          message: "The access token is invalid.",
          log_id: "l",
        },
      },
    });
    expect(await provider(invalid.fetch).debugToken("act.old")).toEqual({
      valid: false,
      expiresAt: null,
      scopes: [],
      subjectId: null,
      error: "The access token is invalid.",
    });

    const down = scripted({ error: new TypeError("fetch failed") });
    expect((await rejection(provider(down.fetch).debugToken("act.new"))).code).toBe("API_ERROR");
  });
});
