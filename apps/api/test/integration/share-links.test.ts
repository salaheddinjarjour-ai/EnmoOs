import {
  AUDIT_ACTIONS,
  SHARE_LINK_DEFAULT_DAYS,
  type CreateShareLinkResponse,
  type ShareLinkDto,
  type ShareLinkListResponse,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../../src/lib/clock";
import { sha256 } from "../../src/lib/tokens";
import { resolveShareLink } from "../../src/services/share-links";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser, type TestUser } from "../helpers/factories";
import { seedCampaign } from "../helpers/route-fixtures";

/*
 * Share links (Phase 2, Step A): POST /share-links · GET /share-links · POST /share-links/:id/revoke
 * (shareLinks.manage), and resolveShareLink(), the gate every public page goes through.
 */

let t: TestApp;
let manager: TestUser;
let cookie: string;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.now());
  manager = await createUser({ role: "MANAGER", name: "Mona Manager" });
  cookie = await sessionCookieFor(manager, { now: t.clock.now(), ttlDays: 365 });
});

async function campaignFor(clientName = "Bayt Coffee") {
  const client = await createClient({ name: clientName });
  const { campaign } = await seedCampaign({ client, createdBy: manager });
  return { client, campaign };
}

/** Who a link is for: required, so every payload that should get past validation carries one. */
const LABEL = "Ahmad at Bayt";

const post = (payload: object, as: string = cookie) =>
  t.app.inject({
    method: "POST",
    url: "/v1/share-links",
    headers: browserHeaders(as),
    payload,
  });

/** The messages of a 400's validation issues. */
function issueMessages(response: Awaited<ReturnType<typeof post>>): string[] {
  const body = response.json<{ error: { details: { issues: { message: string }[] } } }>();
  return body.error.details.issues.map((issue) => issue.message);
}

async function create(payload: object): Promise<CreateShareLinkResponse> {
  const response = await post({ label: LABEL, ...payload });
  if (response.statusCode !== 201) {
    throw new Error(`create link failed: ${response.statusCode} ${response.body}`);
  }
  return response.json<CreateShareLinkResponse>();
}

async function list(query = ""): Promise<ShareLinkDto[]> {
  const response = await t.app.inject({
    method: "GET",
    url: `/v1/share-links${query}`,
    headers: browserHeaders(cookie),
  });
  expect(response.statusCode).toBe(200);
  return response.json<ShareLinkListResponse>().items;
}

