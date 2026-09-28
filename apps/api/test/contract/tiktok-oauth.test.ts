import {
  OAuthError,
  TikTokOAuthProvider,
  createPkcePair,
  createTikTokOAuthProvider,
  type OAuthProvider,
} from "@enmo/providers";
import { TIKTOK_SCOPES, TIKTOK_TOKEN_RULES } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig, type EnvSource } from "../../src/config";
import { tiktokConfigFrom } from "../../src/deps";
import {
  FAKE_TIKTOK_APP,
  FAKE_TIKTOK_USER,
  TIKTOK_ERRORS,
  fakeTikTokEnv,
  startFakeTikTok,
  type FakeTikTok,
} from "../fakes/tiktok";

/*
 * The real TikTokOAuthProvider (DESIGN §F "TikTok OAuth") against the fake TikTok: the consent
 * URL with PKCE, code + verifier → a 24-hour access token and a 365-day refresh token, the one
 * creator the consent was for, the refresh grant tick.tokens uses, and the OAuthError each
 * refusal becomes.
 */

let tiktok: FakeTikTok;

beforeAll(async () => {
  tiktok = await startFakeTikTok();
});

afterAll(async () => {
  await tiktok.close();
});

beforeEach(() => {
  tiktok.reset();
});

const API = "https://api.enmo.test";
const CALLBACK = `${API}/v1/oauth/tiktok/callback`;

function providerFor(env: EnvSource = fakeTikTokEnv(tiktok.url)): OAuthProvider {
  const config = loadConfig({ NODE_ENV: "test", API_PUBLIC_URL: API, ...env });
  const provider = createTikTokOAuthProvider(tiktokConfigFrom(config));
  expect(provider).toBeInstanceOf(TikTokOAuthProvider);
  return provider;
}

/** Walks the consent screen like a browser; answers the callback's query. */
async function consent(url: string): Promise<URLSearchParams> {
  const response = await fetch(url, { redirect: "manual" });
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location") ?? "");
  expect(`${location.origin}${location.pathname}`).toBe(CALLBACK);
  return location.searchParams;
}

async function rejection(promise: Promise<unknown>): Promise<OAuthError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(OAuthError);
  return error as OAuthError;
}

async function signIn(provider = providerFor()) {
  const pkce = createPkcePair();
  const back = await consent(provider.authorizeUrl("state-1", pkce));
  expect(back.get("state")).toBe("state-1");
  const code = back.get("code")!;
  return { code, pkce, tokens: await provider.exchange(code, pkce) };
}

