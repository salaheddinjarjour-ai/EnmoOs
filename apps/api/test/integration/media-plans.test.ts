import type { Campaign, Client } from "@enmo/db";
import type { LlmClient, LlmRequest } from "@enmo/agents";
import {
  AUDIT_ACTIONS,
  type CampaignStatus,
  type MediaPlanDto,
  type MediaPlanListResponse,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mediaPlanDraftProcessor } from "../../src/jobs/processors/mediaplan-draft";
import { DRAFT_STALE_MS } from "../../src/services/media-plans";
import { PLAN_FAILED_NOTE } from "../../src/services/media-plan-draft";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  seedCampaign,
  seedPipeline,
  sender,
  testBrief,
  type Team,
} from "../helpers/route-fixtures";

/*
 * The Media Buyer's advisory plans (Phase 2, unit H): POST /v1/media-plans and its mediaplan.draft
 * job, the checks a plan must pass before anyone sees it, approving it (never by the person who
 * asked) and sending it back with feedback. Nothing here may call an ad platform.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);
const fetchSpy = vi.fn(() => Promise.reject(new Error("an ad platform was called")));

beforeAll(async () => {
  t = await buildTestApp({ fetch: fetchSpy as unknown as typeof globalThis.fetch });
});

afterAll(async () => {
  // Advisory only: nothing in this file may have reached out to an ad platform.
  expect(fetchSpy).not.toHaveBeenCalled();
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  await obliterateQueues(t.deps);
  t.clock.set(Date.now());
  team = await createTeam();
});

const job = (mediaPlanId: string) => ({
  name: "mediaplan.draft",
  data: { mediaPlanId },
  attemptsMade: 0,
  opts: {},
});

type Who = keyof Team["cookies"];

async function campaignOf(
  client?: Client,
  status: CampaignStatus = "PRODUCING",
): Promise<{ client: Client; campaign: Campaign }> {
  const owner = client ?? (await createClient({ name: "Qahwa Co" }));
  const pipeline = await seedPipeline({
    createdBy: team.manager,
    client: owner,
    campaignStatus: status,
  });
  return { client: owner, campaign: pipeline.campaign };
}

const body = (campaignId: string, extra: object = {}) => ({
  campaignId,
  totalBudgetMinor: 500_000,
  currency: "USD",
  request: "Dubai and Abu Dhabi only.",
  ...extra,
});

const ask = (campaignId: string, as: Who = "editor", extra: object = {}) =>
  send("POST", "/v1/media-plans", team.cookies[as], body(campaignId, extra));

async function asked(campaignId: string, as: Who = "editor", extra: object = {}) {
  const response = await ask(campaignId, as, extra);
  expect(response.statusCode, response.body).toBe(202);
  return response.json<MediaPlanDto>();
}

async function draft(id: string, app: TestApp = t) {
  return mediaPlanDraftProcessor(job(id), app.deps);
}

async function plan(id: string, as: Who = "manager"): Promise<MediaPlanDto> {
  const response = await send("GET", `/v1/media-plans/${id}`, team.cookies[as]);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<MediaPlanDto>();
}

/** Asked for and drafted: a plan waiting for approval. */
async function proposed(campaignId: string, as: Who = "editor", extra: object = {}) {
  const made = await asked(campaignId, as, extra);
  await draft(made.id);
  const ready = await plan(made.id);
  expect(ready.status).toBe("PROPOSED");
  return ready;
}

const approve = (id: string, as: Who = "manager") =>
  send("POST", `/v1/media-plans/${id}/approve`, team.cookies[as]);

const revise = (id: string, feedback: string, as: Who = "manager") =>
  send("POST", `/v1/media-plans/${id}/revise`, team.cookies[as], { feedback });

const auditOf = (id: string) =>
  testDb().auditLog.findMany({
    where: { entityType: "MediaPlan", entityId: id },
    orderBy: { createdAt: "asc" },
  });

