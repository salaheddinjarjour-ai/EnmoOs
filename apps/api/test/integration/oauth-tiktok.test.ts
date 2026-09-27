import type { Client, SocialAccount } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  OAUTH_STATE_TTL_SECONDS,
  OAuthResultQuery,
  TIKTOK_SCOPES,
  TIKTOK_TOKEN_RULES,
  type AlertPayload,
  type OAuthStartResponse,
  type SocialAccountDto,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { tickTokensProcessor } from "../../src/jobs/processors/tick-tokens";
import { DAY_MS, HOUR_MS, SECOND_MS } from "../../src/lib/clock";
import { createLogger } from "../../src/lib/logger";
import { refreshTikTokTokens, renewTikTokToken } from "../../src/publishing/tiktok-tokens";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser, type TestUser } from "../helpers/factories";
import {
  FAKE_TIKTOK_APP,
  FAKE_TIKTOK_USER,
  TIKTOK_ERRORS,
  startFakeTikTok,
  type FakeTikTok,
} from "../fakes/tiktok";

/*
 * Connecting a TikTok account (DESIGN §E "OAuth", §F "TikTok") against the fake TikTok: /start
 * mints a state and PKCE verifier bound to the admin's session and the client, TikTok's consent
 * screen sends the browser to the callback, which checks the state (once, same session,
 * unexpired), exchanges the code with the verifier, reads the creator's profile and stores them
 * as the client's TikTok account with both tokens encrypted at rest; the client's only TikTok
 * account is the one it publishes through. Every callback outcome is a redirect with a readable
 * message. Then tick.tokens keeps the 24-hour access tokens fresh with the refresh grant, and
 * marks an account whose refresh TikTok refuses EXPIRED with a token_expiring alert.
 */

let tiktok: FakeTikTok;
let t: TestApp;
let admin: TestUser;
let adminCookie: CookieHeader;
let client: Client;

beforeAll(async () => {
  tiktok = await startFakeTikTok();
  t = await buildTestApp({ tiktokBaseUrl: tiktok.url });
});

afterAll(async () => {
  await t.close();
  await tiktok.close();
});

beforeEach(async () => {
  tiktok.reset();
  // Token lifetimes count from TikTok's answer, on the wall clock.
  t.clock.set(Date.now());
  admin = await createUser({ role: "ADMIN", name: "Salah" });
  adminCookie = await sessionCookieFor(admin, { now: t.clock.now() });
  client = await createClient({ name: "Qahwa Co" });
});

function start(cookie = adminCookie, clientId = client.id, app = t) {
  return app.app.inject({
    method: "GET",
    url: `/v1/oauth/tiktok/start?clientId=${encodeURIComponent(clientId)}`,
    headers: browserHeaders(cookie),
  });
}

async function authorizeUrl(cookie = adminCookie, clientId = client.id): Promise<string> {
  const response = await start(cookie, clientId);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OAuthStartResponse>().authorizeUrl;
}

/** Walks TikTok's consent screen like a browser: the callback path and query it sends it to. */
async function consent(url: string): Promise<string> {
  const response = await fetch(url, { redirect: "manual" });
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location") ?? "");
  expect(`${location.origin}${location.pathname}`).toBe(t.deps.config.TIKTOK_REDIRECT_URI);
  return `${location.pathname}${location.search}`;
}

interface Landing {
  /** Path on the web app, e.g. /clients/abc. */
  path: string;
  tab: string | null;
  result: OAuthResultQuery;
}

/** GET the callback as the browser; returns where it sends the browser on the web app. */
async function callback(path: string, cookie?: CookieHeader): Promise<Landing> {
  const response = await t.app.inject({
    method: "GET",
    url: path,
    headers: cookie ? { cookie } : {},
  });
  expect(response.statusCode, response.body).toBe(302);
  const location = new URL(response.headers.location as string);
  expect(location.origin).toBe(new URL(t.deps.config.APP_PUBLIC_URL).origin);
  return {
    path: location.pathname,
    tab: location.searchParams.get("tab"),
    result: OAuthResultQuery.parse(Object.fromEntries(location.searchParams)),
  };
}

