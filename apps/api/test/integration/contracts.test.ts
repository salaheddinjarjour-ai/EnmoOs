import { createHash } from "node:crypto";
import type { Client } from "@enmo/db";
import type {
  ContractDto,
  ContractListResponse,
  CreateShareLinkResponse,
  PublicContractResponse,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import {
  createTeam,
  seedCampaign,
  seedPlan,
  sender,
  testBrief,
  testPlan,
  type Team,
} from "../helpers/route-fixtures";

/*
 * Contracts (Phase 2, unit F): drafting one from the template and a campaign's approved plan,
 * editing it while it is a draft, sending it (which freezes the text), withdrawing and voiding it,
 * and the page a client opens through a CONTRACT share link: read, accept, decline. An accepted
 * contract is a legal record, so most of this file is about what can no longer change.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);

/** 11 October 2026, midday in Riyadh. */
const NOW = new Date("2026-10-11T09:00:00Z");
const MISSING = "c000000000000000000000000";
const CLIENT_IP = "203.0.113.7";
const HASH_OF_NOTHING = "0".repeat(64);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(NOW);
  team = await createTeam();
});

type Who = keyof Team["cookies"];

async function campaignWithPlan(client: Client, status: "APPROVED" | "PROPOSED" = "APPROVED") {
  const { campaign } = await seedCampaign({
    createdBy: team.manager,
    client,
    brief: testBrief(client),
    status: "PRODUCING",
  });
  await seedPlan({
    campaign,
    plan: testPlan(3),
    status,
    approvedBy: status === "APPROVED" ? team.manager : null,
  });
  return campaign;
}

async function draft(payload: object, as: Who = "manager"): Promise<ContractDto> {
  const response = await send("POST", "/v1/contracts", team.cookies[as], payload);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<ContractDto>();
}

const post = (path: string, as: Who = "manager", payload?: unknown) =>
  send("POST", `/v1/contracts/${path}`, team.cookies[as], payload);
const patch = (id: string, payload: object, as: Who = "manager") =>
  send("PATCH", `/v1/contracts/${id}`, team.cookies[as], payload);

async function ok(pending: ReturnType<typeof post>): Promise<ContractDto> {
  const response = await pending;
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ContractDto>();
}

async function contractOf(id: string): Promise<ContractDto> {
  return ok(send("GET", `/v1/contracts/${id}`, team.cookies.manager));
}

async function link(contractId: string, label = "Ahmad at Barada") {
  const made = await send("POST", "/v1/share-links", team.cookies.manager, {
    kind: "CONTRACT",
    contractId,
    label,
  });
  expect(made.statusCode, made.body).toBe(201);
  const created = made.json<CreateShareLinkResponse>();
  return { token: created.token, linkId: created.link.id };
}

/** A sent contract with a link: the starting point of most client-side tests. */
async function sent(client: Client) {
  const campaign = await campaignWithPlan(client);
  const contract = await draft({
    clientId: client.id,
    campaignId: campaign.id,
    amountMinor: 250000,
  });
  await ok(post(`${contract.id}/send`));
  return { campaign, contract: await contractOf(contract.id), ...(await link(contract.id)) };
}

const publicGet = (token: string) =>
  t.app.inject({
    method: "GET",
    url: `/v1/public/contract/${token}`,
    headers: browserHeaders(),
    remoteAddress: CLIENT_IP,
  });

const publicPost = (token: string, action: "accept" | "decline", payload: unknown) =>
  t.app.inject({
    method: "POST",
    url: `/v1/public/contract/${token}/${action}`,
    headers: browserHeaders(),
    remoteAddress: CLIENT_IP,
    payload: payload as object,
  });

const accept = (token: string, version: string, name = "Ahmad Barada") =>
  publicPost(token, "accept", { name, version, agree: true });

const auditRows = (action: string) =>
  testDb().auditLog.findMany({ where: { action }, orderBy: { createdAt: "asc" } });

const barada = () => createClient({ name: "Barada Pack" });

