import { Writable } from "node:stream";
import {
  AUDIT_ACTIONS,
  PASSWORD_RESET_TTL_MINUTES,
  type CreatePasswordResetResponse,
  type PasswordResetListResponse,
  type PasswordResetState,
} from "@enmo/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MINUTE_MS } from "../../src/lib/clock";
import { createLogger } from "../../src/lib/logger";
import { sha256 } from "../../src/lib/tokens";
import { createServerPasswordReset } from "../../src/services/password-resets";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createUser, type TestUser } from "../helpers/factories";

/*
 * Forgotten passwords (services/password-resets.ts): asking from the sign-in page, the admin's
 * one-time link, and using it. Each `describe` is one of the promises in that file's header.
 */

const NEW_PASSWORD = "a-brand-new-passphrase";

let t: TestApp;
let admin: TestUser;
let adminCookie: string;
let sara: TestUser;

// An app of its own for each test: the per-address limits count in the app's memory.
beforeEach(async () => {
  t = await buildTestApp();
  admin = await createUser({
    role: "ADMIN",
    name: "Ada Admin",
    password: "the-admins-own-passphrase",
  });
  adminCookie = await sessionCookieFor(admin, { now: t.clock.now(), ttlDays: 365 });
  sara = await createUser({ role: "EDITOR", name: "Sara Haddad" });
});

afterEach(async () => {
  await t.close();
});

const post = (url: string, payload: object, cookie?: string, app: TestApp = t) =>
  app.app.inject({ method: "POST", url: `/v1${url}`, headers: browserHeaders(cookie), payload });

const forgot = (email: string) => post("/auth/password/forgot", { email });

const makeLink = (userId: string, currentPassword = admin.password, cookie = adminCookie) =>
  post(`/users/${userId}/password-reset`, { currentPassword }, cookie);

async function link(userId: string = sara.id): Promise<{ token: string; expiresAt: string }> {
  const response = await makeLink(userId);
  if (response.statusCode !== 201) throw new Error(`link: ${response.statusCode} ${response.body}`);
  const { resetPath, expiresAt } = response.json<CreatePasswordResetResponse>();
  return { token: resetPath.split("#")[1]!, expiresAt };
}

const preview = (token: string) => post("/auth/password/reset/preview", { token });
const reset = (token: string, password = NEW_PASSWORD) =>
  post("/auth/password/reset", { token, password });
const login = (email: string, password: string) => post("/auth/login", { email, password });

async function open(): Promise<PasswordResetState[]> {
  const response = await t.app.inject({
    method: "GET",
    url: "/v1/users/password-resets",
    headers: browserHeaders(adminCookie),
  });
  expect(response.statusCode).toBe(200);
  return response.json<PasswordResetListResponse>().items;
}

const audits = (action: string) =>
  testDb().auditLog.findMany({ where: { action }, orderBy: { createdAt: "asc" } });

describe("the whole way: ask, link, new password", () => {
  it("lets the person back in with the new password only, and signs out every old session", async () => {
    const phone = await sessionCookieFor(sara, { now: t.clock.now(), ttlDays: 30 });
    const laptop = await sessionCookieFor(sara, { now: t.clock.now(), ttlDays: 30 });

    expect((await forgot(`  ${sara.email.toUpperCase()} `)).statusCode).toBe(204);
    expect(await open()).toEqual([
      {
        userId: sara.id,
        name: "Sara Haddad",
        requestedAt: t.clock.now().toISOString(),
        link: null,
      },
    ]);

    const { token, expiresAt } = await link();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Date.parse(expiresAt) - t.clock.now().getTime()).toBe(
      PASSWORD_RESET_TTL_MINUTES * MINUTE_MS,
    );
    // The request is answered; what is open now is the link, never its secret.
    const state = await open();
    expect(state).toEqual([
      {
        userId: sara.id,
        name: "Sara Haddad",
        requestedAt: null,
        link: { expiresAt, createdBy: "Ada Admin" },
      },
    ]);
    expect(JSON.stringify(state)).not.toContain(token);

    const shown = await preview(token);
    expect(shown.json()).toEqual({ name: "Sara Haddad", email: sara.email, expiresAt });

    const done = await reset(token);
    expect(done.statusCode).toBe(204);
    expect(done.headers["set-cookie"]).toBeUndefined();

    expect((await login(sara.email, sara.password)).statusCode).toBe(401);
    expect((await login(sara.email, NEW_PASSWORD)).statusCode).toBe(200);
    for (const cookie of [phone, laptop]) {
      const me = await t.app.inject({
        method: "GET",
        url: "/v1/auth/me",
        headers: browserHeaders(cookie),
      });
      expect(me.statusCode).toBe(401);
    }
    expect(await open()).toEqual([]);
  });

  it("records who made the link and that it was used", async () => {
    const { token } = await link();
    await reset(token);
    const [made] = await audits(AUDIT_ACTIONS.userPasswordResetLink);
    expect(made).toMatchObject({
      actorId: admin.id,
      entityId: sara.id,
      data: { email: sara.email, source: "admin", superseded: 0 },
    });
    const [used] = await audits(AUDIT_ACTIONS.authPasswordReset);
    expect(used).toMatchObject({ actorId: sara.id, data: { madeById: admin.id } });
    expect(JSON.stringify([made, used])).not.toContain(token);
  });
});