async function connect(cookie = adminCookie, clientId = client.id): Promise<Landing> {
  return callback(await consent(await authorizeUrl(cookie, clientId)), cookie);
}

function accountsOf(clientId = client.id): Promise<SocialAccount[]> {
  return testDb().socialAccount.findMany({ where: { clientId }, orderBy: { createdAt: "asc" } });
}

function expectConnected(landing: Landing) {
  expect(landing).toEqual({
    path: `/clients/${client.id}`,
    tab: "accounts",
    result: { oauth: "tiktok", outcome: "connected", connected: 1 },
  });
}

function expectRefused(landing: Landing, message: string, path = `/clients/${client.id}`) {
  expect(landing).toMatchObject({
    path,
    result: {
      oauth: "tiktok",
      outcome: "error",
      message: expect.stringContaining(message) as string,
    },
  });
}

function near(actual: Date | null, expected: number) {
  expect(actual).not.toBeNull();
  expect(Math.abs(actual!.getTime() - expected)).toBeLessThan(10 * SECOND_MS);
}

describe("GET /v1/oauth/tiktok/start", () => {
  it("answers TikTok's consent URL for the app, the scopes, the API's callback, a state and a PKCE challenge", async () => {
    const url = new URL(await authorizeUrl());
    expect(`${url.origin}${url.pathname}`).toBe(`${tiktok.url}/v2/auth/authorize/`);
    const query = Object.fromEntries(url.searchParams);
    expect(query).toMatchObject({
      client_key: FAKE_TIKTOK_APP.clientKey,
      scope: TIKTOK_SCOPES.join(","),
      response_type: "code",
      redirect_uri: t.deps.config.TIKTOK_REDIRECT_URI,
      code_challenge_method: "S256",
    });
    expect(query.state).toMatch(/^[\w-]{40,}$/);
    expect(query.code_challenge).toMatch(/^[\w-]{43}$/);

    // Only the state's hash is a Redis key, it lasts 10 minutes, and the verifier stays here.
    const keys = await t.deps.redis.keys(`${t.deps.config.BULLMQ_PREFIX}:oauth:tiktok:*`);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain(query.state);
    expect(await t.deps.redis.ttl(keys[0]!)).toBeLessThanOrEqual(OAUTH_STATE_TTL_SECONDS);
    expect(await t.deps.redis.ttl(keys[0]!)).toBeGreaterThan(0);
    const stored = JSON.parse((await t.deps.redis.get(keys[0]!))!) as Record<string, unknown>;
    // Bound to the admin's own session (the one /start was called in), with the PKCE verifier.
    const session = await testDb().session.findFirstOrThrow({ where: { userId: admin.id } });
    expect(stored).toMatchObject({
      provider: "tiktok",
      clientId: client.id,
      userId: admin.id,
      sessionId: session.id,
      codeVerifier: expect.stringMatching(/^[\w-]{43}$/) as string,
    });
    expect(stored.codeVerifier).not.toBe(query.code_challenge);
    expect(tiktok.calls).toEqual([]);
  });

  it("is for admins only, and for clients that exist and aren't archived", async () => {
    const manager = await createUser({ role: "MANAGER" });
    const managerCookie = await sessionCookieFor(manager, { now: t.clock.now() });
    expect((await start(managerCookie)).statusCode).toBe(403);
    expect((await start(adminCookie, "nope")).statusCode).toBe(404);
    const archived = await createClient({ name: "Old Co", archivedAt: new Date() });
    expect((await start(adminCookie, archived.id)).statusCode).toBe(409);
  });

  it("answers 503 when no TikTok app is configured", async () => {
    const bare = await buildTestApp();
    try {
      const response = await start(adminCookie, client.id, bare);
      expect(response.statusCode, response.body).toBe(503);
      expect(response.json()).toMatchObject({
        error: {
          code: "UNAVAILABLE",
          message: expect.stringContaining("TIKTOK_CLIENT_KEY") as string,
        },
      });
    } finally {
      await bare.close();
    }
  });
});

