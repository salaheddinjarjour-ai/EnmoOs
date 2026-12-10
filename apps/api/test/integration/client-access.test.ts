import type { Client } from "@enmo/db";
import type {
  CampaignDto,
  ClientListItem,
  CreateInviteResponse,
  SessionResponse,
  TeamTaskListResponse,
  UserDto,
} from "@enmo/shared";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser, type TestUser } from "../helpers/factories";

/*
 * Client projects per person (services/client-access.ts, plugins/client-access.ts): an Editor
 * limited to their own client projects sees those and nothing of the others, whichever route they
 * ask through; admins and managers see everything; an admin sets it on the person or on their invite.
 */

let t: TestApp;
let admin: TestUser;
let limited: TestUser;
let mine: Client;
let other: Client;
let cookies: Record<"admin" | "manager" | "limited" | "editor", CookieHeader>;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.now());
  admin = await createUser({ role: "ADMIN" });
  const manager = await createUser({ role: "MANAGER" });
  const editor = await createUser({ role: "EDITOR" });
  limited = await createUser({ role: "EDITOR", name: "Lina Limited" });
  mine = await createClient({ name: "Mine Bakery" });
  other = await createClient({ name: "Other Roastery" });
  await testDb().user.update({ where: { id: limited.id }, data: { clientAccess: "CHOSEN" } });
  await testDb().clientMember.create({ data: { userId: limited.id, clientId: mine.id } });
  cookies = {
    admin: await sessionCookieFor(admin),
    manager: await sessionCookieFor(manager),
    editor: await sessionCookieFor(editor),
    limited: await sessionCookieFor(limited),
  };
});

type Method = NonNullable<InjectOptions["method"]>;

function send(method: Method, url: string, cookie?: CookieHeader, payload?: object) {
  return t.app.inject({ method, url, headers: browserHeaders(cookie), payload });
}

async function clientNames(cookie: CookieHeader): Promise<string[]> {
  const response = await send("GET", "/v1/clients", cookie);
  expect(response.statusCode, response.body).toBe(200);
  return response
    .json<{ items: ClientListItem[] }>()
    .items.map((client) => client.name)
    .sort();
}

function campaignOf(client: Client, name: string) {
  return testDb().campaign.create({
    data: { name, clientId: client.id, createdById: admin.id, status: "BRIEFING" },
  });
}

describe("someone limited to their own client projects", () => {
  it("sees theirs, and another's answers as if it didn't exist", async () => {
    const own = await campaignOf(mine, "Mine — Ramadan");
    const theirs = await campaignOf(other, "Other — Launch");

    expect(await clientNames(cookies.limited)).toEqual(["Mine Bakery"]);
    const campaigns = await send("GET", "/v1/campaigns", cookies.limited);
    expect(campaigns.json<{ items: CampaignDto[] }>().items.map((one) => one.id)).toEqual([own.id]);

    for (const url of [
      `/v1/clients/${other.id}`,
      `/v1/campaigns/${theirs.id}`,
      `/v1/campaigns?clientId=${other.id}`,
      `/v1/conversations?clientId=${other.id}`,
      `/v1/calendar?clientId=${other.id}&from=2026-12-01&to=2026-12-31`,
    ]) {
      const response = await send("GET", url, cookies.limited);
      expect(response.statusCode, `${url}: ${response.body}`).toBe(404);
      expect(response.body).not.toContain("Other Roastery");
    }
    expect((await send("GET", `/v1/campaigns/${own.id}`, cookies.limited)).statusCode).toBe(200);
  });

  it("sees the tasks of their projects, and those given to them or made by them", async () => {
    const task = (title: string, data: object) =>
      testDb().teamTask.create({ data: { title, position: 1, ...data } });
    await task("Mine: shoot the menu", { clientId: mine.id, createdById: admin.id });
    await task("Other: given to Lina", { clientId: other.id, assigneeId: limited.id });
    await task("Other: not hers", { clientId: other.id, createdById: admin.id });
    await task("Office: pay the rent", { createdById: admin.id });
    await task("Office: hers", { createdById: limited.id });
    const shared = await task("Office: shared", { createdById: admin.id });
    await testDb().teamTaskAssignee.create({
      data: { taskId: shared.id, userId: limited.id, position: 0 },
    });

    const response = await send("GET", "/v1/team-tasks", cookies.limited);
    expect(response.statusCode, response.body).toBe(200);
    expect(
      response
        .json<TeamTaskListResponse>()
        .items.map((one) => one.title)
        .sort(),
    ).toEqual(["Mine: shoot the menu", "Office: hers", "Office: shared", "Other: given to Lina"]);
    const all = await send("GET", "/v1/team-tasks", cookies.editor);
    expect(all.json<TeamTaskListResponse>().items).toHaveLength(6);
  });

  it("starts client projects of their own", async () => {
    const created = await send("POST", "/v1/clients", cookies.limited, { name: "Fresh Juice Bar" });
    expect(created.statusCode, created.body).toBe(201);
    expect(await clientNames(cookies.limited)).toEqual(["Fresh Juice Bar", "Mine Bakery"]);
  });
});