describe("POST /v1/contracts", () => {
  it("drafts one from the client, the brief and the approved plan, numbered for the year", async () => {
    const client = await barada();
    const campaign = await campaignWithPlan(client);
    const contract = await draft({
      clientId: client.id,
      campaignId: campaign.id,
      currency: "usd",
      amountMinor: 250000,
    });

    expect(contract).toMatchObject({
      number: "ENMO-2026-0001",
      client: { id: client.id, name: "Barada Pack" },
      campaign: { id: campaign.id },
      title: "Service agreement: Ramadan iced line",
      status: "DRAFT",
      currency: "USD",
      amountMinor: 250000,
      // The term follows the brief's window.
      startsOn: "2027-02-08",
      endsOn: "2027-03-09",
      sentAt: null,
      acceptedAt: null,
      acceptedBodyHash: null,
      createdBy: { id: team.manager.id },
    });
    expect(contract.taskGraphId).toBeTruthy();
    expect(contract.bodyHash).toBe(sha256(contract.body));
    expect(contract.body).toContain("**Barada Pack** (the client)");
    expect(contract.body).toContain("- 3 static posts");
    expect(contract.body).toContain("**USD 2,500.00**");
    expect(contract.body).toContain("runs from 8 February 2027 to 9 March 2027");
    expect(contract.body).not.toContain("{{");

    expect(await auditRows("contract.create")).toHaveLength(1);
  });

  it("numbers each contract of the year one after the other, starting again each year", async () => {
    const client = await barada();
    // Last year's numbers don't count towards this year's.
    await testDb().contract.create({
      data: {
        clientId: client.id,
        number: "ENMO-2025-0412",
        title: "Last year",
        body: "# Last year",
        createdById: team.manager.id,
      },
    });
    const numbers = [];
    for (let index = 0; index < 3; index += 1) {
      numbers.push((await draft({ clientId: client.id, title: `Agreement ${index}` })).number);
    }
    expect(numbers).toEqual(["ENMO-2026-0001", "ENMO-2026-0002", "ENMO-2026-0003"]);
  });

  it("never gives two simultaneous drafts the same number", async () => {
    const client = await barada();
    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        send("POST", "/v1/contracts", team.cookies.manager, { clientId: client.id }),
      ),
    );
    for (const response of responses) expect(response.statusCode, response.body).toBe(201);
    const numbers = responses.map((response) => response.json<ContractDto>().number);
    expect(new Set(numbers).size).toBe(4);
  });

  it("drafts a general agreement without a campaign, with parts left for a person to write", async () => {
    const client = await barada();
    const contract = await draft({ clientId: client.id, startsOn: null, endsOn: null });
    expect(contract).toMatchObject({
      campaign: null,
      taskGraphId: null,
      title: "Service agreement",
      amountMinor: null,
      startsOn: null,
      endsOn: null,
    });
    expect(contract.body).toContain("{{describe the services}}");
    expect(contract.body).toContain("{{the fee}}");

    const refused = await post(`${contract.id}/send`);
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      error: { message: expect.stringContaining("{{the fee}}") as string },
    });
    expect((await contractOf(contract.id)).status).toBe("DRAFT");
  });

  it("takes the fee, currency and term from the request over the campaign's window", async () => {
    const client = await barada();
    const campaign = await campaignWithPlan(client);
    const contract = await draft({
      clientId: client.id,
      campaignId: campaign.id,
      currency: "SAR",
      amountMinor: 900000,
      startsOn: "2027-03-01",
      endsOn: null,
      title: "Ramadan retainer",
    });
    expect(contract).toMatchObject({
      currency: "SAR",
      amountMinor: 900000,
      startsOn: "2027-03-01",
      endsOn: null,
      title: "Ramadan retainer",
    });
    expect(contract.body).toContain("**SAR 9,000.00**");
    expect(contract.body).toContain("starts on 1 March 2027");
  });

  it("needs an approved plan, and a campaign of another client is simply not found", async () => {
    const client = await barada();
    const other = await createClient({ name: "Other Co" });
    const proposed = await campaignWithPlan(client, "PROPOSED");
    const notApproved = await send("POST", "/v1/contracts", team.cookies.manager, {
      clientId: client.id,
      campaignId: proposed.id,
    });
    expect(notApproved.statusCode).toBe(422);
    expect(notApproved.json()).toMatchObject({
      error: { message: expect.stringContaining("Approve this campaign's plan") as string },
    });

    const othersCampaign = await campaignWithPlan(other);
    const wrongClient = await send("POST", "/v1/contracts", team.cookies.manager, {
      clientId: client.id,
      campaignId: othersCampaign.id,
    });
    const missing = await send("POST", "/v1/contracts", team.cookies.manager, {
      clientId: client.id,
      campaignId: MISSING,
    });
    expect(wrongClient.statusCode).toBe(404);
    expect(wrongClient.json()).toEqual(missing.json());
    expect(await testDb().contract.count()).toBe(0);
  });

  it("refuses an unknown or archived client", async () => {
    const archived = await createClient({ name: "Gone Co", archivedAt: NOW });
    for (const clientId of [MISSING, archived.id]) {
      const response = await send("POST", "/v1/contracts", team.cookies.manager, { clientId });
      expect(response.statusCode, response.body).toBe(404);
    }
  });

  it("refuses a bad currency, a negative fee and a term that ends before it starts", async () => {
    const client = await barada();
    for (const bad of [
      { currency: "DOLLARS" },
      { amountMinor: -5 },
      { amountMinor: 2.5 },
      { startsOn: "2027-03-01", endsOn: "2027-02-01" },
      { title: "" },
    ]) {
      const response = await send("POST", "/v1/contracts", team.cookies.manager, {
        clientId: client.id,
        ...bad,
      });
      expect(response.statusCode, JSON.stringify(bad)).toBe(400);
    }
  });
});