describe("TikTok sign-in", () => {
  it("sends the admin to the consent screen with the app, scopes, callback and PKCE challenge", () => {
    const pkce = createPkcePair();
    const url = new URL(providerFor().authorizeUrl("state-1", pkce));
    expect(`${url.origin}${url.pathname}`).toBe(`${tiktok.url}/v2/auth/authorize/`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_key: FAKE_TIKTOK_APP.clientKey,
      scope: TIKTOK_SCOPES.join(","),
      response_type: "code",
      redirect_uri: CALLBACK,
      state: "state-1",
      code_challenge: pkce.codeChallenge,
      code_challenge_method: "S256",
    });
  });

  it("exchanges the code and verifier for a 24-hour access token and a 365-day refresh token", async () => {
    const before = Date.now();
    const { tokens } = await signIn();
    expect(tiktok.sequence()).toEqual(["GET /v2/auth/authorize/", "POST /v2/oauth/token/"]);
    const exchange = tiktok.calls[1]!;
    expect(exchange.headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(exchange.body).toMatchObject({
      client_key: FAKE_TIKTOK_APP.clientKey,
      client_secret: FAKE_TIKTOK_APP.clientSecret,
      grant_type: "authorization_code",
      redirect_uri: CALLBACK,
    });
    expect(tokens.accessToken).toMatch(/^act\./);
    expect(tokens.refreshToken).toMatch(/^rft\./);
    expect(tokens.scopes).toEqual([...TIKTOK_SCOPES]);
    const lifetime = (at: Date | null) => (at!.getTime() - before) / 1_000;
    expect(lifetime(tokens.expiresAt)).toBeGreaterThanOrEqual(
      TIKTOK_TOKEN_RULES.accessTokenTtlSec - 5,
    );
    expect(lifetime(tokens.expiresAt)).toBeLessThanOrEqual(
      TIKTOK_TOKEN_RULES.accessTokenTtlSec + 5,
    );
    expect(lifetime(tokens.refreshExpiresAt)).toBeGreaterThanOrEqual(
      TIKTOK_TOKEN_RULES.refreshTokenTtlSec - 5,
    );
  });

  it("names the creator with the scopes it granted: open_id and display name, username from creator_info", async () => {
    const provider = providerFor();
    const { tokens } = await signIn(provider);
    tiktok.calls.length = 0;
    const accounts = await provider.listAccounts(tokens);
    expect(accounts).toEqual([
      {
        platform: "TIKTOK",
        externalId: FAKE_TIKTOK_USER.openId,
        handle: FAKE_TIKTOK_USER.username,
        displayName: FAKE_TIKTOK_USER.displayName,
        tokens,
        meta: {
          openId: FAKE_TIKTOK_USER.openId,
          username: FAKE_TIKTOK_USER.username,
          unionId: FAKE_TIKTOK_USER.unionId,
          source: "oauth",
        },
      },
    ]);
    expect(tiktok.sequence()).toEqual([
      "GET /v2/user/info/",
      "POST /v2/post/publish/creator_info/query/",
    ]);
    const [info, creator] = tiktok.calls;
    expect(info!.query.fields).toBe("open_id,union_id,avatar_url,display_name");
    for (const call of [info!, creator!]) {
      expect(call.headers.authorization).toBe(`Bearer ${tokens.accessToken}`);
    }
  });

  it("gets username from user info only with user.info.profile, which ENMO doesn't ask for", async () => {
    const { tokens } = await signIn();
    const ask = (fields: string) =>
      fetch(`${tiktok.url}/v2/user/info/?fields=${fields}`, {
        headers: { authorization: `Bearer ${tokens.accessToken}` },
      });
    // TikTok refuses the whole call for a field outside the granted scopes.
    const refused = await ask("open_id,display_name,username");
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      "scope_not_authorized",
    );
    expect((await ask("open_id,display_name")).status).toBe(200);
  });

  it("falls back to the display name when the admin declined video.publish", async () => {
    tiktok.controls.declinedScopes = ["video.publish"];
    const provider = providerFor();
    const { tokens } = await signIn(provider);
    expect(tokens.scopes).toEqual(["user.info.basic", "video.upload", "video.list"]);
    const [account] = await provider.listAccounts(tokens);
    expect(account).toMatchObject({
      handle: FAKE_TIKTOK_USER.displayName,
      displayName: FAKE_TIKTOK_USER.displayName,
      meta: { openId: FAKE_TIKTOK_USER.openId, source: "oauth" },
    });
    expect(account!.meta.username).toBeUndefined();
  });

  it("refuses a wrong verifier and a code used twice as DENIED", async () => {
    const provider = providerFor();
    const pkce = createPkcePair();
    const code = (await consent(provider.authorizeUrl("s", pkce))).get("code")!;
    const wrong = await rejection(provider.exchange(code, createPkcePair()));
    expect(wrong.code).toBe("DENIED");

    const { code: used, pkce: usedPkce } = await signIn(provider);
    expect((await rejection(provider.exchange(used, usedPkce))).code).toBe("DENIED");
  });

  it("brings back error=access_denied when the admin declines", async () => {
    tiktok.controls.consent = "deny";
    const back = await consent(providerFor().authorizeUrl("state-1", createPkcePair()));
    expect(back.get("error")).toBe("access_denied");
    expect(back.get("state")).toBe("state-1");
    expect(back.get("code")).toBeNull();
  });

  it("says NOT_CONFIGURED without the app's credentials", async () => {
    const bare = providerFor({ TIKTOK_BASE_URL: tiktok.url, TIKTOK_AUTH_URL: tiktok.url });
    expect(() => bare.authorizeUrl("s")).toThrow(OAuthError);
    expect((await rejection(bare.exchange("code"))).code).toBe("NOT_CONFIGURED");
    expect(tiktok.calls).toEqual([]);
  });
});

describe("TikTok token refresh", () => {
  it("trades the refresh token for new tokens; TikTok rotates it, so the old one stops working", async () => {
    const provider = providerFor();
    const { tokens } = await signIn(provider);
    const refreshed = await provider.refresh!(tokens.refreshToken!);
    expect(refreshed.accessToken).not.toBe(tokens.accessToken);
    expect(refreshed.refreshToken).not.toBe(tokens.refreshToken);
    expect(tiktok.calls.at(-1)!.body).toEqual({
      client_key: FAKE_TIKTOK_APP.clientKey,
      client_secret: FAKE_TIKTOK_APP.clientSecret,
      grant_type: "refresh_token",
      refresh_token: tokens.refreshToken,
    });
    // The refresh token's year runs from the sign-in, not from each refresh.
    expect(
      Math.abs(refreshed.refreshExpiresAt!.getTime() - tokens.refreshExpiresAt!.getTime()),
    ).toBeLessThan(5_000);
    expect((await rejection(provider.refresh!(tokens.refreshToken!))).code).toBe("DENIED");
  });

  it("says DENIED when TikTok refuses, API_ERROR when TikTok fails", async () => {
    const provider = providerFor();
    tiktok.controls.refuseRefresh = true;
    const refused = await rejection(provider.refresh!("rft.anything"));
    expect(refused.code).toBe("DENIED");
    expect(refused.message).not.toContain("rft.anything");

    tiktok.controls.refuseRefresh = false;
    tiktok.failNext({ match: /oauth\/token/, ...TIKTOK_ERRORS.internalError });
    expect((await rejection(provider.refresh!("rft.anything"))).code).toBe("API_ERROR");
  });
});

describe("TikTok token check", () => {
  it("asks user info whether a token still works", async () => {
    const provider = providerFor();
    const { tokens } = await signIn(provider);
    expect(await provider.debugToken(tokens.accessToken)).toMatchObject({
      valid: true,
      subjectId: FAKE_TIKTOK_USER.openId,
    });
    tiktok.state.revoked.add(tokens.accessToken);
    expect(await provider.debugToken(tokens.accessToken)).toMatchObject({
      valid: false,
      error: TIKTOK_ERRORS.accessTokenInvalid.message,
    });
  });
});
