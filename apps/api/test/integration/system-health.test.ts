import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Prisma } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  providerErrorCode,
  RULE_CODE,
  type HealthItemDto,
  type HealthListResponse,
  type QueueReportDto,
  type SystemEventListResponse,
  type SystemOverviewDto,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getAgentDefinition } from "@enmo/agents";
import type { ProcessorRegistry } from "../../src/jobs/registry";
import { keepSchedulers, startWorkers } from "../../src/jobs/runtime";
import { registerSchedulers, restoreMissingSchedulers } from "../../src/jobs/schedulers";
import { DAY_MS, MINUTE_MS } from "../../src/lib/clock";
import { INTAKE_UNAVAILABLE_REPLY } from "../../src/orchestrator/agent-failure";
import { sweep } from "../../src/orchestrator/sweeper";
import { requireCap } from "../../src/plugins/rbac";
import {
  recordStart,
  recordSystemEvent,
  resetSystemEventLimits,
} from "../../src/services/health/system-events";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { PHASE2_PIPELINE, startHarness, waitFor } from "../helpers/harness";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  seedCampaign,
  seedPipeline,
  seedPlan,
  sender,
  testBrief,
  testPlan,
  type Team,
} from "../helpers/route-fixtures";

/*
 * The health list (Fixer phase 0, no AI): GET /v1/system/health and what feeds it. Each "done
 * when" line of the phase is a test here, on a state rebuilt in the database.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);

beforeAll(async () => {
  t = await buildTestApp({
    // A route that fails, to see what a server error leaves behind.
    routes: (app) => {
      app.get(
        "/boom",
        { onRequest: requireCap("dashboard.read"), config: { clients: "none" } },
        () => {
          throw new Error("the client's words: launch the secret flavour on Friday");
        },
      );
    },
  });
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  // Rows the app writes take the database's time, so each test starts with the clock on it.
  t.clock.set(Date.now());
  team = await createTeam();
  await obliterateQueues(t.deps);
  resetSystemEventLimits();
});

async function health(cookie: string, query = ""): Promise<HealthItemDto[]> {
  const response = await send("GET", `/v1/system/health${query}`, cookie);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<HealthListResponse>().items;
}

const ago = (ms: number) => new Date(t.clock.now().getTime() - ms);

/** A 2-post pipeline in production whose p1 draft is stopped (ESCALATED). */
async function stopped(status: "ESCALATED" | "FAILED" = "ESCALATED") {
  const client = await createClient();
  const pipeline = await seedPipeline({ createdBy: team.manager, client, postCount: 2 });
  const [write] = pipeline.tasks;
  const post = pipeline.posts[0];
  if (!write || !post) throw new Error("nothing seeded");
  const db = testDb();
  await db.agentTask.update({
    where: { id: write.id },
    data: {
      status,
      contractAttempts: 3,
      error: "Copywriter (write, p1) kept returning output that breaks its contract.",
      queuedAt: ago(5 * MINUTE_MS),
      finishedAt: ago(MINUTE_MS),
    },
  });
  await db.post.update({
    where: { id: post.id },
    data: { status: "DRAFTING", needsAttention: true, attentionReason: "Copywriter escalated" },
  });
  // Its QA step has not run yet.
  await db.agentTask.updateMany({
    where: { postId: post.id, id: { not: write.id } },
    data: { status: "PENDING", startedAt: null, finishedAt: null },
  });
  await db.approvalRequest.deleteMany({ where: { postId: post.id } });
  return { ...pipeline, client, write, post };
}

/** The attempts a stopped step left behind, oldest first. */
async function attempts(
  taskId: string,
  campaignId: string,
  runs: readonly {
    promptVersion: string;
    outcome?: "INVALID_OUTPUT" | "API_ERROR";
    issues: Prisma.InputJsonValue;
  }[],
) {
  for (const [index, run] of runs.entries()) {
    await testDb().agentRun.create({
      data: {
        taskId,
        campaignId,
        agent: "COPYWRITER",
        action: "write",
        attempt: (index % 3) + 1,
        model: "mock",
        promptVersion: run.promptVersion,
        outcome: run.outcome ?? "INVALID_OUTPUT",
        validationErrors: run.issues,
        createdAt: ago((runs.length - index) * 1000),
      },
    });
  }
}

/** The escalation a hand-off writes in the campaign's chat, with its reason. */
async function escalation(threadId: string, taskId: string, postId: string, reason: string) {
  await testDb().chatMessage.create({
    data: {
      threadId,
      role: "AGENT",
      agent: "MANAGER",
      kind: "ESCALATION",
      content: "It needs a human.",
      payload: {
        taskId,
        agent: "COPYWRITER",
        action: "write",
        postId,
        postRef: "p1",
        reason,
        issues: [],
      },
    },
  });
}

/** A job that died with its worker: BullMQ keeps it on record as failed, under the id it had. */
async function lostJob(name: string, data: Record<string, unknown>, jobId: string) {
  const dying: ProcessorRegistry = {
    agents: { [name]: () => Promise.reject(new Error("the worker went away")) },
    media: {},
    ops: {},
  };
  const queue = t.deps.queues.queue("agents");
  const workers = await startWorkers(t.deps, { registry: dying, schedulers: false });
  try {
    await queue.add(name, data, { jobId, attempts: 1 });
    await waitFor(async () => ((await queue.getJobCounts("failed")).failed ?? 0) >= 1);
  } finally {
    await workers.close();
  }
}

const TOO_LONG = [
  {
    path: "script.scenes[1].durationSec",
    code: RULE_CODE.copySceneTooShortForText,
    message: "Scene 1 lasts 1s, too short for its on-screen text to be typed and read.",
  },
];