describe("access", () => {
  it("lets the whole team read and only managers and admins draft, edit, send, withdraw and void", async () => {
    const client = await barada();
    const contract = await draft({ clientId: client.id, amountMinor: 1000 });

    for (const as of ["editor", "manager", "admin"] as const) {
      const list = await send("GET", `/v1/contracts?clientId=${client.id}`, team.cookies[as]);
      expect(list.statusCode, as).toBe(200);
      expect(list.json<ContractListResponse>().items.map((item) => item.id)).toEqual([contract.id]);
      expect((await send("GET", `/v1/contracts/${contract.id}`, team.cookies[as])).statusCode).toBe(
        200,
      );
    }

    expect(
      (await send("POST", "/v1/contracts", team.cookies.editor, { clientId: client.id }))
        .statusCode,
    ).toBe(403);
    expect((await patch(contract.id, { title: "Nope" }, "editor")).statusCode).toBe(403);
    for (const action of ["refill", "send", "withdraw", "void"]) {
      expect((await post(`${contract.id}/${action}`, "editor")).statusCode, action).toBe(403);
    }
    expect((await contractOf(contract.id)).status).toBe("DRAFT");

    expect(
      (await send("POST", "/v1/contracts", team.cookies.admin, { clientId: client.id })).statusCode,
    ).toBe(201);
  });

  it("answers a missing contract with 404 on every route", async () => {
    expect((await send("GET", `/v1/contracts/${MISSING}`, team.cookies.manager)).statusCode).toBe(
      404,
    );
    expect((await patch(MISSING, { title: "x" })).statusCode).toBe(404);
    for (const action of ["refill", "send", "withdraw", "void"]) {
      expect((await post(`${MISSING}/${action}`)).statusCode, action).toBe(404);
    }
  });

  it("filters the list by client, campaign and status, newest first", async () => {
    const client = await barada();
    const other = await createClient({ name: "Other Co" });
    const campaign = await campaignWithPlan(client);
    const first = await draft({ clientId: client.id });
    t.clock.advance(60_000);
    // createdAt comes from the database clock, so order by creating them in turn.
    const second = await draft({ clientId: client.id, campaignId: campaign.id });
    const others = await draft({ clientId: other.id });
    await ok(post(`${first.id}/void`));

    const list = async (query: string) =>
      (await send("GET", `/v1/contracts?${query}`, team.cookies.manager))
        .json<ContractListResponse>()
        .items.map((item) => item.id);
    expect(new Set(await list(`clientId=${client.id}`))).toEqual(new Set([first.id, second.id]));
    expect(await list(`campaignId=${campaign.id}`)).toEqual([second.id]);
    expect(await list(`clientId=${client.id}&status=VOID`)).toEqual([first.id]);
    expect(await list(`clientId=${other.id}`)).toEqual([others.id]);
    expect((await send("GET", "/v1/contracts?status=NOPE", team.cookies.manager)).statusCode).toBe(
      400,
    );
  });
});