describe("admins and managers", () => {
  it("see every client project, as do editors who see all of them", async () => {
    for (const cookie of [cookies.admin, cookies.manager, cookies.editor]) {
      expect(await clientNames(cookie)).toEqual(["Mine Bakery", "Other Roastery"]);
    }
  });
});

describe("PUT /v1/users/:id/clients", () => {
  it("gives and takes projects, and keeps the list when someone sees all of them", async () => {
    const chosen = await send("PUT", `/v1/users/${limited.id}/clients`, cookies.admin, {
      clientAccess: "CHOSEN",
      clientIds: [other.id],
    });
    expect(chosen.statusCode, chosen.body).toBe(200);
    expect(chosen.json<UserDto>()).toMatchObject({ clientAccess: "CHOSEN", clientIds: [other.id] });
    expect(await clientNames(cookies.limited)).toEqual(["Other Roastery"]);

    const all = await send("PUT", `/v1/users/${limited.id}/clients`, cookies.admin, {
      clientAccess: "ALL",
    });
    expect(all.json<UserDto>()).toMatchObject({ clientAccess: "ALL", clientIds: [] });
    expect(await clientNames(cookies.limited)).toEqual(["Mine Bakery", "Other Roastery"]);
    const members = await testDb().clientMember.findMany({ where: { userId: limited.id } });
    expect(members.map((member) => member.clientId)).toEqual([other.id]);

    const audit = await testDb().auditLog.findMany({
      where: { action: "user.client_access", entityId: limited.id },
      orderBy: { createdAt: "asc" },
    });
    expect(audit).toHaveLength(2);
  });

  it("is an admin's to set, and refuses a project that doesn't exist", async () => {
    const editor = await send("PUT", `/v1/users/${limited.id}/clients`, cookies.editor, {
      clientAccess: "ALL",
    });
    expect(editor.statusCode).toBe(403);
    const unknown = await send("PUT", `/v1/users/${limited.id}/clients`, cookies.admin, {
      clientAccess: "CHOSEN",
      clientIds: ["nope"],
    });
    expect(unknown.statusCode).toBe(404);
  });
});

describe("an invite", () => {
  it("says which client projects the new person starts with", async () => {
    const created = await send("POST", "/v1/invites", cookies.admin, {
      email: "new.editor@enmo.test",
      role: "EDITOR",
      clientAccess: "CHOSEN",
      clientIds: [mine.id],
    });
    expect(created.statusCode, created.body).toBe(201);
    const { invite, token } = created.json<CreateInviteResponse>();
    expect(invite).toMatchObject({ clientAccess: "CHOSEN", clientCount: 1 });

    const accepted = await t.app.inject({
      method: "POST",
      url: `/v1/invites/${encodeURIComponent(token)}/accept`,
      headers: browserHeaders(),
      payload: { name: "New Editor", password: "a-long-enough-password" },
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json<SessionResponse>().user).toMatchObject({
      clientAccess: "CHOSEN",
      clientIds: [mine.id],
    });
  });

  it("lets only an Editor be limited", async () => {
    const created = await send("POST", "/v1/invites", cookies.admin, {
      email: "new.manager@enmo.test",
      role: "MANAGER",
      clientAccess: "CHOSEN",
      clientIds: [mine.id],
    });
    expect(created.json<CreateInviteResponse>().invite).toMatchObject({
      clientAccess: "ALL",
      clientCount: 0,
    });
  });
});