describe("GET /v1/oauth/tiktok/callback", () => {
  it("exchanges the code with the verifier and stores the creator with encrypted tokens", async () => {
    const connectedAt = t.clock.now().getTime();
    expectConnected(await connect());
    expect(tiktok.sequence()).toEqual([
      "GET /v2/auth/authorize/",
      "POST /v2/oauth/token/",
      "GET /v2/user/info/",
      "POST /v2/post/publish/creator_info/query/",
    ]);
    // The fake checks the verifier against the challenge /start sent; the code went once.
    expect(tiktok.calls[1]!.body).toMatchObject({
      grant_type: "authorization_code",
      code_verifier: expect.stringMatching(/^[\w-]{43}$/) as string,
    });
    const [code] = [...tiktok.state.codes.values()];
    expect(code!.used).toBe(true);

    const [account, ...others] = await accountsOf();
    expect(others).toEqual([]);
    expect(account).toMatchObject({
      platform: "TIKTOK",
      externalId: FAKE_TIKTOK_USER.openId,
      handle: FAKE_TIKTOK_USER.username,
      displayName: FAKE_TIKTOK_USER.displayName,
      status: "ACTIVE",
      isPrimary: true,
      scopes: [...TIKTOK_SCOPES],
      connectedById: admin.id,
      meta: {
        openId: FAKE_TIKTOK_USER.openId,
        username: FAKE_TIKTOK_USER.username,
        unionId: FAKE_TIKTOK_USER.unionId,
        source: "oauth",
      },
    });
    near(account!.tokenExpiresAt, connectedAt + TIKTOK_TOKEN_RULES.accessTokenTtlSec * SECOND_MS);
    near(
      account!.refreshExpiresAt,
      connectedAt + TIKTOK_TOKEN_RULES.refreshTokenTtlSec * SECOND_MS,
    );
    // Encrypted at rest (AES-256-GCM), and they open to the tokens TikTok issued.
    const [issuedAccess] = [...tiktok.state.accessTokens.keys()];
    const [issuedRefresh] = [...tiktok.state.refreshTokens.keys()];
    expect(account!.accessTokenEnc).toMatch(/^v1:/);
    expect(account!.accessTokenEnc).not.toContain(issuedAccess);
    expect(t.deps.tokenCipher.decrypt(account!.accessTokenEnc)).toBe(issuedAccess);
    expect(account!.refreshTokenEnc).toMatch(/^v1:/);
    expect(t.deps.tokenCipher.decrypt(account!.refreshTokenEnc!)).toBe(issuedRefresh);

    const audits = await testDb().auditLog.findMany({ orderBy: { createdAt: "asc" } });
    expect(audits.map((audit) => audit.action)).toEqual([
      AUDIT_ACTIONS.socialAccountConnect,
      AUDIT_ACTIONS.socialAccountPrimary,
    ]);
    expect(audits[0]).toMatchObject({
      actorId: admin.id,
      entityType: "SocialAccount",
      entityId: account!.id,
      data: {
        clientId: client.id,
        platform: "TIKTOK",
        externalId: FAKE_TIKTOK_USER.openId,
        source: "oauth",
        reconnected: false,
      },
    });

    // The accounts API shows it, without any token.
    const listed = await t.app.inject({
      method: "GET",
      url: `/v1/clients/${client.id}/social-accounts`,
      headers: browserHeaders(adminCookie),
    });
    expect(listed.json<{ items: SocialAccountDto[] }>().items).toEqual([
      expect.objectContaining({ platform: "TIKTOK", isPrimary: true, status: "ACTIVE" }),
    ]);
    expect(listed.body).not.toContain(issuedAccess);
    expect(listed.body).not.toContain(issuedRefresh);
  });

  it("refreshes the account in place when the admin connects again", async () => {
    expectConnected(await connect());
    const [before] = await accountsOf();
    await testDb().socialAccount.update({ where: { id: before!.id }, data: { status: "EXPIRED" } });

    expectConnected(await connect());
    const [after, ...others] = await accountsOf();
    expect(others).toEqual([]);
    expect(after).toMatchObject({ id: before!.id, status: "ACTIVE", isPrimary: true });
    expect(after!.accessTokenEnc).not.toBe(before!.accessTokenEnc);
    const connects = await testDb().auditLog.findMany({
      where: { action: AUDIT_ACTIONS.socialAccountConnect },
      orderBy: { createdAt: "asc" },
    });
    expect(connects.map((audit) => audit.data)).toEqual([
      expect.objectContaining({ reconnected: false }),
      expect.objectContaining({ reconnected: true }),
    ]);
  });

  it("leaves the publishing account alone when the client already has one on TikTok", async () => {
    await testDb().socialAccount.create({
      data: {
        clientId: client.id,
        platform: "TIKTOK",
        externalId: "open-id-of-another-creator",
        handle: "qahwa.events",
        accessTokenEnc: t.deps.tokenCipher.encrypt("other-token"),
        isPrimary: true,
      },
    });
    expectConnected(await connect());
    const accounts = await accountsOf();
    expect(accounts.map((account) => [account.handle, account.isPrimary])).toEqual([
      ["qahwa.events", true],
      [FAKE_TIKTOK_USER.username, null],
    ]);
  });

  it("refuses a creator another client has, and stores nothing", async () => {
    const other = await createClient({ name: "Other Co" });
    await testDb().socialAccount.create({
      data: {
        clientId: other.id,
        platform: "TIKTOK",
        externalId: FAKE_TIKTOK_USER.openId,
        handle: FAKE_TIKTOK_USER.username,
        accessTokenEnc: t.deps.tokenCipher.encrypt("other-token"),
        isPrimary: true,
      },
    });
    expectRefused(
      await connect(),
      `@${FAKE_TIKTOK_USER.username} is already connected to Other Co`,
    );
    expect(await accountsOf()).toEqual([]);
    const [theirs] = await accountsOf(other.id);
    expect(t.deps.tokenCipher.decrypt(theirs!.accessTokenEnc)).toBe("other-token");
  });

  it("works once: a replayed callback is refused", async () => {
    const path = await consent(await authorizeUrl());
    expectConnected(await callback(path, adminCookie));
    expectRefused(await callback(path, adminCookie), "expired or was already used", "/clients");
    // TikTok was asked for the code once.
    expect(tiktok.sequence().filter((call) => call === "POST /v2/oauth/token/")).toHaveLength(1);
  });

  it("refuses a state started in another session, a callback without one, and an expired state", async () => {
    const otherAdmin = await createUser({ role: "ADMIN" });
    const otherCookie = await sessionCookieFor(otherAdmin, { now: t.clock.now() });
    const path = await consent(await authorizeUrl());
    expectRefused(await callback(path, otherCookie), "same signed-in browser session", "/clients");
    // Burnt: the right session can't use it after that.
    expectRefused(await callback(path, adminCookie), "expired or was already used", "/clients");

    // The same admin signed in a second time (another browser) is another session: refused too.
    const secondSession = await sessionCookieFor(admin, { now: t.clock.now() });
    expectRefused(
      await callback(await consent(await authorizeUrl()), secondSession),
      "same signed-in browser session",
      "/clients",
    );

    expectRefused(
      await callback(await consent(await authorizeUrl())),
      "same signed-in",
      "/clients",
    );

    const late = await consent(await authorizeUrl());
    t.clock.advance(OAUTH_STATE_TTL_SECONDS * SECOND_MS + 1);
    expectRefused(await callback(late, adminCookie), "expired", "/clients");

    expect(await accountsOf()).toEqual([]);
    expect(tiktok.sequence()).not.toContain("POST /v2/oauth/token/");
  });

  it("says so when the admin declines on TikTok's screen", async () => {
    tiktok.controls.consent = "deny";
    const landing = await connect();
    expect(landing).toEqual({
      path: `/clients/${client.id}`,
      tab: "accounts",
      result: {
        oauth: "tiktok",
        outcome: "error",
        message: "The TikTok sign-in was cancelled, so nothing was connected.",
      },
    });
    expect(await accountsOf()).toEqual([]);
  });

  it("says so when TikTok refuses the code or fails", async () => {
    tiktok.failNext({
      match: /^POST \/v2\/oauth\/token\/$/,
      status: 400,
      code: "invalid_grant",
      message: "Authorization code is expired.",
    });
    expectRefused(await connect(), "TikTok refused the sign-in");

    tiktok.failNext({ match: /^GET \/v2\/user\/info\/$/, ...TIKTOK_ERRORS.internalError });
    expectRefused(await connect(), "TikTok didn't answer as expected");
    expect(await accountsOf()).toEqual([]);
  });

  it("refuses an admin who lost the right to connect accounts meanwhile", async () => {
    const path = await consent(await authorizeUrl());
    await testDb().user.update({ where: { id: admin.id }, data: { role: "MANAGER" } });
    expectRefused(await callback(path, adminCookie), "no longer have permission");
    expect(await accountsOf()).toEqual([]);
  });

  it("never writes codes, states or tokens to the logs", async () => {
    const lines: string[] = [];
    const logged = await buildTestApp({
      tiktokBaseUrl: tiktok.url,
      logger: createLogger({
        level: "trace",
        name: "oauth-tiktok-test",
        destination: { write: (line: string) => void lines.push(line) },
      }),
    });
    try {
      const response = await logged.app.inject({
        method: "GET",
        url: `/v1/oauth/tiktok/start?clientId=${client.id}`,
        headers: browserHeaders(adminCookie),
      });
      const url = new URL(response.json<OAuthStartResponse>().authorizeUrl);
      const path = await consent(url.toString());
      const returned = new URL(path, "http://api.test");
      const landed = await logged.app.inject({
        method: "GET",
        url: path,
        headers: { cookie: adminCookie },
      });
      expect(landed.statusCode).toBe(302);
      const [account] = await accountsOf();
      expect(account).toBeDefined();

      const text = lines.join("\n");
      expect(text).toContain("/v1/oauth/tiktok/callback");
      for (const secret of [
        url.searchParams.get("state"),
        url.searchParams.get("code_challenge"),
        returned.searchParams.get("code"),
        ...tiktok.state.accessTokens.keys(),
        ...tiktok.state.refreshTokens.keys(),
      ]) {
        expect(secret).toBeTruthy();
        expect(text).not.toContain(secret);
      }
    } finally {
      await logged.close();
    }
  });
});