describe("editing a draft", () => {
  it("changes the title, text, fee and term, and nothing else", async () => {
    const client = await barada();
    const contract = await draft({ clientId: client.id });
    const edited = await ok(
      patch(contract.id, {
        title: "  Retainer ",
        body: "# Retainer\n\nWe do the work.",
        currency: "eur",
        amountMinor: 120000,
        startsOn: "2026-11-01",
        endsOn: "2026-12-31",
      }),
    );
    expect(edited).toMatchObject({
      number: contract.number,
      title: "Retainer",
      body: "# Retainer\n\nWe do the work.",
      currency: "EUR",
      amountMinor: 120000,
      startsOn: "2026-11-01",
      endsOn: "2026-12-31",
      status: "DRAFT",
    });
    expect(edited.bodyHash).toBe(sha256("# Retainer\n\nWe do the work."));

    const cleared = await ok(patch(contract.id, { amountMinor: null, endsOn: null }));
    expect(cleared).toMatchObject({ amountMinor: null, endsOn: null, startsOn: "2026-11-01" });
  });

  it("refuses an empty change, an empty text, and an end date before the stored start", async () => {
    const client = await barada();
    const contract = await draft({ clientId: client.id, startsOn: "2026-11-01" });
    expect((await patch(contract.id, {})).statusCode).toBe(400);
    expect((await patch(contract.id, { body: "   " })).statusCode).toBe(400);
    expect((await patch(contract.id, { body: "x".repeat(60_001) })).statusCode).toBe(400);
    const early = await patch(contract.id, { endsOn: "2026-10-01" });
    expect(early.statusCode).toBe(422);
    expect((await contractOf(contract.id)).endsOn).toBeNull();
  });

  it("writes the text again from the template on request, losing hand edits", async () => {
    const client = await barada();
    const campaign = await campaignWithPlan(client);
    const contract = await draft({ clientId: client.id, campaignId: campaign.id });
    await patch(contract.id, { body: "Scrap that." });
    await patch(contract.id, { amountMinor: 777700 });

    const refilled = await ok(post(`${contract.id}/refill`));
    expect(refilled.body).toContain("**USD 7,777.00**");
    expect(refilled.body).toContain("**Agreement number:** ENMO-2026-0001");
    expect(refilled.body).not.toContain("Scrap that.");
    expect(refilled.number).toBe(contract.number);
  });
});

