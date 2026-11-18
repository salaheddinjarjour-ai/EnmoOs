import {
  LlmRequestRejected,
  MockLlm,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
} from "@enmo/agents";
import type { AgentRunDto, AlertListResponse, AuditListResponse } from "@enmo/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { managerIntakeProcessor } from "../../src/jobs/processors/manager-intake";
import { managerPlanProcessor } from "../../src/jobs/processors/manager-plan";
import { JOB, type ManagerIntakeJob, type ManagerPlanJob } from "../../src/jobs/queues";
import { toServiceUser } from "../../src/services/actor";
import {
  archiveCampaign,
  createCampaignFromMessage,
  listMessages,
  postUserMessage,
} from "../../src/services/campaigns";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import { seedProposedPlan, startHarness, type Harness } from "../helpers/harness";

/*
 * Live review item 16: when the provider refused every Manager intake, its words reached only the
 * SSE stream. The campaign-level Manager steps (intake, plan) have no AgentTask to park, so here
 * the failed call keeps the provider's message on its AgentRun (the team's activity view reads
 * it), and the failure is kept as a manager.failed audit row, so GET /v1/dashboard/alerts (the
 * bell, the Command Center, the client's card) lists it until the Manager answers the thread
 * again, or the campaign is archived.
 */

const SCHEMA_REFUSAL =
  '400 {"type":"error","error":{"type":"invalid_request_error","message":"Schemas contains too many parameters with union types (19 parameters with type arrays or anyOf)."}}';

const FULL_BRIEF = "Ramadan campaign — 4 posts on Instagram, March 1–30";

/** Refuses the first `refusals` calls as the provider refused the live intakes, then answers. */
class RefusingLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly model = "mock-refusing";
  readonly #answer = new MockLlm();
  constructor(private refusals: number) {}
  complete(request: LlmRequest): Promise<LlmResponse> {
    if (this.refusals <= 0) return this.#answer.complete(request);
    this.refusals -= 1;
    return Promise.reject(new LlmRequestRejected({ status: 400, message: SCHEMA_REFUSAL }));
  }
}

/** The provider is down for every attempt of the job. */
class DownLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly model = "mock-down";
  complete(): Promise<LlmResponse> {
    return Promise.reject(new Error("529 overloaded_error: Overloaded"));
  }
}

function attempt<T>(name: string, data: T, attemptsMade: number) {
  return { id: `${name}-attempt-${attemptsMade}`, name, data, attemptsMade, opts: { attempts: 3 } };
}

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

async function get(h: Harness, url: string, cookie?: string) {
  return h.app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
}

async function alertsOf(h: Harness, cookie: string, query = "") {
  const response = await get(h, `/v1/dashboard/alerts${query}`, cookie);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<AlertListResponse>().items;
}