describe("GET /v1/system/health", () => {
  it("is empty on a clean system", async () => {
    const client = await createClient();
    await seedPipeline({ createdBy: team.manager, client, postCount: 2 });
    expect(await health(team.cookies.admin)).toEqual([]);
    expect(await health(team.cookies.editor)).toEqual([]);
  });

  it("says the step changed since it failed, and never promises on that alone", async () => {
    const { write, campaign, post } = await stopped();
    await attempts(write.id, campaign.id, [
      { promptVersion: "copywriter.write.v1.s00000000", issues: TOO_LONG },
      { promptVersion: "copywriter.write.v1.s00000000", issues: TOO_LONG },
      { promptVersion: "copywriter.write.v1.s00000000", issues: TOO_LONG },
    ]);

    const [item, ...rest] = await health(team.cookies.editor, `?campaignId=${campaign.id}`);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({
      id: `agent-task:${write.id}`,
      source: "alert",
      kind: "escalated",
      cause: "work",
      playbook: "step.rules-changed",
      retry: "may_pass",
      postId: post.id,
      campaignId: campaign.id,
    });
    expect(item?.explanation).toContain("changed after it failed");
    expect(item?.explanation).toContain("a release changed its rules or instructions");
    expect(item?.explanation).toContain("has not been tried on what the step runs on now");

    // The step passing for another post says nothing about this stop: still a maybe.
    await testDb().agentRun.create({
      data: {
        campaignId: campaign.id,
        agent: "COPYWRITER",
        action: "write",
        attempt: 1,
        model: "mock",
        promptVersion: getAgentDefinition("COPYWRITER.write").promptVersion,
        outcome: "OK",
      },
    });
    const [after] = await health(team.cookies.editor, `?campaignId=${campaign.id}`);
    expect(after).toMatchObject({ playbook: "step.rules-changed", retry: "may_pass" });
  });

  it("does not say the rules changed when the step still runs on the version that failed", async () => {
    const { write, campaign } = await stopped();
    const current = getAgentDefinition("COPYWRITER.write").promptVersion;
    await attempts(write.id, campaign.id, [
      { promptVersion: current, issues: TOO_LONG },
      { promptVersion: current, issues: TOO_LONG },
      { promptVersion: current, issues: TOO_LONG },
    ]);
    const [item] = await health(team.cookies.manager);
    expect(item).toMatchObject({
      playbook: "rules.same-failure",
      retry: "may_pass",
      cause: "work",
    });
    expect(item?.explanation).toContain("Scene 1 lasts 1s");
  });

  it("says Retry cannot work, and why, for a stop no retry can pass", async () => {
    const { write, threadId, post } = await stopped("FAILED");
    await escalation(threadId, write.id, post.id, "INVALID_INPUT");

    const [item] = await health(team.cookies.manager);
    expect(item).toMatchObject({
      id: `agent-task:${write.id}`,
      kind: "failed",
      cause: "code",
      playbook: "input.rejected",
      retry: "cannot",
    });
    expect(item?.explanation).toContain("Retry rebuilds the same request");
    expect(item?.explanation).toContain("needs a release");
  });

  it("reads the newest escalation of a step that was retried and stopped again", async () => {
    const { write, threadId, post } = await stopped("FAILED");
    await escalation(threadId, write.id, post.id, "INVALID_INPUT");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await escalation(threadId, write.id, post.id, "STUCK");
    const [item] = await health(team.cookies.manager);
    // Stalled, and no agent work has run since: it is not known whether the workers are up.
    expect(item).toMatchObject({ playbook: "step.stalled", retry: "may_pass" });
  });

  it("does not read a reason, or attempts, from before the round that stopped", async () => {
    // It stopped on its rules an hour ago and was retried five minutes ago; the retry stopped
    // with nothing recorded about why. The old escalation and the old attempts say nothing
    // about this stop.
    const { write, threadId, post, campaign } = await stopped("FAILED");
    const db = testDb();
    await db.chatMessage.create({
      data: {
        threadId,
        role: "AGENT",
        agent: "MANAGER",
        kind: "ESCALATION",
        content: "It needs a human.",
        createdAt: ago(60 * MINUTE_MS),
        payload: {
          taskId: write.id,
          agent: "COPYWRITER",
          action: "write",
          postId: post.id,
          postRef: "p1",
          reason: "INVALID_OUTPUT",
          issues: [],
        },
      },
    });
    for (const attempt of [1, 2, 3]) {
      await db.agentRun.create({
        data: {
          taskId: write.id,
          campaignId: campaign.id,
          agent: "COPYWRITER",
          action: "write",
          attempt,
          model: "mock",
          promptVersion: "copywriter.write.v1.s00000000",
          outcome: "INVALID_OUTPUT",
          validationErrors: TOO_LONG,
          createdAt: ago((61 - attempt) * MINUTE_MS),
        },
      });
    }
    const [item] = await health(team.cookies.manager);
    expect(item).toMatchObject({ cause: "unknown", playbook: null, retry: null });
  });

  it("says a failure no playbook knows is unknown, not a guess", async () => {
    const { write } = await stopped();
    const [item] = await health(team.cookies.manager);
    expect(item).toMatchObject({
      id: `agent-task:${write.id}`,
      cause: "unknown",
      playbook: null,
      retry: null,
      explanation: null,
    });
  });

  it("reads a provider outage as over only once the provider has answered again", async () => {
    const { write, campaign } = await stopped("FAILED");
    await attempts(write.id, campaign.id, [
      {
        promptVersion: "x",
        outcome: "API_ERROR",
        // As the runner stores it: the provider's words, and its status as a code.
        issues: [
          {
            path: "",
            message: "The model call failed: 529 overloaded_error",
            code: providerErrorCode(529),
          },
        ],
      },
    ]);
    const [item] = await health(team.cookies.manager);
    expect(item).toMatchObject({ playbook: "provider.down-now", retry: "may_pass" });

    // Twenty minutes on, nothing else has been asked of the provider: still not known.
    t.clock.advance(20 * MINUTE_MS);
    const [later] = await health(team.cookies.manager);
    expect(later).toMatchObject({ playbook: "provider.was-down", retry: "may_pass" });

    // Another step gets an answer: now there is something to go on.
    await testDb().agentRun.create({
      data: {
        agent: "MANAGER",
        action: "intake",
        attempt: 1,
        model: "mock",
        promptVersion: "x",
        outcome: "OK",
      },
    });
    const [back] = await health(team.cookies.manager);
    expect(back).toMatchObject({ playbook: "provider.back", retry: "should_pass" });
  });

  it("names the key, and says Retry cannot work, when the provider refuses it", async () => {
    // A wrong key throws on every attempt, so the step ends FAILED with API_ERROR attempts.
    const { write, campaign, threadId, post } = await stopped("FAILED");
    await escalation(threadId, write.id, post.id, "FAILED");
    const refused = {
      promptVersion: "x",
      outcome: "API_ERROR" as const,
      issues: [
        {
          path: "",
          message:
            'The model call failed: 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
          code: providerErrorCode(401),
        },
      ],
    };
    await attempts(write.id, campaign.id, [refused, refused, refused]);
    const [item] = await health(team.cookies.manager);
    expect(item).toMatchObject({
      playbook: "provider.key-refused",
      cause: "setting",
      setting: "ANTHROPIC_API_KEY",
      retry: "cannot",
    });
  });
});