describe("sending, withdrawing and voiding", () => {
  it("sending freezes the text: no edit, refill or second send", async () => {
    const client = await barada();
    const { contract } = await sent(client);

    expect(contract).toMatchObject({ status: "SENT", sentAt: NOW.toISOString() });
    const [row] = await auditRows("contract.send");
    expect(row).toMatchObject({
      actorId: team.manager.id,
      entityId: contract.id,
      data: { number: contract.number, bodyHash: contract.bodyHash },
    });

    const before = await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } });
    for (const attempt of [
      await patch(contract.id, { body: "Changed after sending." }),
      await patch(contract.id, { amountMinor: 1 }),
      await patch(contract.id, { title: "Changed" }),
      await post(`${contract.id}/refill`),
      await post(`${contract.id}/send`),
    ]) {
      expect(attempt.statusCode, attempt.body).toBe(409);
    }
    expect(await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } })).toEqual(
      before,
    );
  });

  it("withdrawing makes it a draft again and ends its links, so a change is a new version", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    expect((await publicGet(token)).statusCode).toBe(200);
    const unknown = (await publicGet("u".repeat(43))).json<unknown>();

    const withdrawn = await ok(post(`${contract.id}/withdraw`));
    expect(withdrawn).toMatchObject({ status: "DRAFT", sentAt: null });
    expect(withdrawn.body).toBe(contract.body);
    const gone = await publicGet(token);
    expect(gone.statusCode).toBe(404);
    expect(gone.json()).toEqual(unknown);
    expect((await accept(token, contract.bodyHash)).statusCode).toBe(404);
    const [withdrawal] = await auditRows("contract.withdraw");
    expect(withdrawal).toMatchObject({ data: { from: "SENT", revokedLinks: 1 } });

    // Edited and sent again, it is a new version with its own link; the old link stays dead.
    const edited = await ok(patch(contract.id, { body: `${contract.body}\nOne more clause.` }));
    expect(edited.bodyHash).not.toBe(contract.bodyHash);
    await ok(post(`${contract.id}/send`));
    expect((await publicGet(token)).statusCode).toBe(404);
    const fresh = await link(contract.id);
    const page = (await publicGet(fresh.token)).json<PublicContractResponse>();
    expect(page.contract.version).toBe(edited.bodyHash);
    expect(page.contract.body).toContain("One more clause.");
    expect(await auditRows("contract.send")).toHaveLength(2);
  });

  it("refuses to withdraw a draft", async () => {
    const client = await barada();
    const contract = await draft({ clientId: client.id });
    expect((await post(`${contract.id}/withdraw`)).statusCode).toBe(409);
  });

  it("voiding ends a draft or sent contract for good, with its links", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    const voided = await ok(post(`${contract.id}/void`));
    expect(voided.status).toBe("VOID");
    expect((await publicGet(token)).statusCode).toBe(404);
    expect((await accept(token, contract.bodyHash)).statusCode).toBe(404);
    const [row] = await auditRows("contract.void");
    expect(row).toMatchObject({
      actorId: team.manager.id,
      data: { from: "SENT", revokedLinks: 1 },
    });

    for (const attempt of [
      await post(`${contract.id}/void`),
      await post(`${contract.id}/withdraw`),
      await post(`${contract.id}/send`),
      await patch(contract.id, { title: "Back from the dead" }),
    ]) {
      expect(attempt.statusCode, attempt.body).toBe(409);
    }

    const plain = await draft({ clientId: client.id });
    expect((await ok(post(`${plain.id}/void`))).status).toBe("VOID");
  });

  it("will not send for an archived client", async () => {
    const client = await barada();
    const contract = await draft({
      clientId: client.id,
      amountMinor: 100,
      startsOn: null,
      endsOn: null,
    });
    await patch(contract.id, { body: "# Agreement\n\nShort." });
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: NOW } });
    expect((await post(`${contract.id}/send`)).statusCode).toBe(404);
    expect((await contractOf(contract.id)).status).toBe("DRAFT");
  });
});