describe("asking tells nobody whether an account exists", () => {
  it("answers and records the same for a known, an unknown and a deactivated email", async () => {
    const gone = await createUser({ isActive: false });
    const answers = [
      await forgot(sara.email),
      await forgot("nobody@enmo.test"),
      await forgot(gone.email),
    ];
    for (const answer of answers) {
      expect(answer.statusCode).toBe(204);
      expect(answer.body).toBe("");
    }
    expect((await audits(AUDIT_ACTIONS.authPasswordResetRequest)).length).toBe(3);
    // Only the real, active account shows up for an admin.
    expect((await open()).map(({ userId }) => userId)).toEqual([sara.id]);
  });

  it("changes nothing by itself: the old password and sessions still work", async () => {
    const cookie = await sessionCookieFor(sara, { now: t.clock.now(), ttlDays: 30 });
    await forgot(sara.email);
    expect((await login(sara.email, sara.password)).statusCode).toBe(200);
    const me = await t.app.inject({
      method: "GET",
      url: "/v1/auth/me",
      headers: browserHeaders(cookie),
    });
    expect(me.statusCode).toBe(200);
    // Signed in since: nobody is waiting any more.
    expect(await open()).toEqual([]);
  });

  it("is limited per account, with the same answer for an unknown email", async () => {
    const limited = await buildTestApp();
    try {
      for (const email of [sara.email, "nobody-limited@enmo.test"]) {
        const ask = () => post("/auth/password/forgot", { email }, undefined, limited);
        for (let count = 0; count < 3; count += 1) expect((await ask()).statusCode).toBe(204);
        expect((await ask()).statusCode).toBe(429);
      }
    } finally {
      await limited.close();
    }
  });
});

describe("only an admin makes a link, with their own password, for someone else", () => {
  it("refuses a wrong password as a field error, makes nothing, and records the refusal", async () => {
    const response = await makeLink(sara.id, "not-the-admins-password");
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { details: { issues: [{ path: "currentPassword" }] } },
    });
    expect(await testDb().passwordReset.count()).toBe(0);
    expect(await audits(AUDIT_ACTIONS.userPasswordResetRefused)).toMatchObject([
      { actorId: admin.id, entityId: sara.id },
    ]);
  });

  it("refuses managers and editors, and anyone signed out", async () => {
    for (const role of ["MANAGER", "EDITOR"] as const) {
      const user = await createUser({ role });
      const cookie = await sessionCookieFor(user, { now: t.clock.now(), ttlDays: 30 });
      expect((await makeLink(sara.id, user.password, cookie)).statusCode).toBe(403);
    }
    const signedOut = await post(`/users/${sara.id}/password-reset`, { currentPassword: "x" });
    expect(signedOut.statusCode).toBe(401);
    expect(await testDb().passwordReset.count()).toBe(0);
  });

  it("refuses the admin's own account, a deactivated one and an unknown one", async () => {
    expect((await makeLink(admin.id)).statusCode).toBe(409);
    const gone = await createUser({ isActive: false });
    expect((await makeLink(gone.id)).statusCode).toBe(409);
    expect((await makeLink("no-such-user")).statusCode).toBe(404);
  });

  it("throttles guesses of the admin's password", async () => {
    const limited = await buildTestApp();
    try {
      const guess = () =>
        post(
          `/users/${sara.id}/password-reset`,
          { currentPassword: "guess" },
          adminCookie,
          limited,
        );
      for (let count = 0; count < 5; count += 1) expect((await guess()).statusCode).toBe(400);
      expect((await guess()).statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });
});