describe("what the health list does not flag", () => {
  it("a post waiting for approval", async () => {
    const client = await createClient();
    const { posts } = await seedPipeline({ createdBy: team.manager, client, postCount: 1 });
    await testDb().post.update({ where: { id: posts[0]!.id }, data: { updatedAt: ago(DAY_MS) } });
    expect(await health(team.cookies.admin)).toEqual([]);
  });

  it("a step waiting on its renders", async () => {
    const client = await createClient();
    const { posts, tasks } = await seedPipeline({ createdBy: team.manager, client, postCount: 1 });
    const db = testDb();
    await db.post.update({
      where: { id: posts[0]!.id },
      data: { status: "VISUALIZING", updatedAt: ago(DAY_MS) },
    });
    await db.agentTask.update({ where: { id: tasks[1]!.id }, data: { status: "WAITING" } });
    expect(await health(team.cookies.admin)).toEqual([]);
  });

  it("a step held for the daily budget (the budget itself is a setting, not stuck work)", async () => {
    const client = await createClient();
    const { posts, tasks } = await seedPipeline({ createdBy: team.manager, client, postCount: 1 });
    const db = testDb();
    await db.post.update({
      where: { id: posts[0]!.id },
      data: { status: "DRAFTING", updatedAt: ago(DAY_MS) },
    });
    await db.agentTask.update({ where: { id: tasks[0]!.id }, data: { status: "BLOCKED_BUDGET" } });

    const items = await health(team.cookies.admin);
    expect(items.map((item) => item.id)).toEqual(["budget"]);
    expect(items[0]).toMatchObject({ cause: "setting", setting: "DAILY_TOKEN_CAP", retry: null });
    expect(items[0]?.explanation).toContain("Nothing is broken");
  });

  it("a plan that waits for the team to approve it", async () => {
    const client = await createClient();
    const { posts, tasks, graph } = await seedPipeline({
      createdBy: team.manager,
      client,
      postCount: 1,
      postStatus: "DRAFTING",
      campaignStatus: "PLANNING",
    });
    const db = testDb();
    await db.taskGraph.update({ where: { id: graph.id }, data: { status: "PROPOSED" } });
    await db.agentTask.updateMany({
      where: { id: { in: tasks.map((task) => task.id) } },
      data: { status: "PENDING" },
    });
    await db.post.update({ where: { id: posts[0]!.id }, data: { updatedAt: ago(DAY_MS) } });
    expect(await health(team.cookies.admin)).toEqual([]);
  });

  it("a brief that waits for the team's answer, and one nobody came back to", async () => {
    const waiting = await seedCampaign({ createdBy: team.manager });
    const abandoned = await seedCampaign({ createdBy: team.manager });
    const db = testDb();
    await db.chatMessage.create({
      data: {
        threadId: waiting.threadId,
        role: "AGENT",
        agent: "MANAGER",
        kind: "CLARIFY",
        content: "Which client is this for?",
        payload: { question: "Which client is this for?" },
        createdAt: ago(2 * 60 * MINUTE_MS),
      },
    });
    await db.chatMessage.create({
      data: {
        threadId: abandoned.threadId,
        role: "USER",
        userId: team.manager.id,
        kind: "TEXT",
        content: "Something for the summer",
        createdAt: ago(3 * DAY_MS),
      },
    });

    const report = await sweep(t.deps);
    expect(report).toMatchObject({ requeuedLostReplies: 0, lostRepliesToldToChat: 0 });
    expect(await queuedJobs(t.deps)).toEqual([]);
    expect(await health(team.cookies.admin)).toEqual([]);
  });
});

describe("stranded posts", () => {
  it("flags a post in production that no step is working on, waiting or stopped", async () => {
    const client = await createClient();
    const { posts, campaign } = await seedPipeline({
      createdBy: team.manager,
      client,
      postCount: 1,
      postStatus: "ADAPTING",
    });
    const post = posts[0]!;
    await testDb().post.update({
      where: { id: post.id },
      data: { updatedAt: ago(31 * MINUTE_MS) },
    });

    const [item, ...rest] = await health(team.cookies.editor);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({
      id: `stranded-post:${post.id}`,
      source: "work",
      cause: "code",
      retry: null,
      playbook: "post.stranded",
      postId: post.id,
      campaignId: campaign.id,
      href: `/brief/${campaign.id}`,
    });
    expect(item?.title).toBe(
      "p1 reads as being cut for its platforms, but no step is working on it, waiting or stopped.",
    );
  });

  it("leaves a post alone while it is between two steps", async () => {
    const client = await createClient();
    const { posts } = await seedPipeline({
      createdBy: team.manager,
      client,
      postCount: 1,
      postStatus: "ADAPTING",
    });
    await testDb().post.update({
      where: { id: posts[0]!.id },
      data: { updatedAt: ago(5 * MINUTE_MS) },
    });
    expect(await health(team.cookies.admin)).toEqual([]);
  });
});

describe("who sees what", () => {
  it("shows the server's own faults to an admin only", async () => {
    await recordSystemEvent(t.deps, {
      kind: "job.failed",
      level: "error",
      source: "task.run",
      message: "task.run failed for good after 3 attempts: connect ECONNREFUSED",
      data: { queue: "agents", job: "task.run", jobId: "task-1-r0", attempts: 3 },
    });

    const [item, ...rest] = await health(team.cookies.admin);
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ id: "system:job.failed", source: "system", cause: "unknown" });
    expect(item?.title).toBe("A job failed for good in the last 24 hours.");
    expect(item?.explanation).toContain("connect ECONNREFUSED");
    expect(await health(team.cookies.manager)).toEqual([]);
    expect(await health(team.cookies.editor)).toEqual([]);
  });

  it("keeps a campaign's list to that campaign's work", async () => {
    const first = await stopped();
    const second = await stopped();
    await recordSystemEvent(t.deps, {
      kind: "boot.failed",
      level: "error",
      message: "A start stopped before the API came up: migrate failed.",
    });

    const scoped = await health(team.cookies.admin, `?campaignId=${first.campaign.id}`);
    expect(scoped.map((item) => item.id)).toEqual([`agent-task:${first.write.id}`]);
    const byClient = await health(team.cookies.admin, `?clientId=${second.client.id}`);
    expect(byClient.map((item) => item.id)).toEqual([`agent-task:${second.write.id}`]);
    expect((await health(team.cookies.admin)).map((item) => item.id).sort()).toEqual(
      [
        `agent-task:${first.write.id}`,
        `agent-task:${second.write.id}`,
        "system:boot.failed",
      ].sort(),
    );
  });

  it("gives the queues and the server's events to an admin only", async () => {
    for (const path of ["/v1/system/queues", "/v1/system/events"]) {
      expect((await send("GET", path, team.cookies.manager)).statusCode).toBe(403);
      expect((await send("GET", path, team.cookies.editor)).statusCode).toBe(403);
      expect((await send("GET", path, team.cookies.admin)).statusCode).toBe(200);
    }
    expect((await send("GET", "/v1/system/overview", team.cookies.editor)).statusCode).toBe(403);
    expect((await send("GET", "/v1/system/overview", team.cookies.manager)).statusCode).toBe(200);
  });

  it("stops showing the ffmpeg check once a later start passed it", async () => {
    await recordSystemEvent(t.deps, {
      kind: "ffmpeg.selftest",
      level: "warn",
      message: "The bundled ffmpeg failed its start-up check, so videos stay first clips.",
    });
    expect((await health(team.cookies.admin)).map((item) => item.id)).toEqual([
      "system:ffmpeg.selftest",
    ]);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await recordSystemEvent(t.deps, {
      kind: "ffmpeg.selftest",
      level: "info",
      message: "The bundled ffmpeg passed its start-up check.",
    });
    expect(await health(team.cookies.admin)).toEqual([]);
  });

  it("says at least, not exactly, once a failing source has reached its hourly limit", async () => {
    for (let call = 0; call < 9; call += 1) await send("GET", "/v1/boom", team.cookies.editor);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const [item] = await health(team.cookies.admin);
    expect(item).toMatchObject({ id: "system:http.error", cause: "unknown" });
    expect(item?.title).toBe("At least 5 requests ended in a server error in the last 24 hours.");
  });
});

