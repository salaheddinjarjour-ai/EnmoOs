import type { Client } from "@enmo/db";
import { AUDIT_ACTIONS, type ClientConnections } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser, type TestUser } from "../helpers/factories";

/*
 * GET and PUT /v1/clients/:id/connections (Phase 2, unit J): a client's ids at reserved services.
 * Anyone who may read a client reads them; changing them takes clientProfile.write (managers and
 * admins). A save replaces the whole object, is checked by shape, and leaves an audit row.
 */

let t: TestApp;
let manager: TestUser;
let client: Client;
let other: Client;
let cookies: Record<"admin" | "manager" | "editor", CookieHeader>;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.now());
  const admin = await createUser({ role: "ADMIN" });
  manager = await createUser({ role: "MANAGER" });
  const editor = await createUser({ role: "EDITOR" });
  cookies = {
    admin: await sessionCookieFor(admin),
    manager: await sessionCookieFor(manager),
    editor: await sessionCookieFor(editor),
  };
  client = await createClient({ name: "Qahwa Co" });
  other = await createClient({ name: "Dar Beauty" });
});

const url = (id: string) => `/v1/clients/${id}/connections`;

function read(id: string, cookie?: CookieHeader) {
  return t.app.inject({ method: "GET", url: url(id), headers: browserHeaders(cookie) });
}

function save(id: string, payload: unknown, cookie?: CookieHeader) {
  return t.app.inject({
    method: "PUT",
    url: url(id),
    headers: browserHeaders(cookie),
    payload: payload as object,
  });
}

const stored = async (id: string) =>
  (await testDb().client.findUniqueOrThrow({ where: { id } })).connections;

const audits = () =>
  testDb().auditLog.findMany({
    where: { action: AUDIT_ACTIONS.clientConnections },
    orderBy: { createdAt: "asc" },
  });

describe("GET /v1/clients/:id/connections", () => {
  it("is empty for a client that has none, and readable by every role", async () => {
    for (const cookie of Object.values(cookies)) {
      const response = await read(client.id, cookie);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toEqual({});
    }
  });

  it("needs a session", async () => {
    expect((await read(client.id)).statusCode).toBe(401);
  });

  it("is a 404 for a client that does not exist", async () => {
    const response = await read("no-such-client", cookies.manager);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("still answers for an archived client", async () => {
    const archived = await createClient({ name: "Closed", archivedAt: new Date() });
    await testDb().client.update({
      where: { id: archived.id },
      data: { connections: { telegramChatId: "-1001234567890" } },
    });
    const response = await read(archived.id, cookies.editor);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ telegramChatId: "-1001234567890" });
  });
});