describe("a Manager step the provider refuses", () => {
  it("keeps the provider's words on the run and the alert open until the Manager answers", async () => {
    const h = (harness = await startHarness({ llm: new RefusingLlm(1), workers: false }));
    const admin = await createUser({ role: "ADMIN" });
    const editor = await createUser({ role: "EDITOR" });
    const asAdmin = await sessionCookieFor(admin, { now: h.clock.now() });
    const asEditor = await sessionCookieFor(editor, { now: h.clock.now() });
    const client = await createClient({ name: "Barada Pack", enabledPlatforms: ["INSTAGRAM"] });
    const user = toServiceUser(admin, null);
    const campaign = await createCampaignFromMessage(h.deps, user, {
      clientId: client.id,
      message: FULL_BRIEF,
    });
    const [message] = await listMessages(h.deps, campaign.threadId);
    const job: ManagerIntakeJob = { campaignId: campaign.id, messageId: message?.id ?? "" };
    const logged = vi.spyOn(h.deps.logger, "error");

    await managerIntakeProcessor(attempt(JOB.managerIntake, job, 0), h.deps);

    // The job ends normally, so the API's log has to say it, the provider's words included.
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({ campaignId: campaign.id, action: "intake", reason: "API_ERROR" }),
      expect.stringContaining("too many parameters with union types"),
    );

    // The failed call keeps the provider's words, for the activity view.
    const run = await testDb().agentRun.findFirstOrThrow({ where: { campaignId: campaign.id } });
    expect(run).toMatchObject({ agent: "MANAGER", action: "intake", outcome: "API_ERROR" });
    const why = {
      path: "",
      message: `The model provider rejected the request: ${SCHEMA_REFUSAL}`,
      // The provider's status, kept as a code for the health list's playbooks.
      code: "provider.http_400",
    };
    expect(run.validationErrors).toEqual([why]);
    const detail = await get(h, `/v1/agent-runs/${run.id}`, asEditor);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json<AgentRunDto>()).toMatchObject({ issueCount: 1, validationErrors: [why] });
    // Signed-in team only: the activity reads are behind a session like every /v1 read.
    expect((await get(h, `/v1/agent-runs/${run.id}`)).statusCode).toBe(401);
    expect((await get(h, `/v1/campaigns/${campaign.id}/agent-runs`)).statusCode).toBe(401);

    // The alert is kept: the bell and the Command Center list it, for all clients and for this one.
    const open = {
      id: `manager:${campaign.id}`,
      kind: "escalated",
      entityType: "Campaign",
      entityId: campaign.id,
      clientId: client.id,
      campaignId: campaign.id,
      postId: null,
      href: `/brief/${campaign.id}`,
      action: null,
    };
    const [alert, ...others] = await alertsOf(h, asEditor);
    expect(others).toEqual([]);
    expect(alert).toMatchObject(open);
    expect(alert?.message).toMatch(
      /^Manager intake had its request rejected by the model provider/,
    );
    expect(alert?.message).toContain("too many parameters with union types");
    expect(await alertsOf(h, asEditor, `?clientId=${client.id}`)).toEqual([alert]);
    const other = await createClient({ name: "Other Co" });
    expect(await alertsOf(h, asEditor, `?clientId=${other.id}`)).toEqual([]);

    // The audit trail an admin reads holds it too; an editor can't read the audit.
    const audit = await get(
      h,
      `/v1/audit?action=manager.failed&entityType=Campaign&entityId=${campaign.id}`,
      asAdmin,
    );
    expect(audit.statusCode, audit.body).toBe(200);
    expect(audit.json<AuditListResponse>().items).toEqual([
      expect.objectContaining({
        actor: null,
        data: expect.objectContaining({
          step: "intake",
          kind: "escalated",
          reason: "API_ERROR",
        }) as unknown,
      }),
    ]);
    expect((await get(h, "/v1/audit", asEditor)).statusCode).toBe(403);

    // The brief is sent again and the Manager answers it: nothing is left to look at.
    const resent = await postUserMessage(h.deps, user, campaign.threadId, FULL_BRIEF);
    await managerIntakeProcessor(
      attempt(JOB.managerIntake, { campaignId: campaign.id, messageId: resent.id }, 0),
      h.deps,
    );
    const answered = await testDb().campaign.findUniqueOrThrow({ where: { id: campaign.id } });
    expect(answered.status).toBe("PLANNING");
    expect(await alertsOf(h, asEditor)).toEqual([]);
    // Every open page is told, not only the tabs watching this thread: another PM's bell and
    // Command Center drop the alert too.
    const resolved = async () =>
      (
        await testDb().realtimeEvent.findMany({
          where: { channel: "global", type: "alert.resolved" },
          orderBy: { id: "asc" },
        })
      ).map((event) => event.payload);
    expect(await resolved()).toEqual([
      { entityType: "Campaign", entityId: campaign.id, clientId: client.id },
    ]);

    // The Manager's next answer (the plan) has nothing left to resolve.
    const plan: ManagerPlanJob = {
      campaignId: campaign.id,
      version: 1,
      changeRequest: null,
      previousGraphId: null,
    };
    await managerPlanProcessor(attempt(JOB.managerPlan, plan, 0), h.deps);
    expect(await testDb().taskGraph.count({ where: { campaignId: campaign.id } })).toBe(1);
    expect(await resolved()).toHaveLength(1);
  });

  it("lists a job that failed every attempt as failed, until the campaign is archived", async () => {
    const h = (harness = await startHarness({ llm: new DownLlm(), workers: false }));
    const seeded = await seedProposedPlan(h, { postCount: 1 });
    const cookie = await sessionCookieFor(seeded.admin, { now: h.clock.now() });
    // The brief is locked and its first plan was queued, but never landed.
    await testDb().taskGraph.deleteMany({ where: { campaignId: seeded.campaignId } });
    const job: ManagerPlanJob = {
      campaignId: seeded.campaignId,
      version: 1,
      changeRequest: null,
      previousGraphId: null,
    };

    // While BullMQ has retries left nothing is raised: the next attempt may well work.
    for (const made of [0, 1]) {
      await expect(
        managerPlanProcessor(attempt(JOB.managerPlan, job, made), h.deps),
      ).rejects.toThrow(/Overloaded/);
    }
    expect(await alertsOf(h, cookie)).toEqual([]);

    await expect(managerPlanProcessor(attempt(JOB.managerPlan, job, 2), h.deps)).rejects.toThrow(
      /Overloaded/,
    );
    const [alert, ...others] = await alertsOf(h, cookie);
    expect(others).toEqual([]);
    expect(alert).toMatchObject({
      id: `manager:${seeded.campaignId}`,
      kind: "failed",
      entityType: "Campaign",
      clientId: seeded.client.id,
    });
    expect(alert?.message).toMatch(/^Manager plan failed after every retry: 529/);

    await archiveCampaign(h.deps, toServiceUser(seeded.admin, null), seeded.campaignId);
    expect(await alertsOf(h, cookie)).toEqual([]);
  });
});