describe("a missing video model", () => {
  let real: TestApp;

  beforeAll(async () => {
    real = await buildTestApp({
      env: {
        VISUAL_PROVIDER: "higgsfield",
        HIGGSFIELD_CREDENTIALS: "key-id:key-secret",
        HIGGSFIELD_IMAGE_MODEL: "soul",
      },
    });
  });

  afterAll(async () => {
    await real.close();
  });

  it("shows as a setting, naming HIGGSFIELD_VIDEO_MODEL, to those who may see settings", async () => {
    const get = sender(() => real.app);
    const response = await get("GET", "/v1/system/health", team.cookies.manager);
    expect(response.statusCode, response.body).toBe(200);
    const items = response.json<HealthListResponse>().items;
    expect(items).toEqual([
      expect.objectContaining({
        id: "setting:video-model",
        source: "setting",
        cause: "setting",
        setting: "HIGGSFIELD_VIDEO_MODEL",
        retry: null,
        title: "No video model is set, so every video is made of still pictures.",
      }),
    ]);

    const editor = await get("GET", "/v1/system/health", team.cookies.editor);
    expect(editor.json<HealthListResponse>().items).toEqual([]);

    const overview = await get("GET", "/v1/system/overview", team.cookies.manager);
    const body = overview.json<SystemOverviewDto>();
    expect(body.build).toBeNull();
    expect(JSON.stringify(body)).not.toContain("key-secret");
    expect(body.settings.find((row) => row.name === "HIGGSFIELD_CREDENTIALS")).toMatchObject({
      state: "set",
      value: null,
    });
    expect(body.settings.find((row) => row.name === "HIGGSFIELD_IMAGE_MODEL")).toMatchObject({
      state: "set",
      value: "soul",
    });
  });

  it("keeps a set-aside mark while the setting is still wrong, and drops it once it is resolved", async () => {
    const post = sender(() => real.app);
    const [item] = (
      await post("GET", "/v1/system/health", team.cookies.manager)
    ).json<HealthListResponse>().items;
    if (!item) throw new Error("no item");
    const aside = await post("POST", "/v1/system/health/acknowledge", team.cookies.manager, {
      id: item.id,
      fingerprint: item.fingerprint,
    });
    expect(aside.statusCode, aside.body).toBe(200);

    // A restart of the server that still has no video model: the mark holds.
    await recordStart(real.deps);
    expect(await testDb().healthAcknowledgement.count()).toBe(1);

    // A restart of a server that has none of this to report: the mark goes, so the same
    // setting going wrong again some day shows as new.
    await recordStart(t.deps);
    expect(await testDb().healthAcknowledgement.count()).toBe(0);
  });
});

describe("POST /v1/system/health/acknowledge", () => {
  it("sets an item aside for a manager, records who, and brings it back on a new failure", async () => {
    const { write } = await stopped();
    const [item] = await health(team.cookies.manager);
    if (!item) throw new Error("no item");
    const body = { id: item.id, fingerprint: item.fingerprint };

    const refused = await send("POST", "/v1/system/health/acknowledge", team.cookies.editor, body);
    expect(refused.statusCode).toBe(403);

    const stale = await send("POST", "/v1/system/health/acknowledge", team.cookies.manager, {
      ...body,
      fingerprint: "escalated@2020-01-01T00:00:00.000Z",
    });
    expect(stale.statusCode, stale.body).toBe(409);

    const done = await send("POST", "/v1/system/health/acknowledge", team.cookies.manager, body);
    expect(done.statusCode, done.body).toBe(200);
    const [aside] = done.json<HealthListResponse>().items;
    expect(aside?.acknowledged).toMatchObject({ by: team.manager.name });

    const audit = await testDb().auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.healthAcknowledge },
    });
    expect(audit).toMatchObject({ actorId: team.manager.id, entityId: item.id });

    // The same step stops again later: that is news, so the item is open again.
    await testDb().agentTask.update({
      where: { id: write.id },
      data: { finishedAt: new Date(t.clock.now().getTime() + MINUTE_MS) },
    });
    const [again] = await health(team.cookies.manager);
    expect(again).toMatchObject({ id: item.id, acknowledged: null });
    expect(again?.fingerprint).not.toBe(item.fingerprint);
  });

  it("brings a set-aside item back when asked", async () => {
    await stopped();
    const [item] = await health(team.cookies.manager);
    if (!item) throw new Error("no item");
    await send("POST", "/v1/system/health/acknowledge", team.cookies.manager, {
      id: item.id,
      fingerprint: item.fingerprint,
    });
    const back = await send("POST", "/v1/system/health/unacknowledge", team.cookies.manager, {
      id: item.id,
    });
    expect(back.statusCode, back.body).toBe(200);
    expect(back.json<HealthListResponse>().items[0]).toMatchObject({ acknowledged: null });
  });

  it("answers 404 for an item that is not open", async () => {
    const response = await send("POST", "/v1/system/health/acknowledge", team.cookies.manager, {
      id: "agent-task:nope",
      fingerprint: "x",
    });
    expect(response.statusCode).toBe(404);
  });

  it("does not let a manager set aside or bring back what only an admin is shown", async () => {
    await recordSystemEvent(t.deps, {
      kind: "boot.failed",
      level: "error",
      message: "A start stopped before the API came up: migrate failed.",
    });
    const [item] = await health(team.cookies.admin);
    if (!item) throw new Error("no item");
    const body = { id: item.id, fingerprint: item.fingerprint };

    // It is not on the manager's list, so for them it is not there to set aside.
    const hidden = await send("POST", "/v1/system/health/acknowledge", team.cookies.manager, body);
    expect(hidden.statusCode).toBe(404);

    const aside = await send("POST", "/v1/system/health/acknowledge", team.cookies.admin, body);
    expect(aside.statusCode, aside.body).toBe(200);
    const back = await send("POST", "/v1/system/health/unacknowledge", team.cookies.manager, {
      id: item.id,
    });
    expect(back.statusCode).toBe(403);
    const [still] = await health(team.cookies.admin);
    expect(still?.acknowledged).toMatchObject({ by: team.admin.name });
  });
});