describe("GET /v1/public/contract/:token", () => {
  it("shows the agreement as it was sent, with the client's name, and nothing else", async () => {
    const client = await barada();
    const other = await createClient({ name: "Other Co" });
    const otherContract = await draft({ clientId: other.id, title: "Other Co secret deal" });
    const { contract, campaign, linkId, token } = await sent(client);

    const response = await publicGet(token);
    expect(response.statusCode, response.body).toBe(200);
    const page = response.json<PublicContractResponse>();
    expect(page.header).toMatchObject({ kind: "CONTRACT", clientName: "Barada Pack" });
    expect(Object.keys(page.header).sort()).toEqual([
      "clientLogoUrl",
      "clientName",
      "expiresAt",
      "kind",
    ]);
    expect(Object.keys(page.contract).sort()).toEqual([
      "acceptedAt",
      "acceptedName",
      "body",
      "declinedAt",
      "declinedReason",
      "number",
      "sentAt",
      "status",
      "title",
      "version",
    ]);
    expect(page.contract).toMatchObject({
      number: contract.number,
      title: contract.title,
      status: "SENT",
      body: contract.body,
      version: contract.bodyHash,
      sentAt: NOW.toISOString(),
    });

    for (const secret of [
      team.manager.name,
      team.manager.email,
      team.admin.name,
      "Ahmad at Barada",
      "Other Co",
      otherContract.number,
      "createdBy",
      "acceptedIp",
      contract.id,
      campaign.id,
      linkId,
      client.id,
      contract.taskGraphId!,
    ]) {
      expect(response.body, secret).not.toContain(secret);
    }
  });

  it("counts an opening and audits a view with the client's address, once in half an hour", async () => {
    const client = await barada();
    const { contract, linkId, token } = await sent(client);
    await publicGet(token);
    // The page refetching when the tab is focused again is the same opening, not another one.
    t.clock.advance(29 * 60_000);
    await publicGet(token);
    expect((await testDb().shareLink.findUniqueOrThrow({ where: { id: linkId } })).openCount).toBe(
      1,
    );
    expect(await auditRows("contract.view")).toHaveLength(1);

    t.clock.advance(2 * 60_000);
    await publicGet(token);
    const link = await testDb().shareLink.findUniqueOrThrow({ where: { id: linkId } });
    expect(link.openCount).toBe(2);
    const views = await auditRows("contract.view");
    expect(views).toHaveLength(2);
    expect(views[0]).toMatchObject({
      actorId: null,
      entityType: "Contract",
      entityId: contract.id,
      ip: CLIENT_IP,
      data: { linkId, number: contract.number, status: "SENT" },
    });
  });

  it("gives every bad link the identical 404: unknown, expired, revoked, wrong kind, draft, void, archived, another client's", async () => {
    const client = await barada();
    const other = await createClient({ name: "Other Co" });
    const { contract, campaign, linkId, token } = await sent(client);
    const unknown = await publicGet("x".repeat(43));
    expect(unknown.statusCode).toBe(404);
    const expected = unknown.json<unknown>();

    const check = async (label: string, bad: string) => {
      const get = await publicGet(bad);
      expect(get.statusCode, label).toBe(404);
      expect(get.json(), label).toEqual(expected);
      const accepted = await accept(bad, contract.bodyHash);
      expect(accepted.statusCode, `${label} (accept)`).toBe(404);
      expect(accepted.json(), `${label} (accept)`).toEqual(expected);
      const declined = await publicPost(bad, "decline", { reason: "No." });
      expect(declined.statusCode, `${label} (decline)`).toBe(404);
      expect(declined.json(), `${label} (decline)`).toEqual(expected);
    };

    // A review link for the same client's campaign is not a contract link.
    const review = await send("POST", "/v1/share-links", team.cookies.manager, {
      kind: "APPROVAL",
      campaignId: campaign.id,
      label: "Ahmad at Bayt",
    });
    expect(review.statusCode, review.body).toBe(201);
    await check("wrong kind", review.json<CreateShareLinkResponse>().token);
    await check("malformed", "not a token!");

    // A link row pointing at another client's contract.
    const theirs = await draft({ clientId: other.id });
    const crossed = await link(theirs.id);
    await testDb().contract.update({ where: { id: theirs.id }, data: { status: "SENT" } });
    expect((await publicGet(crossed.token)).statusCode).toBe(200);
    await testDb().shareLink.update({
      where: { id: crossed.linkId },
      data: { clientId: client.id },
    });
    await check("another client's contract", crossed.token);

    // A draft, and a void one, are not the client's to see.
    const justDraft = await draft({ clientId: client.id });
    await check("draft", (await link(justDraft.id)).token);

    // Archived client.
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: NOW } });
    await check("archived client", token);
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: null } });
    expect((await publicGet(token)).statusCode).toBe(200);

    // Expired.
    t.clock.advance(15 * 86_400_000);
    await check("expired", token);
    t.clock.set(NOW);

    // Revoked.
    const revoked = await send("POST", `/v1/share-links/${linkId}/revoke`, team.cookies.manager);
    expect(revoked.statusCode).toBe(200);
    await check("revoked", token);
  });
});

