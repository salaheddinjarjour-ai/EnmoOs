import { randomUUID } from "node:crypto";
import {
  realtimeRedisChannel,
  type AgentLiveAttemptListResponse,
  type AgentRunDto,
  type AgentRunListResponse,
  type AgentStreamPayload,
  type ManagerIntakeInput,
  type RealtimeEnvelope,
} from "@enmo/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runAgentFor } from "../../src/orchestrator/agent-run";
import { liveSetKey } from "../../src/realtime/agent-stream";
import { parseEnvelope } from "../../src/realtime/hub";
import { buildTestApp, testConfig, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { waitFor } from "../helpers/harness";
import {
  createTeam,
  seedCampaign,
  seedPipeline,
  sender,
  type Team,
} from "../helpers/route-fixtures";

/*
 * The live activity drawer's server side: runAgentFor streams a run as agent.stream frames on the
 * campaign's thread channel (ephemeral: id "", never stored), keeps the attempt readable from
 * GET /v1/campaigns/:id/agent-streams while it runs, and stores the thinking beside the reply on
 * each AgentRun, readable from GET /v1/campaigns/:id/agent-runs and GET /v1/agent-runs/:id.
 */

const PREFIX = `test-agent-stream-${randomUUID().slice(0, 8)}`;

let t: TestApp;
let team: Team;
let subscriber: Redis;
const frames: RealtimeEnvelope[] = [];
const send = sender(() => t.app);

beforeAll(async () => {
  // MockLlm spends 300ms per call streaming; frames go out every 20ms.
  t = await buildTestApp({
    env: { BULLMQ_PREFIX: PREFIX, MOCK_LLM_DELAY_MS: "300", AGENT_STREAM_FLUSH_MS: "20" },
  });
  subscriber = new Redis(testConfig().REDIS_URL, { lazyConnect: true });
  subscriber.on("message", (_channel: string, message: string) => {
    const envelope = parseEnvelope(message);
    if (envelope) frames.push(envelope);
  });
  await subscriber.connect();
  await subscriber.subscribe(realtimeRedisChannel(PREFIX));
});

afterAll(async () => {
  subscriber.disconnect();
  await t.close();
});

beforeEach(async () => {
  frames.length = 0;
  team = await createTeam();
});

function intakeInput(client: { id: string; name: string }): ManagerIntakeInput {
  return {
    thread: [
      {
        role: "USER",
        kind: "TEXT",
        agent: null,
        content: `Ramadan campaign for ${client.name} — 3 posts on Instagram, 1–20 March, push the iced line`,
      },
    ],
    clients: [{ id: client.id, name: client.name, enabledPlatforms: ["INSTAGRAM"] }],
    selectedClientId: client.id,
    today: "2027-02-01",
    allowClarify: true,
    brand: null,
  };
}

function streamFrames(campaignId: string): (RealtimeEnvelope & { type: "agent.stream" })[] {
  return frames.filter(
    (frame): frame is RealtimeEnvelope & { type: "agent.stream" } =>
      frame.type === "agent.stream" && frame.payload.campaignId === campaignId,
  );
}

const joined = (payloads: readonly AgentStreamPayload[], field: "thinking" | "text") =>
  payloads.map((payload) => payload[field]).join("");

describe("runAgentFor: the live stream", () => {
  it("streams start, deltas and end in order on the thread, and stores the same thinking", async () => {
    const client = await createClient();
    const { campaign, threadId } = await seedCampaign({ createdBy: team.manager, client });

    await runAgentFor(t.deps, "MANAGER.intake", intakeInput(client), {
      taskId: null,
      campaignId: campaign.id,
      clientId: client.id,
    });

    const received = await waitFor(() => {
      const mine = streamFrames(campaign.id);
      return mine.at(-1)?.payload.phase === "end" ? mine : null;
    });
    expect(
      received.every((frame) => frame.id === "" && frame.channel === `thread:${threadId}`),
    ).toBe(true);
    const payloads = received.map((frame) => frame.payload);
    expect(payloads.map((payload) => payload.seq)).toEqual(payloads.map((_, index) => index));
    expect(payloads[0]).toMatchObject({
      phase: "start",
      attempt: 1,
      agent: "MANAGER",
      action: "intake",
    });
    expect(payloads.slice(1, -1).every((payload) => payload.phase === "delta")).toBe(true);
    expect(payloads.length).toBeGreaterThan(3);
    expect(payloads.at(-1)).toMatchObject({ phase: "end", outcome: "OK" });
    expect(new Set(payloads.map((payload) => payload.streamId)).size).toBe(1);

    const run = await testDb().agentRun.findFirstOrThrow({ where: { campaignId: campaign.id } });
    expect(run.streamId).toBe(payloads[0]!.streamId);
    expect(run.thinkingText).toContain("Reading the brief");
    expect(joined(payloads, "thinking")).toBe(run.thinkingText);
    expect(joined(payloads, "text")).toBe(run.responseText);

    // Live only: nothing stored for replay, and the live set is empty again.
    expect(await testDb().realtimeEvent.count({ where: { type: "agent.stream" } })).toBe(0);
    expect(await t.deps.redis.scard(liveSetKey(t.deps, campaign.id))).toBe(0);
  });

  it("serves the attempt so far to a page that opens mid-run, then nothing once it ends", async () => {
    const client = await createClient();
    const { campaign } = await seedCampaign({ createdBy: team.manager, client });

    const running = runAgentFor(t.deps, "MANAGER.intake", intakeInput(client), {
      taskId: null,
      campaignId: campaign.id,
      clientId: client.id,
    });
    const seen = await waitFor(() =>
      streamFrames(campaign.id).find((frame) => frame.payload.phase === "delta"),
    );

    const response = await send(
      "GET",
      `/v1/campaigns/${campaign.id}/agent-streams`,
      team.cookies.editor,
    );
    expect(response.statusCode, response.body).toBe(200);
    const [live, ...rest] = response.json<AgentLiveAttemptListResponse>().items;
    expect(rest).toEqual([]);
    expect(live).toMatchObject({
      streamId: seen.payload.streamId,
      campaignId: campaign.id,
      agent: "MANAGER",
      action: "intake",
      attempt: 1,
    });
    expect(live!.seq).toBeGreaterThanOrEqual(seen.payload.seq);
    // Exactly the frames up to its seq, folded in order.
    const upTo = await waitFor(() => {
      const payloads = streamFrames(campaign.id)
        .map((frame) => frame.payload)
        .filter((payload) => payload.seq <= live!.seq);
      return payloads.length === live!.seq + 1 ? payloads : null;
    });
    expect(live!.thinking).toBe(joined(upTo, "thinking"));
    expect(live!.text).toBe(joined(upTo, "text"));
    expect(live!.thinking.length).toBeGreaterThan(0);

    await running;
    const after = await send(
      "GET",
      `/v1/campaigns/${campaign.id}/agent-streams`,
      team.cookies.editor,
    );
    expect(after.json<AgentLiveAttemptListResponse>().items).toEqual([]);
  });

  it("names the task's post, and streams nothing for a run outside a campaign", async () => {
    const client = await createClient();
    const { campaign, tasks } = await seedPipeline({
      createdBy: team.manager,
      client,
      postCount: 1,
    });
    const task = tasks[0]!;

    await runAgentFor(t.deps, "MANAGER.intake", intakeInput(client), {
      taskId: task.id,
      campaignId: campaign.id,
      clientId: client.id,
    });
    const end = await waitFor(() =>
      streamFrames(campaign.id).find((frame) => frame.payload.phase === "end"),
    );
    expect(end.payload).toMatchObject({ taskId: task.id, postRef: "p1" });

    const before = frames.length;
    await runAgentFor(t.deps, "MANAGER.intake", intakeInput(client), {
      taskId: null,
      campaignId: null,
      clientId: client.id,
    });
    const stored = await testDb().agentRun.findFirstOrThrow({
      where: { campaignId: null, clientId: client.id },
    });
    expect(stored.streamId).toBeNull();
    expect(stored.thinkingText).toContain("Reading the brief");
    expect(frames.slice(before).filter((frame) => frame.type === "agent.stream")).toEqual([]);
  });
});

describe("GET /v1/campaigns/:id/agent-runs and /v1/agent-runs/:id", () => {
  it("lists a campaign's attempts oldest first, by agent, and shows one in full", async () => {
    const client = await createClient();
    const { campaign, tasks } = await seedPipeline({
      createdBy: team.manager,
      client,
      postCount: 1,
    });
    const db = testDb();
    const base = {
      campaignId: campaign.id,
      clientId: client.id,
      model: "mock:claude-sonnet-5",
      promptVersion: "v1",
      inputSnapshot: { post: { ref: "p1" } },
    };
    const first = await db.agentRun.create({
      data: {
        ...base,
        taskId: tasks[0]!.id,
        agent: "COPYWRITER",
        action: "write",
        attempt: 1,
        outcome: "INVALID_OUTPUT",
        responseText: "{}",
        thinkingText: "Forgot the CTA.",
        streamId: "st_a",
        validationErrors: [{ path: "cta", message: "Required" }],
        createdAt: new Date("2027-02-01T10:00:00Z"),
      },
    });
    await db.agentRun.create({
      data: {
        ...base,
        taskId: tasks[0]!.id,
        agent: "COPYWRITER",
        action: "write",
        attempt: 2,
        outcome: "OK",
        streamId: "st_a",
        createdAt: new Date("2027-02-01T10:00:05Z"),
      },
    });
    await db.agentRun.create({
      data: {
        ...base,
        taskId: null,
        agent: "MANAGER",
        action: "plan",
        attempt: 1,
        outcome: "OK",
        createdAt: new Date("2027-02-01T09:00:00Z"),
      },
    });

    const all = await send("GET", `/v1/campaigns/${campaign.id}/agent-runs`, team.cookies.editor);
    expect(all.statusCode, all.body).toBe(200);
    const items = all.json<AgentRunListResponse>().items;
    expect(items.map((run) => [run.agent, run.attempt, run.postRef])).toEqual([
      ["MANAGER", 1, null],
      ["COPYWRITER", 1, "p1"],
      ["COPYWRITER", 2, "p1"],
    ]);
    expect(items[1]).toMatchObject({ outcome: "INVALID_OUTPUT", issueCount: 1, streamId: "st_a" });
    expect(items[1]).not.toHaveProperty("thinking");

    const copy = await send(
      "GET",
      `/v1/campaigns/${campaign.id}/agent-runs?agent=COPYWRITER`,
      team.cookies.editor,
    );
    expect(copy.json<AgentRunListResponse>().items.map((run) => run.attempt)).toEqual([1, 2]);

    const one = await send("GET", `/v1/agent-runs/${first.id}`, team.cookies.editor);
    expect(one.statusCode, one.body).toBe(200);
    expect(one.json<AgentRunDto>()).toMatchObject({
      id: first.id,
      thinking: "Forgot the CTA.",
      responseText: "{}",
      validationErrors: [{ path: "cta", message: "Required" }],
      input: { post: { ref: "p1" } },
      postRef: "p1",
    });

    expect(
      (await send("GET", `/v1/campaigns/missing/agent-runs`, team.cookies.editor)).statusCode,
    ).toBe(404);
    expect((await send("GET", `/v1/agent-runs/missing`, team.cookies.editor)).statusCode).toBe(404);
  });
});
