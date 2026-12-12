import {
  AUDIT_ACTIONS,
  SESSION_COOKIE_NAME,
  type TeamDirectoryResponse,
  type UserListResponse,
} from "@enmo/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../../src/lib/clock";
import { sha256 } from "../../src/lib/tokens";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser, type TestUser } from "../helpers/factories";

/*
 * POST /auth/delete-account: a person deletes their own account from the account menu (the App
 * Store asks that it can be done in the app). What said who they were is erased and they are signed
 * out everywhere; their work stays with the team under "Deleted user", and the account never comes
 * back.
 */

let t: TestApp;
let admin: TestUser;
let adminCookie: string;

// An app of its own for each test: the per-person password limit counts in the app's memory.
beforeEach(async () => {
  t = await buildTestApp();
  admin = await createUser({ role: "ADMIN", name: "Ada Admin" });
  adminCookie = await sessionCookieFor(admin, { now: t.clock.now() });
});

afterEach(async () => {
  await t.close();
});

const post = (url: string, payload: object, cookie?: string) =>
  t.app.inject({ method: "POST", url: `/v1${url}`, headers: browserHeaders(cookie), payload });
const get = (url: string, cookie: string) =>
  t.app.inject({ method: "GET", url: `/v1${url}`, headers: browserHeaders(cookie) });
const patchUser = (id: string, payload: object) =>
  t.app.inject({
    method: "PATCH",
    url: `/v1/users/${id}`,
    headers: browserHeaders(adminCookie),
    payload,
  });

const deleteAccount = (cookie: string, password: string) =>
  post("/auth/delete-account", { password }, cookie);
const me = (cookie: string) => get("/auth/me", cookie);
const login = (email: string, password: string) => post("/auth/login", { email, password });

const deletedEmail = (user: { id: string }) => `deleted-${user.id}@deleted.invalid`;
const inAWeek = () => new Date(t.clock.now().getTime() + 7 * DAY_MS);

/** A pending invite, straight into the table. */
const pendingInvite = (email: string, invitedById = admin.id) =>
  testDb().invite.create({
    data: {
      email,
      role: "EDITOR",
      tokenHash: sha256(`invite-${email}-${invitedById}`),
      invitedById,
      expiresAt: inAWeek(),
    },
  });

/** A reset link that still works, straight into the table. */
const liveResetLink = (userId: string, createdById = admin.id) =>
  testDb().passwordReset.create({
    data: {
      userId,
      createdById,
      tokenHash: sha256(`reset-${userId}-${createdById}`),
      expiresAt: inAWeek(),
    },
  });

const selfDeletions = () =>
  testDb().auditLog.findMany({ where: { action: AUDIT_ACTIONS.userDeletedSelf } });