describe("Retry", () => {
  it("writes an audit entry that keeps what it replaced, in the same change", async () => {
    const { write, post, campaign } = await stopped();
    const response = await send(
      "POST",
      `/v1/agent-tasks/${write.id}/resolve`,
      team.cookies.manager,
      { action: "retry" },
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ status: "QUEUED", error: null, contractAttempts: 0 });

    const audit = await testDb().auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.taskRetry },
    });
    expect(audit).toMatchObject({
      actorId: team.manager.id,
      entityType: "AgentTask",
      entityId: write.id,
      data: {
        agent: "COPYWRITER",
        action: "write",
        campaignId: campaign.id,
        postId: post.id,
        previousStatus: "ESCALATED",
        previousError: "Copywriter (write, p1) kept returning output that breaks its contract.",
        previousAttempts: 3,
      },
    });
    expect((await queuedJobs(t.deps)).map((job) => job.name)).toEqual(["task.run"]);
    expect(await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      needsAttention: false,
    });
    // ...and the stop is gone from the health list.
    expect(await health(team.cookies.manager)).toEqual([]);
  });

  it("changes nothing and writes no audit entry when someone else got there first", async () => {
    const { write } = await stopped();
    await testDb().agentTask.update({ where: { id: write.id }, data: { status: "RUNNING" } });
    const response = await send(
      "POST",
      `/v1/agent-tasks/${write.id}/resolve`,
      team.cookies.manager,
      { action: "retry" },
    );
    expect(response.statusCode).toBe(409);
    expect(await testDb().auditLog.count({ where: { action: AUDIT_ACTIONS.taskRetry } })).toBe(0);
    expect(await queuedJobs(t.deps)).toEqual([]);
  });

  it("leaves the step stopped when its audit entry cannot be written", async () => {
    const { write } = await stopped();
    const db = testDb();
    await db.$executeRawUnsafe(
      `CREATE FUNCTION "test_refuse_retry_audit"() RETURNS trigger AS $$ BEGIN IF NEW."action" = 'task.retry' THEN RAISE EXCEPTION 'refused for the test'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`,
    );
    await db.$executeRawUnsafe(
      `CREATE TRIGGER "test_refuse_retry_audit" BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION "test_refuse_retry_audit"()`,
    );
    try {
      const response = await send(
        "POST",
        `/v1/agent-tasks/${write.id}/resolve`,
        team.cookies.manager,
        { action: "retry" },
      );
      expect(response.statusCode).toBe(500);
      // Nothing of the retry stands: the step is as it stopped, and no job was queued for it.
      expect(await db.agentTask.findUniqueOrThrow({ where: { id: write.id } })).toMatchObject({
        status: "ESCALATED",
        contractAttempts: 3,
        error: "Copywriter (write, p1) kept returning output that breaks its contract.",
      });
      expect(await queuedJobs(t.deps)).toEqual([]);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER "test_refuse_retry_audit" ON "AuditLog"`);
      await db.$executeRawUnsafe(`DROP FUNCTION "test_refuse_retry_audit"()`);
    }
  });
});

describe("Retry on a step whose rules changed", () => {
  it("runs the step again on today's version, and the stop leaves the list when it passes", async () => {
    // The stand-in model passes whatever the version: this shows Retry runs the step on what it
    // is at now and that the list follows, not that new rules fix an old failure.
    const h = await startHarness({ pipeline: PHASE2_PIPELINE });
    try {
      const { write, post, campaign } = await stopped();
      const old = "copywriter.write.v1.s00000000";
      await attempts(write.id, campaign.id, [
        { promptVersion: old, issues: TOO_LONG },
        { promptVersion: old, issues: TOO_LONG },
        { promptVersion: old, issues: TOO_LONG },
      ]);
      const viaHarness = sender(() => h.app);
      const before = await viaHarness("GET", "/v1/system/health", team.cookies.manager);
      expect(before.json<HealthListResponse>().items[0]).toMatchObject({
        id: `agent-task:${write.id}`,
        playbook: "step.rules-changed",
        retry: "may_pass",
      });

      const retried = await viaHarness(
        "POST",
        `/v1/agent-tasks/${write.id}/resolve`,
        team.cookies.manager,
        { action: "retry" },
      );
      expect(retried.statusCode, retried.body).toBe(200);

      const db = testDb();
      await waitFor(async () => {
        const task = await db.agentTask.findUniqueOrThrow({ where: { id: write.id } });
        return task.status === "SUCCEEDED";
      });
      // The newest attempt ran on the version the step is at now, and passed.
      const newest = await db.agentRun.findFirstOrThrow({
        where: { taskId: write.id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      expect(newest).toMatchObject({
        outcome: "OK",
        promptVersion: getAgentDefinition("COPYWRITER.write").promptVersion,
      });
      // Its check follows, and the post reaches approval.
      await waitFor(async () => {
        const now = await db.post.findUniqueOrThrow({ where: { id: post.id } });
        return now.status === "PENDING_APPROVAL";
      });
      const after = await viaHarness("GET", "/v1/system/health", team.cookies.manager);
      expect(after.json<HealthListResponse>().items).toEqual([]);
    } finally {
      await h.stop();
    }
  });
});

describe("the audit log", () => {
  it("refuses a change or a deletion at the database, and still lets an account go", async () => {
    const db = testDb();
    const row = await db.auditLog.create({
      data: {
        actorId: team.editor.id,
        action: "test.action",
        entityType: "Test",
        entityId: "t1",
        data: { note: "as written" },
      },
    });
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { action: "test.rewritten" } }),
    ).rejects.toThrow(/append-only/);
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { data: { note: "rewritten" } } }),
    ).rejects.toThrow(/append-only/);
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { actorId: team.admin.id } }),
    ).rejects.toThrow(/append-only/);
    // Not even the actor may be cleared while the account exists.
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { actorId: null } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.deleteMany({})).rejects.toThrow(/append-only/);

    // Deleting the person clears their name from the row (the foreign key's SET NULL) and
    // nothing else.
    await db.session.deleteMany({ where: { userId: team.editor.id } });
    await db.user.delete({ where: { id: team.editor.id } });
    expect(await db.auditLog.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      actorId: null,
      action: "test.action",
      data: { note: "as written" },
    });
  });
});

describe("a Manager reply that was lost", () => {
  it("is queued again by one sweep, once, and said in the chat if it is lost again", async () => {
    const client = await createClient();
    const { campaign, threadId } = await seedCampaign({ createdBy: team.manager, client });
    const db = testDb();
    const message = await db.chatMessage.create({
      data: {
        threadId,
        role: "USER",
        userId: team.manager.id,
        kind: "TEXT",
        content: "Three posts for the iced line next week",
        createdAt: ago(5 * MINUTE_MS),
      },
    });

    // The server restarted mid-call: the job the API queued for it is on record as failed, and
    // nothing is left that will run it. One sweep queues it again.
    await lostJob(
      "manager.intake",
      { campaignId: campaign.id, messageId: message.id },
      `intake-${campaign.id}-${message.id}`,
    );
    const first = await sweep(t.deps);
    expect(first).toMatchObject({ requeuedLostReplies: 1, lostRepliesToldToChat: 0 });
    const jobs = await queuedJobs(t.deps);
    expect(jobs).toEqual([
      {
        id: expect.stringMatching(
          new RegExp(`^intake-${campaign.id}-${message.id}-lost$`),
        ) as string,
        name: "manager.intake",
        data: { campaignId: campaign.id, messageId: message.id },
      },
    ]);
    const events = await send("GET", "/v1/system/events?kind=manager.requeued", team.cookies.admin);
    expect(events.json<SystemEventListResponse>().items).toEqual([
      expect.objectContaining({
        kind: "manager.requeued",
        level: "warn",
        data: { campaignId: campaign.id, messageId: message.id, action: "intake" },
      }),
    ]);

    // While that job waits, another sweep leaves it alone.
    expect(await sweep(t.deps)).toMatchObject({ requeuedLostReplies: 0, lostRepliesToldToChat: 0 });
    expect(await queuedJobs(t.deps)).toHaveLength(1);

    // Lost again: no third try. The Manager says so, which opens the message box and alerts.
    await obliterateQueues(t.deps);
    const second = await sweep(t.deps);
    expect(second).toMatchObject({ requeuedLostReplies: 0, lostRepliesToldToChat: 1 });
    expect(await queuedJobs(t.deps)).toEqual([]);
    const last = await db.chatMessage.findFirstOrThrow({
      where: { threadId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    expect(last).toMatchObject({
      role: "AGENT",
      agent: "MANAGER",
      content: INTAKE_UNAVAILABLE_REPLY,
    });
    const items = await health(team.cookies.manager);
    expect(items.map((item) => item.id)).toEqual([`manager:${campaign.id}`]);
    expect(items[0]).toMatchObject({ cause: "work", kind: "failed" });

    // And with the Manager's words last in the chat, later sweeps do nothing more.
    expect(await sweep(t.deps)).toMatchObject({ requeuedLostReplies: 0, lostRepliesToldToChat: 0 });
  });

  it("queues the first plan again for a locked brief with nothing after it", async () => {
    const client = await createClient();
    const {
      posts: _posts,
      campaign,
      threadId,
    } = await seedPipeline({
      createdBy: team.manager,
      client,
      postCount: 1,
      campaignStatus: "PLANNING",
    });
    const db = testDb();
    // Before any plan existed: the brief is locked and the plan job is gone.
    await db.approvalRequest.deleteMany({});
    await db.agentTask.deleteMany({});
    await db.post.deleteMany({});
    await db.taskGraph.deleteMany({});
    await db.chatMessage.create({
      data: {
        threadId,
        role: "AGENT",
        agent: "MANAGER",
        kind: "BRIEF",
        content: "Here is the brief.",
        payload: {
          brief: campaign.brief as Prisma.InputJsonValue,
          confirmation: "Here is the brief.",
        },
        createdAt: ago(10 * MINUTE_MS),
      },
    });

    // Redis lost its keys after the brief was written (the keeper found the timed jobs gone and
    // put them back): the plan's job went with them, and there is no record of it to find.
    await recordSystemEvent(t.deps, {
      kind: "schedulers.restored",
      level: "warn",
      message: "Redis no longer held 7 timed jobs; they were registered again.",
    });
    expect(await sweep(t.deps)).toMatchObject({ requeuedLostReplies: 1 });
    expect(await queuedJobs(t.deps)).toEqual([
      {
        id: expect.stringMatching(new RegExp(`^plan-${campaign.id}-v1-lost-`)) as string,
        name: "manager.plan",
        data: { campaignId: campaign.id, version: 1, changeRequest: null, previousGraphId: null },
      },
    ]);
  });

  it("gives a fresh message time: its own job may not be queued yet", async () => {
    const { threadId } = await seedCampaign({ createdBy: team.manager });
    await testDb().chatMessage.create({
      data: {
        threadId,
        role: "USER",
        userId: team.manager.id,
        kind: "TEXT",
        content: "A brief written a moment ago",
        createdAt: ago(MINUTE_MS),
      },
    });
    expect(await sweep(t.deps)).toMatchObject({ requeuedLostReplies: 0 });
    expect(await queuedJobs(t.deps)).toEqual([]);
  });

  it("leaves alone a brief that never had a job: imported or seeded rows are not lost replies", async () => {
    // A row written outside the API looks exactly like an unanswered brief. With no record that
    // a job for it was ever lost, answering it would spend on work nobody asked for.
    const { threadId } = await seedCampaign({ createdBy: team.manager });
    await testDb().chatMessage.create({
      data: {
        threadId,
        role: "USER",
        userId: team.manager.id,
        kind: "TEXT",
        content: "An old brief brought in by an import",
        createdAt: ago(20 * MINUTE_MS),
      },
    });
    expect(await sweep(t.deps)).toMatchObject({ requeuedLostReplies: 0, lostRepliesToldToChat: 0 });
    expect(await queuedJobs(t.deps)).toEqual([]);
    expect(await testDb().systemEvent.count()).toBe(0);
  });

  it("leaves a message alone while a plan is on the table: that is conversation, not a change", async () => {
    const client = await createClient();
    const { campaign, threadId } = await seedCampaign({
      createdBy: team.manager,
      client,
      brief: testBrief(client),
    });
    await seedPlan({ campaign, plan: testPlan(2) });
    await testDb().chatMessage.create({
      data: {
        threadId,
        role: "USER",
        userId: team.manager.id,
        kind: "TEXT",
        content: "Looks good to me",
        createdAt: ago(10 * MINUTE_MS),
      },
    });
    // No model call, and the proposed plan is not replaced under the people reviewing it.
    expect(await sweep(t.deps)).toMatchObject({ requeuedLostReplies: 0, lostRepliesToldToChat: 0 });
    expect(await queuedJobs(t.deps)).toEqual([]);
    expect(await testDb().systemEvent.count({ where: { kind: "manager.requeued" } })).toBe(0);
  });

  it("queues a change to the plan again, even when Redis has lost every trace of its job", async () => {
    const client = await createClient();
    const { campaign, threadId } = await seedCampaign({
      createdBy: team.manager,
      client,
      brief: testBrief(client),
    });
    const graph = await seedPlan({ campaign, plan: testPlan(2) });
    // Asked for the way the app asks: the message, its job, and the record that it was a change.
    const asked = await send(
      "POST",
      `/v1/task-graphs/${graph.id}/request-changes`,
      team.cookies.manager,
      { feedback: "Make it one post" },
    );
    expect(asked.statusCode, asked.body).toBeLessThan(300);
    const db = testDb();
    const message = await db.chatMessage.findFirstOrThrow({ where: { threadId, role: "USER" } });
    expect(
      await db.auditLog.findFirstOrThrow({ where: { action: AUDIT_ACTIONS.planRequestChanges } }),
    ).toMatchObject({
      actorId: team.manager.id,
      entityType: "TaskGraph",
      entityId: graph.id,
      data: { campaignId: campaign.id, version: 2, messageId: message.id },
    });

    // Redis loses everything (a flush): no job, no failed job, nothing. Ten minutes pass.
    await obliterateQueues(t.deps);
    t.clock.advance(10 * MINUTE_MS);

    expect(await sweep(t.deps)).toMatchObject({ requeuedLostReplies: 1 });
    expect(await queuedJobs(t.deps)).toEqual([
      {
        id: `plan-${campaign.id}-v2-lost-${message.id}`,
        name: "manager.plan",
        data: {
          campaignId: campaign.id,
          version: 2,
          changeRequest: "Make it one post",
          previousGraphId: graph.id,
        },
      },
    ]);
  });
});

describe("what the server keeps about itself", () => {
  it("keeps a server error by its route and name, never by its text", async () => {
    const response = await send("GET", "/v1/boom", team.cookies.editor);
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("secret flavour");

    let rows = await testDb().systemEvent.findMany({ where: { kind: "http.error" } });
    for (let tries = 0; rows.length === 0 && tries < 50; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      rows = await testDb().systemEvent.findMany({ where: { kind: "http.error" } });
    }
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      level: "error",
      message: "GET /v1/boom answered 500 (Error).",
      build: null,
    });
    expect(JSON.stringify(rows[0])).not.toContain("secret flavour");
    expect(rows[0]?.data).toMatchObject({ method: "GET", route: "/v1/boom", status: 500 });
  });

  it("stops writing when one route fails over and over", async () => {
    for (let call = 0; call < 14; call += 1) await send("GET", "/v1/boom", team.cookies.editor);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await testDb().systemEvent.count({ where: { kind: "http.error" } })).toBe(5);
  });

  it("scrubs what looks like a credential out of an event before it is stored", async () => {
    await recordSystemEvent(t.deps, {
      kind: "job.failed",
      level: "error",
      source: "render.submit",
      message:
        "render.submit failed for good after 3 attempts: connect ECONNREFUSED redis://default:hunter2@redis.internal:6379",
      data: { queue: "media", job: "render.submit", jobId: "render-1", attempts: 3 },
    });
    const row = await testDb().systemEvent.findFirstOrThrow({ where: { kind: "job.failed" } });
    expect(row.message).toContain("connect ECONNREFUSED");
    expect(row.message).not.toContain("hunter2");
    expect(row.message).not.toContain("redis.internal");
  });

  it("prunes events older than thirty days", async () => {
    const db = testDb();
    await db.systemEvent.create({
      data: { kind: "api.started", level: "info", message: "old", createdAt: ago(31 * DAY_MS) },
    });
    await db.systemEvent.create({
      data: { kind: "api.started", level: "info", message: "recent", createdAt: ago(DAY_MS) },
    });
    const { tickPruneProcessor } = await import("../../src/jobs/processors/tick-prune");
    await tickPruneProcessor({ data: {} } as never, t.deps);
    expect((await db.systemEvent.findMany()).map((row) => row.message)).toEqual(["recent"]);
  });
});

describe("a packaged build", () => {
  it("says which build runs and records what its start file did, failed starts included", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "enmo-boot-"));
    const buildFile = path.join(dir, "build.json");
    const reportFile = path.join(dir, "boot-report.json");
    const build = {
      id: "9c7d77c",
      commit: "9c7d77c0f1e2d3c4b5a69788796a5b4c3d2e1f00",
      branch: "claude/new-session-cwfhi7",
      dirty: false,
      builtAt: "2026-11-13T06:14:00.000Z",
    };
    await writeFile(buildFile, JSON.stringify(build));
    await writeFile(
      reportFile,
      JSON.stringify({
        current: {
          at: "2026-11-13T06:20:00.000Z",
          steps: [
            { step: "migrate", ok: true, detail: null },
            { step: "ffmpeg", ok: false, detail: "it has no libx264" },
          ],
        },
        failed: [
          {
            at: "2026-11-13T06:16:00.000Z",
            steps: [
              {
                step: "migrate",
                ok: false,
                detail:
                  "P1001: Can't reach database server at postgresql://enmo:hunter2@db.internal:5432/enmo",
              },
            ],
          },
        ],
      }),
    );
    const packaged = await buildTestApp({
      env: { ENMO_BUILD_FILE: buildFile, ENMO_BOOT_REPORT_FILE: reportFile },
    });
    try {
      await recordStart(packaged.deps);
      const rows = await testDb().systemEvent.findMany({ orderBy: { createdAt: "asc" } });
      expect(rows.map((row) => [row.kind, row.level, row.build])).toEqual([
        ["boot.failed", "error", "9c7d77c"],
        ["ffmpeg.selftest", "warn", "9c7d77c"],
        ["api.started", "info", "9c7d77c"],
      ]);
      expect(rows[0]?.message).toContain("migrate failed");
      expect(rows[0]?.message).not.toContain("hunter2");
      expect(rows[1]?.message).toContain("it has no libx264");
      expect(rows[2]?.data).toMatchObject({ migrations: "applied", failedStartsBefore: 1 });
      // The failed start is told once: the file no longer carries it.
      const left = JSON.parse(await readFile(reportFile, "utf8")) as { failed: unknown[] };
      expect(left.failed).toEqual([]);

      const get = sender(() => packaged.app);
      const overview = await get("GET", "/v1/system/overview", team.cookies.manager);
      expect(overview.json<SystemOverviewDto>().build).toEqual(build);
      const capabilities = await get("GET", "/v1/capabilities", team.cookies.editor);
      expect(capabilities.json<{ build: string }>().build).toBe("9c7d77c · 13 Nov 2026 06:14 UTC");

      // The failed start and the failed check are health items for an admin.
      const items = (
        await get("GET", "/v1/system/health", team.cookies.admin)
      ).json<HealthListResponse>().items;
      expect(items.map((item) => [item.id, item.cause]).sort()).toEqual([
        ["system:boot.failed", "unknown"],
        ["system:ffmpeg.selftest", "unknown"],
      ]);
    } finally {
      await packaged.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports no build, and breaks nothing, when the stamp is missing or unreadable", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "enmo-boot-"));
    const broken = path.join(dir, "build.json");
    await writeFile(broken, "{ not json");
    const unpackaged = await buildTestApp({
      env: { ENMO_BUILD_FILE: broken, ENMO_BOOT_REPORT_FILE: path.join(dir, "missing.json") },
    });
    try {
      expect(unpackaged.deps.build).toBeNull();
      await recordStart(unpackaged.deps);
      const rows = await testDb().systemEvent.findMany();
      expect(rows.map((row) => [row.kind, row.build])).toEqual([["api.started", null]]);
      expect(rows[0]?.message).toBe("The API started (not a packaged build).");
    } finally {
      await unpackaged.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the queues", () => {
  it("reports each queue and the timed jobs, and the keeper puts back only what Redis lost", async () => {
    const queue = t.deps.queues.queue("ops");
    await registerSchedulers(t.deps.queues, t.deps.config, t.deps.logger);
    const response = await send("GET", "/v1/system/queues", team.cookies.admin);
    expect(response.statusCode, response.body).toBe(200);
    const report = response.json<QueueReportDto>();
    expect(report.queues.map((entry) => entry.name)).toEqual(["agents", "media", "ops"]);
    expect(report.queues.find((entry) => entry.name === "ops")?.failed).toEqual([]);
    expect(report.schedulers.map((scheduler) => scheduler.name)).toContain("tick.publish");
    expect(report.schedulers.every((scheduler) => scheduler.registered)).toBe(true);

    // Redis loses one: it reads as missing, and the keeper puts back that one alone.
    const metricsBefore = (await queue.getJobSchedulers()).find(
      (scheduler) => scheduler.key === "tick.metrics",
    )?.next;
    await queue.removeJobScheduler("tick.prune");
    const missing = (
      await send("GET", "/v1/system/queues", team.cookies.admin)
    ).json<QueueReportDto>();
    expect(
      missing.schedulers.filter((scheduler) => !scheduler.registered).map((s) => s.name),
    ).toEqual(["tick.prune"]);

    await keepSchedulers(t.deps);
    const after = await queue.getJobSchedulers();
    expect(after.map((scheduler) => scheduler.key)).toContain("tick.prune");
    expect(after.find((scheduler) => scheduler.key === "tick.metrics")?.next).toBe(metricsBefore);
    const restored = await testDb().systemEvent.findMany({
      where: { kind: "schedulers.restored" },
    });
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({ level: "warn" });
    expect(restored[0]?.message).toContain("tick.prune");

    // With nothing missing it touches nothing and records nothing.
    await keepSchedulers(t.deps);
    expect(await testDb().systemEvent.count({ where: { kind: "schedulers.restored" } })).toBe(1);
    expect(await restoreMissingSchedulers(t.deps.queues, t.deps.config)).toEqual([]);

    for (const scheduler of after) await queue.removeJobScheduler(scheduler.key);
  });

  it("keeps a job that failed for good by its name, and shows its reason only in the queue report", async () => {
    const failing: ProcessorRegistry = {
      agents: {
        "manager.answer": () =>
          Promise.reject(
            new Error(
              "the provider answered: your prompt 'launch the secret flavour on Friday' was refused, key sk-ant-api03-ABCDEFGHIJKLMNOP",
            ),
          ),
      },
      media: {},
      ops: {},
    };
    const queue = t.deps.queues.queue("agents");
    const workers = await startWorkers(t.deps, { registry: failing, schedulers: false });
    try {
      await queue.add(
        "manager.answer",
        { threadId: "t1", messageId: "m1" },
        { jobId: "answer-test-1", attempts: 2, backoff: { type: "fixed", delay: 10 } },
      );
      await waitFor(async () => (await queue.getJobCounts("failed")).failed === 1);
      await waitFor(
        async () => (await testDb().systemEvent.count({ where: { kind: "job.failed" } })) > 0,
      );
    } finally {
      await workers.close();
    }

    // One row, written when the last attempt failed and not on the first: names, never words.
    const rows = await testDb().systemEvent.findMany({ where: { kind: "job.failed" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.message).toBe("manager.answer failed for good after 2 attempts (Error).");
    expect(rows[0]?.data).toEqual({
      queue: "agents",
      job: "manager.answer",
      jobId: "answer-test-1",
      attempts: 2,
      error: "Error",
    });
    expect(JSON.stringify(rows[0])).not.toContain("secret flavour");

    // The words are in the queue report, for an admin, while BullMQ keeps the job.
    const report = (
      await send("GET", "/v1/system/queues", team.cookies.admin)
    ).json<QueueReportDto>();
    const agents = report.queues.find((entry) => entry.name === "agents");
    expect(agents?.counts.failed).toBe(1);
    expect(agents?.failed).toEqual([
      expect.objectContaining({ id: "answer-test-1", name: "manager.answer", attempts: 2 }),
    ]);
    expect(agents?.failed[0]?.reason).toContain("the provider answered");
    expect(agents?.failed[0]?.reason).not.toContain("ABCDEFGHIJKLMNOP");
  });
});