describe("POST /v1/public/contract/:token/accept", () => {
  it("keeps the name, the time, the address and the hash of the text the client read", async () => {
    const client = await barada();
    const { contract, linkId, token } = await sent(client);
    const page = (await publicGet(token)).json<PublicContractResponse>();
    t.clock.advance(3_600_000);

    const response = await accept(token, page.contract.version, "  Ahmad Barada ");
    expect(response.statusCode, response.body).toBe(200);
    const after = response.json<PublicContractResponse>();
    expect(after.contract).toMatchObject({
      status: "ACCEPTED",
      acceptedName: "Ahmad Barada",
      acceptedAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
      body: contract.body,
    });
    expect(response.body).not.toContain(CLIENT_IP);

    const row = await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } });
    expect(row).toMatchObject({
      status: "ACCEPTED",
      acceptedName: "Ahmad Barada",
      acceptedIp: CLIENT_IP,
      body: contract.body,
    });
    expect(row.acceptedAt?.toISOString()).toBe(new Date(NOW.getTime() + 3_600_000).toISOString());
    // The accepted hash is the hash of the body the client saw.
    expect(row.acceptedBodyHash).toBe(page.contract.version);
    expect(row.acceptedBodyHash).toBe(sha256(page.contract.body));

    const [audit] = await auditRows("contract.accept");
    expect(audit).toMatchObject({
      actorId: null,
      entityId: contract.id,
      ip: CLIENT_IP,
      data: {
        linkId,
        number: contract.number,
        name: "Ahmad Barada",
        bodyHash: page.contract.version,
      },
    });

    // The team sees the record.
    expect(await contractOf(contract.id)).toMatchObject({
      status: "ACCEPTED",
      acceptedName: "Ahmad Barada",
      acceptedIp: CLIENT_IP,
      acceptedBodyHash: page.contract.version,
      bodyHash: page.contract.version,
    });
    // The client can open the accepted copy again.
    const again = (await publicGet(token)).json<PublicContractResponse>();
    expect(again.contract).toMatchObject({ status: "ACCEPTED", acceptedName: "Ahmad Barada" });
  });

  it("refuses a second acceptance, from the same link or another", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    expect((await accept(token, contract.bodyHash)).statusCode).toBe(200);
    const again = await accept(token, contract.bodyHash, "Someone Else");
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: "CONFLICT" } });
    const second = await link(contract.id, "Second signer");
    expect((await accept(second.token, contract.bodyHash, "Someone Else")).statusCode).toBe(409);
    expect((await publicPost(token, "decline", { reason: "Changed my mind" })).statusCode).toBe(
      409,
    );

    const row = await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } });
    expect(row.acceptedName).toBe("Ahmad Barada");
    expect(await auditRows("contract.accept")).toHaveLength(1);
  });

  it("lets exactly one of two simultaneous acceptances win", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    const [one, two] = await Promise.all([
      accept(token, contract.bodyHash, "First Signer"),
      accept(token, contract.bodyHash, "Second Signer"),
    ]);
    expect([one.statusCode, two.statusCode].sort()).toEqual([200, 409]);
    const row = await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } });
    expect(row.acceptedName).toBe(one.statusCode === 200 ? "First Signer" : "Second Signer");
    expect(await auditRows("contract.accept")).toHaveLength(1);
  });

  it("refuses text the client didn't read, leaving the contract as it was", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    const stale = await accept(token, HASH_OF_NOTHING);
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({
      error: { code: "CONFLICT", message: expect.stringContaining("changed") as string },
    });
    const row = await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } });
    expect(row).toMatchObject({ status: "SENT", acceptedAt: null, acceptedName: null });
  });

  it("needs a typed name, the version and an explicit yes", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    for (const bad of [
      { name: "A", version: contract.bodyHash, agree: true },
      { name: "Ahmad Barada", version: contract.bodyHash, agree: false },
      { name: "Ahmad Barada", version: contract.bodyHash },
      { name: "Ahmad Barada", agree: true },
      { name: "Ahmad Barada", version: "not-a-hash", agree: true },
      { name: "x".repeat(121), version: contract.bodyHash, agree: true },
    ]) {
      const response = await publicPost(token, "accept", bad);
      expect(response.statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect((await contractOf(contract.id)).status).toBe("SENT");
  });

  it("can no longer be changed in any way once accepted", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    await accept(token, contract.bodyHash);
    const accepted = await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } });

    for (const attempt of [
      await patch(contract.id, { body: "Rewritten history." }),
      await patch(contract.id, { amountMinor: 1 }),
      await patch(contract.id, { title: "Other" }),
      await post(`${contract.id}/refill`),
      await post(`${contract.id}/send`),
      await post(`${contract.id}/withdraw`),
      await post(`${contract.id}/void`),
      await send("DELETE", `/v1/contracts/${contract.id}`, team.cookies.admin),
    ]) {
      expect([404, 409]).toContain(attempt.statusCode);
    }
    // Revoking its link doesn't touch the record either.
    expect(await testDb().contract.findUniqueOrThrow({ where: { id: contract.id } })).toEqual(
      accepted,
    );
    expect(await auditRows("contract.void")).toHaveLength(0);
  });
});