describe("POST /v1/social-accounts/:id/check on a TikTok account", () => {
  function check(id: string) {
    return t.app.inject({
      method: "POST",
      url: `/v1/social-accounts/${id}/check`,
      headers: browserHeaders(adminCookie),
    });
  }

  it("asks TikTok's user info whether the token still works", async () => {
    expectConnected(await connect());
    const [account] = await accountsOf();
    tiktok.reset();

    const ok = await check(account!.id);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json<SocialAccountDto>().status).toBe("ACTIVE");
    expect(tiktok.sequence()).toEqual(["GET /v2/user/info/"]);

    // The creator removed the app: TikTok refuses the token, which was nowhere near expiring.
    tiktok.state.revoked.add(t.deps.tokenCipher.decrypt(account!.accessTokenEnc));
    const revoked = await check(account!.id);
    expect(revoked.json<SocialAccountDto>().status).toBe("REVOKED");
  });

  it("leaves a lapsed access token to the refresh, and answers 503 when TikTok can't be asked", async () => {
    expectConnected(await connect());
    const [account] = await accountsOf();
    tiktok.reset();

    // Past the 24-hour access token, inside the year of the refresh token: tick.tokens renews it.
    t.clock.advance(TIKTOK_TOKEN_RULES.accessTokenTtlSec * SECOND_MS + HOUR_MS);
    adminCookie = await sessionCookieFor(admin, { now: t.clock.now() });
    const lapsed = await check(account!.id);
    expect(lapsed.json<SocialAccountDto>().status).toBe("ACTIVE");
    expect(tiktok.calls).toEqual([]);

    t.clock.set(Date.now());
    adminCookie = await sessionCookieFor(admin, { now: t.clock.now() });
    tiktok.failNext({ match: /user\/info/, ...TIKTOK_ERRORS.internalError });
    const down = await check(account!.id);
    expect(down.statusCode, down.body).toBe(503);
    const stored = await testDb().socialAccount.findUniqueOrThrow({ where: { id: account!.id } });
    expect(stored.status).toBe("ACTIVE");
  });
});