describe("POST /v1/share-links", () => {
  it("returns the token once, stores only its hash, and logs who made it", async () => {
    const { client, campaign } = await campaignFor();
    const now = t.clock.now();
    const created = await create({
      kind: "APPROVAL",
      campaignId: campaign.id,
      label: " Ahmad at Bayt ",
    });

    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.path).toBe(`/review/${created.token}`);
    expect(created.link).toMatchObject({
      kind: "APPROVAL",
      client: { id: client.id, name: "Bayt Coffee" },
      campaignId: campaign.id,
      reportId: null,
      contractId: null,
      label: "Ahmad at Bayt",
      state: "ACTIVE",
      expiresAt: new Date(now.getTime() + SHARE_LINK_DEFAULT_DAYS * DAY_MS).toISOString(),
      openCount: 0,
      lastOpenedAt: null,
      createdBy: { id: manager.id, name: "Mona Manager" },
    });

    const row = await testDb().shareLink.findUniqueOrThrow({ where: { id: created.link.id } });
    expect(row.tokenHash).toBe(sha256(created.token));
    expect(JSON.stringify(row)).not.toContain(created.token);

    const [audit] = await testDb().auditLog.findMany({
      where: { action: AUDIT_ACTIONS.shareLinkCreate },
    });
    expect(audit).toMatchObject({
      actorId: manager.id,
      entityType: "ShareLink",
      entityId: created.link.id,
    });
  });

  it("takes exactly the target its kind needs", async () => {
    const { campaign } = await campaignFor();
    // Each carries a valid label, so the 400 is the per-kind target rule's and nothing else's.
    for (const payload of [
      { kind: "APPROVAL" },
      { kind: "REPORT", campaignId: campaign.id },
      { kind: "CONTRACT", campaignId: campaign.id },
      { kind: "APPROVAL", campaignId: campaign.id, reportId: "r1" },
    ]) {
      const response = await post({ ...payload, label: LABEL });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
      expect(issueMessages(response)).toEqual([
        "A review link names a campaign, a report link a report and a contract link a contract",
      ]);
    }
    for (const expiresInDays of [0, 400]) {
      const response = await post({
        kind: "APPROVAL",
        campaignId: campaign.id,
        label: LABEL,
        expiresInDays,
      });
      expect(response.statusCode, `expiresInDays ${expiresInDays}`).toBe(400);
    }
    // The label is required: the team tells its links apart by it.
    for (const label of [undefined, "   "]) {
      const response = await post({ kind: "APPROVAL", campaignId: campaign.id, label });
      expect(response.statusCode, `label ${JSON.stringify(label)}`).toBe(400);
    }
    const unknown = { label: LABEL };
    expect((await post({ ...unknown, kind: "APPROVAL", campaignId: "nope" })).statusCode).toBe(404);
    expect((await post({ ...unknown, kind: "REPORT", reportId: "nope" })).statusCode).toBe(404);
    expect((await post({ ...unknown, kind: "CONTRACT", contractId: "nope" })).statusCode).toBe(404);
    expect(await testDb().shareLink.count()).toBe(0);
  });

  it("refuses a campaign that has no client yet", async () => {
    const { campaign } = await seedCampaign({ createdBy: manager });
    const response = await post({ kind: "APPROVAL", campaignId: campaign.id, label: LABEL });
    expect(response.statusCode, response.body).toBe(422);
  });

  it("is for managers and admins: an editor is refused, and so is nobody", async () => {
    const { campaign } = await campaignFor();
    const editor = await createUser({ role: "EDITOR" });
    const editorCookie = await sessionCookieFor(editor, { now: t.clock.now(), ttlDays: 365 });
    const payload = { kind: "APPROVAL", campaignId: campaign.id, label: LABEL };
    expect((await post(payload, editorCookie)).statusCode).toBe(403);
    const anonymous = await t.app.inject({
      method: "POST",
      url: "/v1/share-links",
      headers: browserHeaders(),
      payload,
    });
    expect(anonymous.statusCode).toBe(401);
    expect(await testDb().shareLink.count()).toBe(0);
  });
});

describe("GET /v1/share-links and revoke", () => {
  it("lists newest first, filtered, with each link's state", async () => {
    const a = await campaignFor("Bayt Coffee");
    const b = await campaignFor("Atlas Gym");
    const first = await create({ kind: "APPROVAL", campaignId: a.campaign.id, expiresInDays: 1 });
    t.clock.advance(1_000);
    const second = await create({ kind: "APPROVAL", campaignId: a.campaign.id });
    t.clock.advance(1_000);
    const other = await create({ kind: "APPROVAL", campaignId: b.campaign.id });

    expect((await list()).map((link) => link.id)).toEqual([
      other.link.id,
      second.link.id,
      first.link.id,
    ]);
    expect((await list(`?clientId=${a.client.id}`)).map((link) => link.id)).toEqual([
      second.link.id,
      first.link.id,
    ]);
    expect(await list(`?campaignId=${b.campaign.id}&kind=REPORT`)).toEqual([]);

    // A day later the one-day link has expired; revoking the other ends it at once.
    t.clock.advance(DAY_MS);
    const revoked = await t.app.inject({
      method: "POST",
      url: `/v1/share-links/${second.link.id}/revoke`,
      headers: browserHeaders(cookie),
    });
    expect(revoked.statusCode).toBe(200);
    expect(revoked.json<ShareLinkDto>().state).toBe("REVOKED");
    const states = Object.fromEntries(
      (await list(`?clientId=${a.client.id}`)).map((link) => [link.id, link.state]),
    );
    expect(states).toEqual({ [first.link.id]: "EXPIRED", [second.link.id]: "REVOKED" });

    // Revoking again changes nothing and logs nothing new.
    await t.app.inject({
      method: "POST",
      url: `/v1/share-links/${second.link.id}/revoke`,
      headers: browserHeaders(cookie),
    });
    expect(
      await testDb().auditLog.count({ where: { action: AUDIT_ACTIONS.shareLinkRevoke } }),
    ).toBe(1);
    const missing = await t.app.inject({
      method: "POST",
      url: "/v1/share-links/nope/revoke",
      headers: browserHeaders(cookie),
    });
    expect(missing.statusCode).toBe(404);
  });
});