describe("PUT /v1/clients/:id/connections", () => {
  const FULL: Required<ClientConnections> = {
    metaAdAccountId: "act_1234567890",
    linkedinOrganizationId: "12345678",
    tiktokAdvertiserId: "7012345678901234567",
    whatsappNumber: "+971501234567",
    telegramChatId: "-1001234567890",
    googleDriveFolderId: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345",
    canvaBrandTemplateId: "EAFxyz123abc",
    elevenLabsVoiceId: "21m00Tcm4TlvDq8ikWAM",
  };

  it("stores every field and reads them back", async () => {
    const response = await save(client.id, FULL, cookies.manager);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual(FULL);
    expect(await stored(client.id)).toEqual(FULL);
    expect((await read(client.id, cookies.editor)).json()).toEqual(FULL);
  });

  it("trims what it is given", async () => {
    const response = await save(client.id, { whatsappNumber: "  +971501234567  " }, cookies.admin);
    expect(response.json()).toEqual({ whatsappNumber: "+971501234567" });
  });

  it("replaces the whole object: a field left out is cleared", async () => {
    await save(client.id, FULL, cookies.manager);
    const response = await save(client.id, { metaAdAccountId: "act_42424242" }, cookies.manager);
    expect(response.json()).toEqual({ metaAdAccountId: "act_42424242" });
    expect(await stored(client.id)).toEqual({ metaAdAccountId: "act_42424242" });
    expect((await save(client.id, {}, cookies.manager)).json()).toEqual({});
    expect(await stored(client.id)).toEqual({});
  });

  it("changes only the client in the address", async () => {
    await save(other.id, { telegramChatId: "@dar_beauty" }, cookies.manager);
    await save(client.id, { metaAdAccountId: "act_1234567890" }, cookies.manager);
    expect(await stored(other.id)).toEqual({ telegramChatId: "@dar_beauty" });
    expect(await stored(client.id)).toEqual({ metaAdAccountId: "act_1234567890" });
  });

  it("is a 404, with no audit row, for a client that does not exist", async () => {
    const response = await save(
      "no-such-client",
      { metaAdAccountId: "act_1234567890" },
      cookies.manager,
    );
    expect(response.statusCode).toBe(404);
    expect(await audits()).toHaveLength(0);
  });

  it.each([
    ["an ad account without act_", { metaAdAccountId: "1234567890" }],
    ["a phone number without the country code", { whatsappNumber: "0501234567" }],
    ["a phone number with spaces", { whatsappNumber: "+971 50 123 4567" }],
    ["a whole Drive link", { googleDriveFolderId: "https://drive.google.com/drive/folders/abc" }],
    ["a blank value", { elevenLabsVoiceId: "   " }],
    ["a value over its length", { canvaBrandTemplateId: "A".repeat(65) }],
    ["a token pasted into an id field", { tiktokAdvertiserId: "act.EAAG-token-value" }],
    ["a value that is not text", { telegramChatId: 12345 }],
  ])("refuses %s and stores nothing", async (_name, payload) => {
    await save(client.id, { linkedinOrganizationId: "12345678" }, cookies.manager);
    const response = await save(client.id, payload, cookies.manager);
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "VALIDATION_FAILED" } });
    expect(await stored(client.id)).toEqual({ linkedinOrganizationId: "12345678" });
    expect(await audits()).toHaveLength(1);
  });

  it("ignores a field it does not know", async () => {
    const response = await save(
      client.id,
      { accessToken: "EAAG-secret", whatsappNumber: "+971501234567" },
      cookies.manager,
    );
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain("EAAG-secret");
    expect(await stored(client.id)).toEqual({ whatsappNumber: "+971501234567" });
  });

  it("is for managers and admins only", async () => {
    const editor = await save(client.id, { metaAdAccountId: "act_1234567890" }, cookies.editor);
    expect(editor.statusCode).toBe(403);
    expect(editor.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect((await save(client.id, {})).statusCode).toBe(401);
    expect(await stored(client.id)).toEqual({});
    expect((await save(client.id, {}, cookies.admin)).statusCode).toBe(200);
    expect((await save(client.id, {}, cookies.manager)).statusCode).toBe(200);
  });

  it("refuses an archived client", async () => {
    const archived = await createClient({ name: "Closed", archivedAt: new Date() });
    const response = await save(
      archived.id,
      { metaAdAccountId: "act_1234567890" },
      cookies.manager,
    );
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: "CONFLICT" } });
    expect(await stored(archived.id)).toEqual({});
    expect(await audits()).toHaveLength(0);
  });

  it("leaves one audit row per save, naming who and which fields, and no values", async () => {
    await save(
      client.id,
      { metaAdAccountId: "act_1234567890", telegramChatId: "@qahwa_team" },
      cookies.manager,
    );
    await save(client.id, { metaAdAccountId: "act_1234567890" }, cookies.manager);

    const rows = await audits();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      actorId: manager.id,
      action: "client.connections",
      entityType: "Client",
      entityId: client.id,
      data: { fields: ["metaAdAccountId", "telegramChatId"] },
    });
    // The second save cleared the chat id and kept the ad account.
    expect(rows[1]?.data).toEqual({ fields: ["telegramChatId"] });
    expect(JSON.stringify(rows)).not.toContain("act_1234567890");
    expect(JSON.stringify(rows)).not.toContain("qahwa_team");
  });
});