describe("POST /v1/auth/delete-account", () => {
  it("erases who they were, signs them out everywhere and keeps their work", async () => {
    const sara = await createUser({ role: "EDITOR", name: "Sara Haddad" });
    await testDb().user.update({
      where: { id: sara.id },
      data: { phone: "+20 100 123 4567", language: "ar", passwordResetRequestedAt: t.clock.now() },
    });
    const client = await createClient();
    await testDb().client.update({ where: { id: client.id }, data: { createdById: sara.id } });
    await liveResetLink(sara.id);
    const invite = await pendingInvite(sara.email);
    const cookie = await sessionCookieFor(sara, { now: t.clock.now() });
    const elsewhere = await sessionCookieFor(sara, { now: t.clock.now() });

    const response = await deleteAccount(cookie, sara.password);
    expect(response.statusCode).toBe(204);
    expect(response.cookies.find(({ name }) => name === SESSION_COOKIE_NAME)).toMatchObject({
      value: "",
      path: "/",
      maxAge: 0,
    });

    const row = await testDb().user.findUniqueOrThrow({ where: { id: sara.id } });
    expect(row).toMatchObject({
      name: "Deleted user",
      email: deletedEmail(sara),
      phone: "",
      language: null,
      passwordResetRequestedAt: null,
      isActive: false,
      deletedAt: t.clock.now(),
    });
    expect(row.passwordHash).not.toBe(sara.passwordHash);
    expect(row.passwordHash).not.toMatch(/^\$argon2/);

    // Signed out on every device; no way back in through a link or an invite.
    expect((await me(cookie)).statusCode).toBe(401);
    expect((await me(elsewhere)).statusCode).toBe(401);
    expect(await testDb().session.count({ where: { userId: sara.id } })).toBe(0);
    expect(await testDb().passwordReset.count({ where: { userId: sara.id } })).toBe(0);
    expect(await testDb().invite.findUniqueOrThrow({ where: { id: invite.id } })).toMatchObject({
      email: deletedEmail(sara),
      revokedAt: t.clock.now(),
    });

    // Their work stays with the team, under a name that is no one's.
    expect(
      await testDb().client.findUniqueOrThrow({
        where: { id: client.id },
        select: { createdById: true },
      }),
    ).toEqual({ createdById: sara.id });
    const directory = (await get("/users/directory", adminCookie)).json<TeamDirectoryResponse>();
    expect(directory.items.find(({ id }) => id === sara.id)).toEqual({
      id: sara.id,
      name: "Deleted user",
      role: "EDITOR",
      isActive: false,
      phone: "",
    });

    const [audit, ...more] = await selfDeletions();
    expect(more).toEqual([]);
    expect(audit).toMatchObject({
      actorId: sara.id,
      entityType: "User",
      entityId: sara.id,
      ip: null,
      data: { sessionsRevoked: 2, invitesToThemRevoked: 1 },
    });
    const written = JSON.stringify(audit);
    for (const personal of ["Sara", sara.email, "+20 100"]) {
      expect(written).not.toContain(personal);
    }
  });

  it("takes a wrong password as a field error, not a lost session, and changes nothing", async () => {
    const sara = await createUser({ role: "EDITOR", name: "Sara Haddad" });
    const cookie = await sessionCookieFor(sara, { now: t.clock.now() });

    const response = await deleteAccount(cookie, "definitely-not-it");
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "VALIDATION_FAILED", details: { issues: [{ path: "password" }] } },
    });
    expect((await me(cookie)).statusCode).toBe(200);
    expect(await testDb().user.findUniqueOrThrow({ where: { id: sara.id } })).toMatchObject({
      name: "Sara Haddad",
      email: sara.email,
      isActive: true,
      deletedAt: null,
    });
    expect(await selfDeletions()).toEqual([]);

    expect((await post("/auth/delete-account", {}, cookie)).statusCode).toBe(400);
  });

  it("refuses the only active admin, and lets an admin go while another remains", async () => {
    await createUser({ role: "ADMIN", isActive: false });

    const refused = await deleteAccount(adminCookie, admin.password);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      error: {
        code: "CONFLICT",
        message:
          "You're the only admin. Make someone else an admin first, then delete your account.",
      },
    });
    expect((await me(adminCookie)).statusCode).toBe(200);
    expect(await testDb().user.findUniqueOrThrow({ where: { id: admin.id } })).toMatchObject({
      isActive: true,
      deletedAt: null,
    });

    // With a second admin, the first may go; the invites and reset links they made stop working.
    const other = await createUser({ role: "ADMIN" });
    const editor = await createUser({ role: "EDITOR" });
    const sent = await pendingInvite("new.editor@enmo.test");
    await liveResetLink(editor.id);

    expect((await deleteAccount(adminCookie, admin.password)).statusCode).toBe(204);
    expect((await me(adminCookie)).statusCode).toBe(401);
    expect(await testDb().invite.findUniqueOrThrow({ where: { id: sent.id } })).toMatchObject({
      email: "new.editor@enmo.test",
      revokedAt: t.clock.now(),
    });
    expect(
      await testDb().passwordReset.findFirstOrThrow({ where: { userId: editor.id } }),
    ).toMatchObject({ createdById: admin.id, revokedAt: t.clock.now() });
    const [audit] = await selfDeletions();
    expect(audit?.data).toMatchObject({ invitesRevoked: [sent.id], resetLinksRevoked: 1 });

    // The one left is now the only admin, and is held back in turn.
    const otherCookie = await sessionCookieFor(other, { now: t.clock.now() });
    expect((await deleteAccount(otherCookie, other.password)).statusCode).toBe(409);
  });

  it("can never be reactivated or changed, and leaves the admins' list", async () => {
    const sara = await createUser({ role: "EDITOR" });
    const cookie = await sessionCookieFor(sara, { now: t.clock.now() });
    expect((await deleteAccount(cookie, sara.password)).statusCode).toBe(204);

    for (const change of [{ isActive: true }, { role: "MANAGER" }]) {
      const response = await patchUser(sara.id, change);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        error: { code: "CONFLICT", message: "Deleted accounts can't be reactivated or changed" },
      });
    }
    expect(await testDb().user.findUniqueOrThrow({ where: { id: sara.id } })).toMatchObject({
      role: "EDITOR",
      isActive: false,
    });

    const users = (await get("/users", adminCookie)).json<UserListResponse>();
    expect(users.items.map(({ id }) => id)).toEqual([admin.id]);
  });

  it("can't be signed in to, by the old email or the new address, and frees the old email", async () => {
    const sara = await createUser({ role: "EDITOR" });
    const cookie = await sessionCookieFor(sara, { now: t.clock.now() });
    expect((await deleteAccount(cookie, sara.password)).statusCode).toBe(204);

    expect((await login(sara.email, sara.password)).statusCode).toBe(401);
    expect((await login(deletedEmail(sara), sara.password)).statusCode).toBe(401);

    const invited = await post("/invites", { email: sara.email, role: "EDITOR" }, adminCookie);
    expect(invited.statusCode).toBe(201);
  });
});