describe("resolveShareLink", () => {
  const invalid = { code: "NOT_FOUND" };

  it("opens an active link of the right kind, and counts the open when asked", async () => {
    const { client, campaign } = await campaignFor();
    await testDb().client.update({
      where: { id: client.id },
      data: { logoUrl: "https://cdn.example/bayt.png" },
    });
    const { token, link } = await create({ kind: "APPROVAL", campaignId: campaign.id });

    const resolved = await resolveShareLink(t.deps, token, "APPROVAL");
    expect(resolved).toMatchObject({
      id: link.id,
      kind: "APPROVAL",
      clientId: client.id,
      campaignId: campaign.id,
      header: {
        kind: "APPROVAL",
        clientName: "Bayt Coffee",
        clientLogoUrl: "https://cdn.example/bayt.png",
      },
    });
    expect((await testDb().shareLink.findUniqueOrThrow({ where: { id: link.id } })).openCount).toBe(
      0,
    );

    expect(await resolveShareLink(t.deps, token, "APPROVAL", { countOpen: true })).toMatchObject({
      opened: true,
    });
    const row = await testDb().shareLink.findUniqueOrThrow({ where: { id: link.id } });
    expect(row.openCount).toBe(1);
    expect(row.lastOpenedAt?.toISOString()).toBe(t.clock.now().toISOString());

    // The same opening for half an hour; after that it is another one.
    t.clock.advance(30 * 60_000 - 1);
    expect(await resolveShareLink(t.deps, token, "APPROVAL", { countOpen: true })).toMatchObject({
      opened: false,
    });
    expect((await testDb().shareLink.findUniqueOrThrow({ where: { id: link.id } })).openCount).toBe(
      1,
    );
    t.clock.advance(1);
    await resolveShareLink(t.deps, token, "APPROVAL", { countOpen: true });
    expect((await testDb().shareLink.findUniqueOrThrow({ where: { id: link.id } })).openCount).toBe(
      2,
    );
  });

  it("gives one answer for unknown, wrong-kind, expired, revoked and archived-client links", async () => {
    const { client, campaign } = await campaignFor();
    const { token, link } = await create({
      kind: "APPROVAL",
      campaignId: campaign.id,
      expiresInDays: 2,
    });

    await expect(
      resolveShareLink(t.deps, "not-a-real-token-at-all", "APPROVAL"),
    ).rejects.toMatchObject(invalid);
    await expect(resolveShareLink(t.deps, token, "REPORT")).rejects.toMatchObject(invalid);

    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    await expect(resolveShareLink(t.deps, token, "APPROVAL")).rejects.toMatchObject(invalid);
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: null } });

    await testDb().shareLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } });
    await expect(resolveShareLink(t.deps, token, "APPROVAL")).rejects.toMatchObject(invalid);
    await testDb().shareLink.update({ where: { id: link.id }, data: { revokedAt: null } });

    await expect(resolveShareLink(t.deps, token, "APPROVAL")).resolves.toMatchObject({
      id: link.id,
    });
    t.clock.advance(2 * DAY_MS);
    await expect(resolveShareLink(t.deps, token, "APPROVAL")).rejects.toMatchObject(invalid);
  });
});