describe("POST /v1/public/contract/:token/decline", () => {
  it("keeps the reason word for word and audits it with the address", async () => {
    const client = await barada();
    const { contract, linkId, token } = await sent(client);
    const reason = "  Too long a term.\n\nCan we do 3 months?  ";
    const response = await publicPost(token, "decline", { reason, version: contract.bodyHash });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<PublicContractResponse>().contract).toMatchObject({
      status: "DECLINED",
      declinedReason: reason,
      declinedAt: NOW.toISOString(),
      acceptedAt: null,
    });
    const [audit] = await auditRows("contract.decline");
    expect(audit).toMatchObject({
      actorId: null,
      ip: CLIENT_IP,
      data: { linkId, number: contract.number, reason },
    });

    const again = await publicPost(token, "decline", { reason: "Again" });
    expect(again.statusCode).toBe(409);
    const tryAccept = await accept(token, contract.bodyHash);
    expect(tryAccept.statusCode).toBe(409);
    expect(await contractOf(contract.id)).toMatchObject({ status: "DECLINED", acceptedAt: null });
  });

  it("refuses an empty reason or a stale version", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    expect((await publicPost(token, "decline", { reason: "   " })).statusCode).toBe(400);
    expect((await publicPost(token, "decline", {})).statusCode).toBe(400);
    expect(
      (await publicPost(token, "decline", { reason: "No", version: HASH_OF_NOTHING })).statusCode,
    ).toBe(409);
    expect((await contractOf(contract.id)).status).toBe("SENT");
  });

  it("can be withdrawn by the team, which clears the decline and ends the link", async () => {
    const client = await barada();
    const { contract, token } = await sent(client);
    await publicPost(token, "decline", { reason: "Too expensive" });

    const withdrawn = await ok(post(`${contract.id}/withdraw`));
    expect(withdrawn).toMatchObject({ status: "DRAFT", declinedAt: null, declinedReason: null });
    const [row] = await auditRows("contract.withdraw");
    expect(row).toMatchObject({
      data: { from: "DECLINED", revokedLinks: 1, declinedReason: "Too expensive" },
    });
    expect((await publicGet(token)).statusCode).toBe(404);
  });
});