describe("POST /v1/media-plans", () => {
  it("queues the campaign's first version, for anyone on the team", async () => {
    const { client, campaign } = await campaignOf();
    const made = await asked(campaign.id, "editor");

    expect(made).toMatchObject({
      client: { id: client.id, name: "Qahwa Co" },
      campaign: { id: campaign.id },
      version: 1,
      status: "DRAFTING",
      currency: "USD",
      totalBudgetMinor: 500_000,
      request: "Dubai and Abu Dhabi only.",
      plan: null,
      summary: "",
      error: null,
      requestedBy: { id: team.editor.id },
      approvedBy: null,
      applyIn: [],
    });
    expect(await queuedJobs(t.deps)).toEqual([
      { id: `mediaplan-${made.id}`, name: "mediaplan.draft", data: { mediaPlanId: made.id } },
    ]);
    const [entry] = await auditOf(made.id);
    expect(entry).toMatchObject({
      actorId: team.editor.id,
      action: AUDIT_ACTIONS.mediaPlanRequest,
    });
    expect(entry?.data).toMatchObject({ version: 1, totalBudgetMinor: 500_000, currency: "USD" });
  });

  it("needs a session, and a budget in whole minor units of a supported currency", async () => {
    const { campaign } = await campaignOf();
    const anonymous = await t.app.inject({
      method: "POST",
      url: "/v1/media-plans",
      headers: browserHeaders(),
      payload: body(campaign.id),
    });
    expect(anonymous.statusCode).toBe(401);

    for (const bad of [
      { totalBudgetMinor: 0 },
      { totalBudgetMinor: -100 },
      { totalBudgetMinor: 1234.5 },
      { totalBudgetMinor: 2_000_000_000 },
      { totalBudgetMinor: "5000" },
      { currency: "KWD" },
      { currency: "usd" },
      { request: "x".repeat(2001) },
      { campaignId: "" },
    ]) {
      const response = await ask(campaign.id, "manager", bad);
      expect(response.statusCode, JSON.stringify(bad)).toBe(400);
    }
    expect(await t.deps.prisma.mediaPlan.count()).toBe(0);
  });

  it("answers an unknown campaign, an archived client's and one with no client the same way", async () => {
    const archived = await createClient({ name: "Old Client" });
    const { campaign: archivedCampaign } = await campaignOf(archived);
    await testDb().client.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const { campaign: noClient } = await seedCampaign({
      createdBy: team.manager,
      status: "PRODUCING",
      brief: null,
    });

    const answers = [];
    for (const id of ["no-such-campaign", archivedCampaign.id, noClient.id]) {
      const response = await ask(id, "manager");
      expect(response.statusCode).toBe(404);
      answers.push(response.json());
    }
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it("waits for the campaign's plan to be approved", async () => {
    const client = await createClient();
    for (const status of ["BRIEFING", "PLANNING"] as const) {
      const { campaign } = await seedCampaign({
        createdBy: team.manager,
        client,
        status,
        brief: testBrief(client),
      });
      expect((await ask(campaign.id, "manager")).statusCode, status).toBe(409);
    }
    expect(await t.deps.prisma.mediaPlan.count()).toBe(0);
  });

  it("allows one version at a time, and another once a stuck one is old", async () => {
    const { campaign } = await campaignOf();
    const first = await asked(campaign.id);
    expect((await ask(campaign.id, "manager")).statusCode).toBe(409);

    await draft(first.id);
    const second = await asked(campaign.id, "manager");
    expect(second.version).toBe(2);
    expect((await plan(first.id)).status).toBe("SUPERSEDED");

    // The job for version 2 never ran; after a while a new request is let through.
    t.clock.set(Date.now() + DRAFT_STALE_MS + 60_000);
    expect((await asked(campaign.id, "manager")).version).toBe(3);
  });
});

describe("GET /v1/media-plans", () => {
  it("lists newest first, filtered by campaign, client and status", async () => {
    const one = await campaignOf();
    const two = await campaignOf();
    const first = await proposed(one.campaign.id);
    const second = await proposed(one.campaign.id);
    const other = await asked(two.campaign.id);

    const list = async (query: string) => {
      const response = await send("GET", `/v1/media-plans${query}`, team.cookies.editor);
      expect(response.statusCode, response.body).toBe(200);
      return response.json<MediaPlanListResponse>().items.map((item) => item.id);
    };
    expect(await list("")).toEqual([other.id, second.id, first.id]);
    expect(await list(`?campaignId=${one.campaign.id}`)).toEqual([second.id, first.id]);
    expect(await list(`?clientId=${two.client.id}`)).toEqual([other.id]);
    expect(await list("?status=PROPOSED")).toEqual([second.id]);
    expect(await list("?status=SUPERSEDED")).toEqual([first.id]);
  });

  it("shows nothing for another client's campaign, a missing plan or an archived client", async () => {
    const one = await campaignOf();
    const two = await campaignOf();
    const made = await proposed(one.campaign.id);

    const mixed = await send(
      "GET",
      `/v1/media-plans?clientId=${two.client.id}&campaignId=${one.campaign.id}`,
      team.cookies.manager,
    );
    expect(mixed.json<MediaPlanListResponse>().items).toEqual([]);

    const missing = await send("GET", "/v1/media-plans/no-such-plan", team.cookies.manager);
    await testDb().client.update({
      where: { id: one.client.id },
      data: { archivedAt: new Date() },
    });
    const hidden = await send("GET", `/v1/media-plans/${made.id}`, team.cookies.manager);
    expect(missing.statusCode).toBe(404);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toEqual(missing.json());
    const list = await send("GET", "/v1/media-plans", team.cookies.manager);
    expect(list.json<MediaPlanListResponse>().items).toEqual([]);
    expect((await approve(made.id)).statusCode).toBe(404);
    expect((await revise(made.id, "Less on Instagram.")).statusCode).toBe(404);
  });
});

describe("mediaplan.draft", () => {
  it("writes a plan that passes every check and stores it for approval", async () => {
    const { campaign } = await campaignOf();
    const made = await asked(campaign.id);
    expect(await draft(made.id)).toEqual({ drafted: true });

    const ready = await plan(made.id);
    expect(ready.status).toBe("PROPOSED");
    expect(ready.error).toBeNull();
    expect(ready.summary).toContain("5,000.00 USD");
    const body = ready.plan;
    expect(body?.platforms.map((entry) => entry.platform)).toEqual(["INSTAGRAM", "TIKTOK"]);
    // The split adds up to the budget to the cent, and every flight sits in the campaign window.
    expect(body?.platforms.reduce((sum, entry) => sum + entry.budgetMinor, 0)).toBe(500_000);
    for (const entry of body?.platforms ?? []) {
      expect(entry.budgetMinor).toBeGreaterThan(0);
      expect(entry.flightStart >= "2027-02-08" && entry.flightEnd <= "2027-03-09").toBe(true);
    }
    const row = await testDb().mediaPlan.findUniqueOrThrow({ where: { id: made.id } });
    expect(row.agentRunId).not.toBeNull();
    expect(await testDb().agentRun.count({ where: { agent: "MEDIA_BUYER", outcome: "OK" } })).toBe(
      1,
    );
  });

  it("plans only the platforms the client has enabled", async () => {
    const client = await createClient({ enabledPlatforms: ["INSTAGRAM"] });
    const { campaign } = await campaignOf(client);
    const ready = await proposed(campaign.id);
    expect(ready.plan?.platforms.map((entry) => entry.platform)).toEqual(["INSTAGRAM"]);
    expect(ready.plan?.platforms[0]?.budgetMinor).toBe(500_000);
  });

  it("shows the ad accounts the client saved, to apply the plan in by hand", async () => {
    const { client, campaign } = await campaignOf();
    await testDb().client.update({
      where: { id: client.id },
      data: { connections: { metaAdAccountId: "act_1234", tiktokAdvertiserId: "98765432" } },
    });
    const ready = await proposed(campaign.id);
    expect(ready.applyIn).toEqual([
      { platform: "INSTAGRAM", service: "Meta ad account", accountId: "act_1234" },
      { platform: "TIKTOK", service: "TikTok advertiser", accountId: "98765432" },
    ]);
    await testDb().client.update({
      where: { id: client.id },
      data: { connections: { tiktokAdvertiserId: "98765432" } },
    });
    expect((await plan(ready.id)).applyIn.map((entry) => entry.platform)).toEqual(["TIKTOK"]);
  });

  it("does nothing for a plan that is gone, finished or belongs to an archived client", async () => {
    const { client, campaign } = await campaignOf();
    expect(await draft("no-such-plan")).toEqual({ skipped: "the plan is gone" });
    const made = await proposed(campaign.id);
    expect(await draft(made.id)).toEqual({ skipped: "the plan is proposed" });

    const next = await asked(campaign.id, "manager");
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    expect(await draft(next.id)).toEqual({ skipped: "the client is archived" });
  });

  describe("when the Media Buyer's numbers are wrong", () => {
    function scripted(replies: string[]): LlmClient & { requests: LlmRequest[] } {
      const requests: LlmRequest[] = [];
      return {
        provider: "mock",
        model: "mock-model",
        requests,
        complete(request) {
          requests.push(request);
          return Promise.resolve({
            text: replies[Math.min(requests.length, replies.length) - 1] ?? "",
            thinking: "",
            stopReason: "end_turn",
            usage: { inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
            model: "mock-model",
            latencyMs: 1,
            refusal: null,
          });
        },
      };
    }

    /** A good plan for the campaign as JSON, and the same plan a cent short. */
    async function replies(campaignId: string) {
      const good = await proposed(campaignId, "manager");
      const reply = { ...good.plan, summary: good.summary };
      const short = structuredClone(reply);
      short.platforms![0]!.budgetMinor -= 1;
      return { good: JSON.stringify(reply), short: JSON.stringify(short) };
    }

    it("sends the problem back to the model, and stores the corrected plan", async () => {
      const { campaign } = await campaignOf();
      const { good, short } = await replies(campaign.id);
      const made = await asked(campaign.id);
      const llm = scripted([short, good]);

      await mediaPlanDraftProcessor(job(made.id), { ...t.deps, llm });

      expect(llm.requests).toHaveLength(2);
      const retry = JSON.stringify(llm.requests[1]?.messages);
      expect(retry).toContain(
        "The platform budgets add up to 4,999.99 USD but the budget is 5,000.00 USD",
      );
      const ready = await plan(made.id);
      expect(ready.status).toBe("PROPOSED");
      expect(ready.plan?.platforms.reduce((sum, entry) => sum + entry.budgetMinor, 0)).toBe(
        500_000,
      );
    });

    it("marks the version failed rather than show a plan that does not add up", async () => {
      const { campaign } = await campaignOf();
      const { short } = await replies(campaign.id);
      const made = await asked(campaign.id);

      const outcome = await mediaPlanDraftProcessor(job(made.id), {
        ...t.deps,
        llm: scripted([short]),
      });

      expect(outcome).toMatchObject({ failed: true, reason: "escalated" });
      const failed = await plan(made.id);
      expect(failed).toMatchObject({ status: "FAILED", plan: null, summary: "" });
      expect(failed.error).toContain(PLAN_FAILED_NOTE);
      expect(failed.error).toContain("add up to");
      // It can't be approved, and asking again makes the next version.
      expect((await approve(made.id, "admin")).statusCode).toBe(409);
      expect((await asked(campaign.id)).version).toBe(3);
    });
  });

  describe("when the reply keeps breaking the contract", () => {
    let faulty: TestApp;

    beforeAll(async () => {
      faulty = await buildTestApp({ env: { MOCK_LLM_FAULTS: "MEDIA_BUYER.plan:invalid*3" } });
    });

    afterAll(async () => {
      await faulty.close();
    });

    it("fails the version with the reason", async () => {
      const { campaign } = await campaignOf();
      const made = await asked(campaign.id);
      expect(await draft(made.id, faulty)).toMatchObject({ failed: true });
      const failed = await plan(made.id);
      expect(failed.status).toBe("FAILED");
      expect(failed.plan).toBeNull();
      expect(failed.error).toContain(PLAN_FAILED_NOTE);
    });
  });
});

describe("POST /v1/media-plans/:id/approve", () => {
  it("is for a manager, and never the person who asked for the plan", async () => {
    const { campaign } = await campaignOf();
    const mine = await proposed(campaign.id, "manager");

    expect((await approve(mine.id, "editor")).statusCode).toBe(403);
    const own = await approve(mine.id, "manager");
    expect(own.statusCode).toBe(403);
    expect(own.json<{ error: { message: string } }>().error.message).toBe(
      "You asked for this plan, so someone else has to approve it.",
    );
    expect((await plan(mine.id)).status).toBe("PROPOSED");

    const response = await approve(mine.id, "admin");
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<MediaPlanDto>()).toMatchObject({
      status: "APPROVED",
      approvedBy: { id: team.admin.id },
      requestedBy: { id: team.manager.id },
    });
    expect(response.json<MediaPlanDto>().approvedAt).not.toBeNull();
  });

  it("records the approval in the audit log", async () => {
    const { campaign } = await campaignOf();
    const made = await proposed(campaign.id, "editor");
    await approve(made.id, "manager");

    const entries = await auditOf(made.id);
    expect(entries.map((entry) => entry.action)).toEqual([
      AUDIT_ACTIONS.mediaPlanRequest,
      AUDIT_ACTIONS.mediaPlanApprove,
    ]);
    expect(entries[1]).toMatchObject({ actorId: team.manager.id });
    expect(entries[1]?.data).toMatchObject({
      version: 1,
      totalBudgetMinor: 500_000,
      requestedById: team.editor.id,
    });
  });

  it("only approves a plan that is waiting, and only once", async () => {
    const { campaign } = await campaignOf();
    const made = await asked(campaign.id);
    expect((await approve(made.id, "admin")).statusCode).toBe(409);
    await draft(made.id);
    expect((await approve(made.id, "admin")).statusCode).toBe(200);
    expect((await approve(made.id, "manager")).statusCode).toBe(409);
    expect((await approve("no-such-plan", "admin")).statusCode).toBe(404);
  });

  it("puts a newer approved plan in place of the older one, and not before", async () => {
    const { campaign } = await campaignOf();
    const first = await proposed(campaign.id);
    await approve(first.id);

    const second = await proposed(campaign.id);
    // Asking again does not touch the plan in force until the new one is approved.
    expect((await plan(first.id)).status).toBe("APPROVED");
    await approve(second.id, "admin");
    expect((await plan(first.id)).status).toBe("SUPERSEDED");
    expect((await plan(second.id)).status).toBe("APPROVED");
  });
});

describe("POST /v1/media-plans/:id/revise", () => {
  it("sends the plan back: the next version answers the feedback and replaces this one", async () => {
    const { campaign } = await campaignOf();
    const first = await proposed(campaign.id, "editor");

    const response = await revise(first.id, "Put less on Instagram.", "manager");
    expect(response.statusCode, response.body).toBe(202);
    const second = response.json<MediaPlanDto>();
    expect(second).toMatchObject({
      version: 2,
      status: "DRAFTING",
      totalBudgetMinor: 500_000,
      currency: "USD",
      requestedBy: { id: team.manager.id },
    });
    expect(second.request).toBe(
      "Dubai and Abu Dhabi only.\n\nChanges asked for after version 1:\nPut less on Instagram.",
    );
    expect((await plan(first.id)).status).toBe("SUPERSEDED");
    expect((await queuedJobs(t.deps)).map((entry) => entry.data)).toContainEqual({
      mediaPlanId: second.id,
    });
    expect((await auditOf(second.id)).map((entry) => entry.action)).toEqual([
      AUDIT_ACTIONS.mediaPlanRevise,
    ]);
    expect((await auditOf(second.id))[0]?.data).toMatchObject({
      fromId: first.id,
      fromVersion: 1,
      version: 2,
    });

    // The Media Buyer is given the feedback and the plan it is about.
    await draft(second.id);
    const redrafted = await plan(second.id);
    expect(redrafted.status).toBe("PROPOSED");
    expect(redrafted.plan?.assumptions.join(" ")).toContain("Put less on Instagram.");
    expect(redrafted.plan?.platforms[0]?.budgetMinor).not.toBe(
      first.plan?.platforms[0]?.budgetMinor,
    );
    // The person who sent it back is its requester, so the person who first asked can approve it.
    expect((await approve(second.id, "manager")).statusCode).toBe(403);
    expect((await approve(second.id, "editor")).statusCode).toBe(403);
    expect((await approve(second.id, "admin")).statusCode).toBe(200);
  });

  it("is for a manager, needs feedback, and only for a plan that is waiting", async () => {
    const { campaign } = await campaignOf();
    const made = await proposed(campaign.id);

    expect((await revise(made.id, "More on TikTok.", "editor")).statusCode).toBe(403);
    expect((await revise(made.id, "   ")).statusCode).toBe(400);
    expect((await revise(made.id, "x".repeat(1501))).statusCode).toBe(400);
    expect((await revise("no-such-plan", "More.")).statusCode).toBe(404);
    expect((await plan(made.id)).status).toBe("PROPOSED");

    await approve(made.id, "admin");
    expect((await revise(made.id, "Too late.")).statusCode).toBe(409);
    expect(await t.deps.prisma.mediaPlan.count()).toBe(1);
  });

  it("refuses when two people send the same plan back, and keeps only one new version", async () => {
    const { campaign } = await campaignOf();
    const made = await proposed(campaign.id);
    const [a, b] = await Promise.all([
      revise(made.id, "More on TikTok.", "manager"),
      revise(made.id, "Less on TikTok.", "admin"),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([202, 409]);
    expect(await t.deps.prisma.mediaPlan.count({ where: { campaignId: campaign.id } })).toBe(2);
  });

  it("stops carrying feedback forward when the request has grown too long", async () => {
    const { campaign } = await campaignOf();
    const made = await proposed(campaign.id);
    await testDb().mediaPlan.update({
      where: { id: made.id },
      data: { request: "x".repeat(9_900) },
    });
    expect((await revise(made.id, "y".repeat(300))).statusCode).toBe(422);
    expect((await plan(made.id)).status).toBe("PROPOSED");
  });
});

describe("GET /v1/media-plans", () => {
  it("lists at most 200 plans, the newest first", async () => {
    const { client, campaign } = await campaignOf();
    const start = Date.UTC(2027, 0, 1);
    await testDb().mediaPlan.createMany({
      data: Array.from({ length: 205 }, (_, n) => ({
        clientId: client.id,
        campaignId: campaign.id,
        version: n + 1,
        totalBudgetMinor: 100_000,
        createdAt: new Date(start + n * 60_000),
      })),
    });

    const response = await send(
      "GET",
      `/v1/media-plans?clientId=${client.id}`,
      team.cookies.manager,
    );
    expect(response.statusCode, response.body).toBe(200);
    const listed = response.json<{ items: MediaPlanDto[] }>().items;
    expect(listed).toHaveLength(200);
    expect(listed.map((item) => item.version)).toEqual(
      Array.from({ length: 200 }, (_, n) => 205 - n),
    );
  });
});