describe("tick.tokens refreshing TikTok tokens", () => {
  const REFRESH_TOKEN = "rft.seeded-refresh-token";

  async function seedAccount(
    fields: Partial<Pick<SocialAccount, "tokenExpiresAt" | "refreshExpiresAt" | "scopes">> & {
      refreshToken?: string | null;
    } = {},
  ): Promise<SocialAccount> {
    const now = t.clock.now().getTime();
    const { refreshToken = REFRESH_TOKEN, ...rest } = fields;
    return testDb().socialAccount.create({
      data: {
        clientId: client.id,
        platform: "TIKTOK",
        externalId: FAKE_TIKTOK_USER.openId,
        handle: FAKE_TIKTOK_USER.username,
        accessTokenEnc: t.deps.tokenCipher.encrypt("act.seeded-access-token"),
        refreshTokenEnc: refreshToken === null ? null : t.deps.tokenCipher.encrypt(refreshToken),
        tokenExpiresAt: new Date(now + HOUR_MS),
        refreshExpiresAt: new Date(now + 200 * DAY_MS),
        scopes: [...TIKTOK_SCOPES],
        status: "ACTIVE",
        isPrimary: true,
        meta: { openId: FAKE_TIKTOK_USER.openId, username: FAKE_TIKTOK_USER.username },
        ...rest,
      },
    });
  }

  async function tick() {
    const result = (await tickTokensProcessor(
      {
        id: "tick.tokens-test",
        name: "tick.tokens",
        data: {},
        attemptsMade: 0,
        opts: { attempts: 1 },
      },
      t.deps,
    )) as { tiktok: unknown };
    return result.tiktok;
  }

  async function alerts(): Promise<AlertPayload[]> {
    const rows = await testDb().realtimeEvent.findMany({
      where: { type: "alert" },
      orderBy: { id: "asc" },
    });
    return rows.map((row) => row.payload as AlertPayload);
  }

  it("refreshes an access token within 2 hours of expiry with the refresh grant", async () => {
    const seeded = await seedAccount();
    const now = t.clock.now().getTime();
    expect(await tick()).toEqual({ refreshed: 1, deactivated: 0, warned: 0, skipped: 0 });

    expect(tiktok.sequence()).toEqual(["POST /v2/oauth/token/"]);
    expect(tiktok.calls[0]!.body).toEqual({
      client_key: FAKE_TIKTOK_APP.clientKey,
      client_secret: FAKE_TIKTOK_APP.clientSecret,
      grant_type: "refresh_token",
      refresh_token: REFRESH_TOKEN,
    });
    const account = await testDb().socialAccount.findUniqueOrThrow({ where: { id: seeded.id } });
    const [access] = [...tiktok.state.accessTokens.keys()];
    const [refresh] = [...tiktok.state.refreshTokens.keys()];
    expect(account.status).toBe("ACTIVE");
    expect(t.deps.tokenCipher.decrypt(account.accessTokenEnc)).toBe(access);
    // TikTok rotated the refresh token: the new one is stored, encrypted.
    expect(account.refreshTokenEnc).toMatch(/^v1:/);
    expect(t.deps.tokenCipher.decrypt(account.refreshTokenEnc!)).toBe(refresh);
    near(account.tokenExpiresAt, now + TIKTOK_TOKEN_RULES.accessTokenTtlSec * SECOND_MS);
    expect(account.lastCheckedAt).toEqual(t.clock.now());
    expect(await alerts()).toEqual([]);

    // Fresh for another day: the next tick leaves it alone.
    tiktok.reset();
    expect(await tick()).toEqual({ refreshed: 0, deactivated: 0, warned: 0, skipped: 0 });
    expect(tiktok.calls).toEqual([]);
  });

  it("refreshes a lapsed access token while the refresh token holds, and leaves fresh ones alone", async () => {
    const now = t.clock.now().getTime();
    await seedAccount({ tokenExpiresAt: new Date(now - HOUR_MS) });
    const fresh = await testDb().socialAccount.create({
      data: {
        clientId: client.id,
        platform: "TIKTOK",
        externalId: "open-id-fresh",
        handle: "fresh",
        accessTokenEnc: t.deps.tokenCipher.encrypt("act.fresh"),
        refreshTokenEnc: t.deps.tokenCipher.encrypt("rft.fresh"),
        tokenExpiresAt: new Date(now + 3 * HOUR_MS),
        status: "ACTIVE",
      },
    });
    expect(await tick()).toMatchObject({ refreshed: 1 });
    expect(tiktok.calls).toHaveLength(1);
    const untouched = await testDb().socialAccount.findUniqueOrThrow({ where: { id: fresh.id } });
    expect(untouched.accessTokenEnc).toBe(fresh.accessTokenEnc);
  });

  it("marks the account EXPIRED with a token_expiring alert when TikTok refuses the refresh", async () => {
    const seeded = await seedAccount();
    tiktok.controls.refuseRefresh = true;
    expect(await tick()).toEqual({ refreshed: 0, deactivated: 1, warned: 0, skipped: 0 });
    const account = await testDb().socialAccount.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(account.status).toBe("EXPIRED");
    expect(account.accessTokenEnc).toBe(seeded.accessTokenEnc);
    expect(await alerts()).toEqual([
      expect.objectContaining({
        kind: "token_expiring",
        entityType: "SocialAccount",
        entityId: seeded.id,
        clientId: client.id,
        message: expect.stringContaining(
          `TikTok account @${FAKE_TIKTOK_USER.username} is expired`,
        ) as string,
      }),
    ]);
    // No longer ACTIVE: nothing asks TikTok about it again.
    tiktok.reset();
    await tick();
    expect(tiktok.calls).toEqual([]);
  });

  it("marks the account EXPIRED without asking TikTok once its refresh token has lapsed", async () => {
    const now = t.clock.now().getTime();
    const seeded = await seedAccount({ refreshExpiresAt: new Date(now - DAY_MS) });
    expect(await tick()).toMatchObject({ deactivated: 1 });
    expect(tiktok.calls).toEqual([]);
    expect(
      (await testDb().socialAccount.findUniqueOrThrow({ where: { id: seeded.id } })).status,
    ).toBe("EXPIRED");
    expect((await alerts())[0]?.message).toContain("refresh token expired");
  });

  it("waits for an account without a refresh token until its access token lapses", async () => {
    const seeded = await seedAccount({ refreshToken: null });
    expect(await tick()).toEqual({ refreshed: 0, deactivated: 0, warned: 0, skipped: 0 });
    t.clock.advance(2 * HOUR_MS);
    expect(await tick()).toMatchObject({ deactivated: 1 });
    expect(
      (await testDb().socialAccount.findUniqueOrThrow({ where: { id: seeded.id } })).status,
    ).toBe("EXPIRED");
    expect(tiktok.calls).toEqual([]);
  });

  it("leaves the account for the next tick when TikTok is unreachable", async () => {
    const seeded = await seedAccount();
    tiktok.failNext({ match: /oauth\/token/, ...TIKTOK_ERRORS.internalError });
    expect(await tick()).toEqual({ refreshed: 0, deactivated: 0, warned: 0, skipped: 1 });
    const account = await testDb().socialAccount.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(account).toMatchObject({ status: "ACTIVE", accessTokenEnc: seeded.accessTokenEnc });
    expect(await alerts()).toEqual([]);
    expect(await tick()).toMatchObject({ refreshed: 1 });
  });

  it("warns on refresh when the sign-in itself runs out within a week", async () => {
    await seedAccount();
    // The refresh token's year runs from the sign-in: this one has 3 days left.
    tiktok.state.refreshTokens.set(REFRESH_TOKEN, {
      openId: FAKE_TIKTOK_USER.openId,
      scopes: [...TIKTOK_SCOPES],
      expiresAt: t.clock.now().getTime() + 3 * DAY_MS,
    });
    expect(await tick()).toEqual({ refreshed: 1, deactivated: 0, warned: 1, skipped: 0 });
    expect(await alerts()).toEqual([
      expect.objectContaining({
        kind: "token_expiring",
        message: expect.stringContaining("runs out in 3 days") as string,
      }),
    ]);
  });

  it("serialises the renewals of one account: TikTok rotates the refresh token, so a race would expire it", async () => {
    const seeded = await seedAccount();
    // Two publishes renewing the token TikTok refused them, at the same time.
    const renewals = await Promise.all([
      renewTikTokToken(t.deps, seeded.id, { force: true }),
      renewTikTokToken(t.deps, seeded.id, { force: true }),
    ]);
    expect(renewals).toEqual(["refreshed", "refreshed"]);
    // The second went out with the refresh token the first one got back, never the spent one.
    const sent = tiktok.calls.map((call) => (call.body as { refresh_token: string }).refresh_token);
    expect(sent).toHaveLength(2);
    expect(sent).toContain(REFRESH_TOKEN);
    expect(new Set(sent).size).toBe(2);
    const account = await testDb().socialAccount.findUniqueOrThrow({ where: { id: seeded.id } });
    expect(account.status).toBe("ACTIVE");
    expect(t.deps.tokenCipher.decrypt(account.refreshTokenEnc!)).toBe(
      [...tiktok.state.refreshTokens.keys()].at(-1),
    );
    expect(await alerts()).toEqual([]);

    // A tick right behind them finds the token fresh again and leaves it alone.
    tiktok.reset();
    expect(await tick()).toEqual({ refreshed: 0, deactivated: 0, warned: 0, skipped: 0 });
    expect(tiktok.calls).toEqual([]);
  });

  it("renews on demand only what is due, unless TikTok refused the token", async () => {
    const now = t.clock.now().getTime();
    const fresh = await seedAccount({ tokenExpiresAt: new Date(now + 5 * HOUR_MS) });
    expect(await renewTikTokToken(t.deps, fresh.id, { force: false })).toBe("untouched");
    expect(tiktok.calls).toEqual([]);
    expect(await renewTikTokToken(t.deps, fresh.id, { force: true })).toBe("refreshed");
    expect(tiktok.sequence()).toEqual(["POST /v2/oauth/token/"]);

    // TikTok out of reach: the account is left as it was; TikTok refusing: it is EXPIRED.
    tiktok.failNext({ match: /oauth\/token/, ...TIKTOK_ERRORS.internalError });
    expect(await renewTikTokToken(t.deps, fresh.id, { force: true })).toBe("unreachable");
    tiktok.controls.refuseRefresh = true;
    expect(await renewTikTokToken(t.deps, fresh.id, { force: true })).toBe("deactivated");
    expect(
      (await testDb().socialAccount.findUniqueOrThrow({ where: { id: fresh.id } })).status,
    ).toBe("EXPIRED");
    // No longer ACTIVE: nothing is renewed until it is reconnected.
    expect(await renewTikTokToken(t.deps, fresh.id, { force: true })).toBe("untouched");
  });

  it("refreshes nothing without a TikTok app", async () => {
    const bare = await buildTestApp({ clock: t.clock });
    try {
      await seedAccount();
      expect(await refreshTikTokTokens(bare.deps)).toEqual({
        refreshed: 0,
        deactivated: 0,
        warned: 0,
        skipped: 1,
      });
      expect(tiktok.calls).toEqual([]);
    } finally {
      await bare.close();
    }
  });
});