describe("the link works once, for an hour, and stops when it should", () => {
  /** Every way a link can be dead answers exactly like a link that never was. */
  async function expectDead(token: string) {
    const unknown = await preview("never-a-real-token");
    for (const response of [await preview(token), await reset(token)]) {
      expect(response.statusCode).toBe(404);
      expect(response.json<{ error: { message: string } }>().error.message).toBe(
        unknown.json<{ error: { message: string } }>().error.message,
      );
    }
    expect((await login(sara.email, sara.password)).statusCode).toBe(200);
  }

  it("keeps only the secret's hash", async () => {
    const { token } = await link();
    const row = await testDb().passwordReset.findFirstOrThrow();
    expect(row.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("can't be used twice, not even at the same moment", async () => {
    const { token } = await link();
    const results = await Promise.all([
      reset(token, "first-new-passphrase"),
      reset(token, "other-new-passphrase"),
    ]);
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([204, 404]);
    expect((await reset(token)).statusCode).toBe(404);
  });

  it("survives being looked at, and a password that is too short", async () => {
    const { token } = await link();
    expect((await preview(token)).statusCode).toBe(200);
    expect((await preview(token)).statusCode).toBe(200);
    expect((await reset(token, "short")).statusCode).toBe(400);
    expect((await reset(token)).statusCode).toBe(204);
  });

  it("expires after an hour", async () => {
    const { token } = await link();
    t.clock.advance(PASSWORD_RESET_TTL_MINUTES * MINUTE_MS);
    await expectDead(token);
  });

  it("stops when a newer link is made", async () => {
    const first = await link();
    const second = await link();
    await expectDead(first.token);
    expect((await reset(second.token)).statusCode).toBe(204);
  });

  it("leaves one working link when two admins make one at once", async () => {
    const other = await createUser({ role: "ADMIN" });
    const otherCookie = await sessionCookieFor(other, { now: t.clock.now(), ttlDays: 30 });
    const made = await Promise.all([
      makeLink(sara.id),
      makeLink(sara.id, other.password, otherCookie),
    ]);
    expect(made.map(({ statusCode }) => statusCode)).toEqual([201, 201]);
    expect(await testDb().passwordReset.count({ where: { revokedAt: null } })).toBe(1);
  });

  it("stops when an admin cancels it", async () => {
    const { token } = await link();
    const cancelled = await t.app.inject({
      method: "DELETE",
      url: `/v1/users/${sara.id}/password-reset`,
      headers: browserHeaders(adminCookie),
    });
    expect(cancelled.statusCode).toBe(204);
    await expectDead(token);
    expect(await open()).toEqual([]);
  });

  it("stops when the person changes their password themself", async () => {
    const { token } = await link();
    const cookie = await sessionCookieFor(sara, { now: t.clock.now(), ttlDays: 30 });
    const changed = await post(
      "/auth/password",
      { currentPassword: sara.password, newPassword: "changed-it-myself-ok" },
      cookie,
    );
    expect(changed.statusCode).toBe(204);
    expect((await preview(token)).statusCode).toBe(404);
    expect((await reset(token)).statusCode).toBe(404);
  });

  it("stops for good when the person is deactivated", async () => {
    const { token } = await link();
    const patch = (isActive: boolean) =>
      t.app.inject({
        method: "PATCH",
        url: `/v1/users/${sara.id}`,
        headers: browserHeaders(adminCookie),
        payload: { isActive },
      });
    expect((await patch(false)).statusCode).toBe(200);
    expect((await reset(token)).statusCode).toBe(404);
    expect((await patch(true)).statusCode).toBe(200);
    await expectDead(token);
  });

  it.each([{ role: "EDITOR" }, { isActive: false }])(
    "stops when the admin who made it becomes %j",
    async (change) => {
      const leaving = await createUser({ role: "ADMIN" });
      const cookie = await sessionCookieFor(leaving, { now: t.clock.now(), ttlDays: 30 });
      const made = await makeLink(sara.id, leaving.password, cookie);
      const token = made.json<CreatePasswordResetResponse>().resetPath.split("#")[1]!;
      const offboarded = await t.app.inject({
        method: "PATCH",
        url: `/v1/users/${leaving.id}`,
        headers: browserHeaders(adminCookie),
        payload: change,
      });
      expect(offboarded.statusCode).toBe(200);
      await expectDead(token);
    },
  );

  it("is refused at use even if the admin lost the right without the link being revoked", async () => {
    const { token } = await link();
    await testDb().user.update({ where: { id: admin.id }, data: { role: "MANAGER" } });
    await expectDead(token);
  });
});

describe("the secret stays out of addresses and logs", () => {
  it("sits after the # and is never written to the log", async () => {
    const lines: string[] = [];
    const destination = new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const logged = await buildTestApp({
      logger: createLogger({ level: "trace", name: "test", destination }),
    });
    try {
      const made = await post(
        `/users/${sara.id}/password-reset`,
        { currentPassword: admin.password },
        adminCookie,
        logged,
      );
      const { resetPath } = made.json<CreatePasswordResetResponse>();
      const token = resetPath.split("#")[1]!;
      expect(resetPath.split("#")[0]).toBe("/reset-password");
      await post("/auth/password/reset/preview", { token }, undefined, logged);
      await post("/auth/password/reset", { token, password: NEW_PASSWORD }, undefined, logged);
      const text = lines.join("");
      expect(text).toContain("/v1/auth/password/reset");
      for (const secret of [token, NEW_PASSWORD, admin.password]) {
        expect(text).not.toContain(secret);
      }
    } finally {
      await logged.close();
    }
  });
});

describe("the server's own command", () => {
  it("makes a link for an admin nobody else can help, recorded as made by the server", async () => {
    const made = await createServerPasswordReset(t.app.deps, admin.email);
    const token = made.resetPath.split("#")[1]!;
    expect((await reset(token)).statusCode).toBe(204);
    expect((await login(admin.email, NEW_PASSWORD)).statusCode).toBe(200);
    expect(await audits(AUDIT_ACTIONS.userPasswordResetLink)).toMatchObject([
      { actorId: null, entityId: admin.id, data: { source: "server" } },
    ]);
  });

  it("refuses an unknown or deactivated account", async () => {
    const gone = await createUser({ isActive: false });
    await expect(createServerPasswordReset(t.app.deps, "nobody@enmo.test")).rejects.toThrow();
    await expect(createServerPasswordReset(t.app.deps, gone.email)).rejects.toThrow();
  });
});
