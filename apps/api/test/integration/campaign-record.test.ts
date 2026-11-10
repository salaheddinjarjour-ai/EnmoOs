import type { CampaignActivityResponse, CampaignResultsResponse, TaskGraphDto } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createAsset, createClient } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  plannedPosts,
  seedCampaign,
  seedPipeline,
  seedPlan,
  sender,
  testBrief,
  testCopy,
  testPlan,
  type Team,
} from "../helpers/route-fixtures";

/*
 * A campaign's record (services/campaign-record.ts): what each agent produced and what happened,
 * read from stored rows only.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  team = await createTeam();
});

async function results(campaignId: string): Promise<CampaignResultsResponse> {
  const response = await send("GET", `/v1/campaigns/${campaignId}/results`, team.cookies.editor);
  expect(response.statusCode).toBe(200);
  return response.json<CampaignResultsResponse>();
}

async function activity(campaignId: string): Promise<CampaignActivityResponse> {
  const response = await send("GET", `/v1/campaigns/${campaignId}/activity`, team.cookies.editor);
  expect(response.statusCode).toBe(200);
  return response.json<CampaignActivityResponse>();
}

const QA_FOUND = {
  verdict: "revise",
  issues: [
    { target: "COPYWRITER", field: "caption", problem: "Names a price", instruction: "Cut it" },
  ],
  summaryForReviewer: "One claim to remove.",
};

/** A 2-post write+qa pipeline with real outputs stored on its tasks, each task taking 4 seconds. */
async function produced(name = "Qahwa Co") {
  const client = await createClient({ name });
  const pipeline = await seedPipeline({ createdBy: team.manager, client, postCount: 2 });
  const db = testDb();
  const started = new Date(Date.now() - 60_000);
  for (const task of pipeline.tasks) {
    await db.agentTask.update({
      where: { id: task.id },
      data: {
        output: task.action === "write" ? testCopy("Cold brew, warm evenings.") : QA_FOUND,
        input: { secret: "SECRET-INPUT" },
        startedAt: started,
        finishedAt: new Date(started.getTime() + 4_000),
      },
    });
  }
  const writes = pipeline.tasks.filter((task) => task.action === "write");
  return { ...pipeline, client, writes };
}

describe("GET /v1/campaigns/:id/results", () => {
  it("shows nothing as produced before a plan is approved", async () => {
    const client = await createClient();
    const brief = testBrief(client, { assumptions: ["Assumed Instagram only"] });
    const seeded = await seedCampaign({
      createdBy: team.manager,
      client,
      brief,
      status: "PLANNING",
    });
    await seedPlan({ campaign: seeded.campaign, plan: testPlan(2), status: "PROPOSED" });
    expect(await results(seeded.campaign.id)).toEqual({
      started: false,
      agents: [],
      decisions: { assumptions: ["Assumed Instagram only"], sentBack: [], learningsApplied: 0 },
    });
  });

  it("summarises each agent's finished work from its stored outputs, and only this campaign's", async () => {
    const pipeline = await produced();
    const other = await produced("Other client");
    await testDb().agentTask.update({
      where: { id: other.writes[0]!.id },
      data: { output: testCopy("FROM-THE-OTHER-CAMPAIGN") },
    });

    const body = await results(pipeline.campaign.id);
    expect(body.started).toBe(true);
    expect(body.agents.map((entry) => entry.agent)).toEqual(["COPYWRITER", "MANAGER"]);
    const [copywriter, manager] = body.agents;
    expect(copywriter).toMatchObject({
      state: "done",
      total: 2,
      done: 2,
      running: 0,
      stuck: 0,
      waitingForBudget: 0,
      cancelled: 0,
    });
    expect(copywriter?.outputs.map((item) => [item.postRef, item.title, item.detail])).toEqual([
      ["p1", "Caption", "Cold brew, warm evenings."],
      ["p2", "Caption", "Cold brew, warm evenings."],
    ]);
    // The verdict as stored. It doesn't claim the post was sent back: no revision was started.
    expect(manager?.outputs[0]).toMatchObject({
      postRef: "p1",
      action: "qa",
      title: "Checked: found 1 issue",
      detail: "One claim to remove.",
    });
    expect(body.decisions.sentBack).toEqual([]);
    const text = JSON.stringify(body);
    expect(text).not.toContain("FROM-THE-OTHER-CAMPAIGN");
    expect(text).not.toContain("SECRET-INPUT");
    for (const task of other.tasks) expect(text).not.toContain(task.id);
  });

  it("lists as sent back only a revision that was started with the check's feedback", async () => {
    const pipeline = await produced();
    const first = pipeline.writes[0]!;
    await testDb().agentTask.create({
      data: {
        graphId: pipeline.graph.id,
        nodeKey: `${first.nodeKey}.r1`,
        agent: "COPYWRITER",
        action: "write",
        postId: first.postId,
        dependsOn: [],
        status: "SUCCEEDED",
        revision: 1,
        contractAttempts: 1,
        feedback: {
          verbatim: "Cut the price claim.\nKeep the rest.",
          source: "QA",
          decisionId: null,
        },
        output: testCopy("Second take, no price."),
        startedAt: new Date(),
        finishedAt: new Date(),
      },
    });
    const body = await results(pipeline.campaign.id);
    expect(body.decisions.sentBack).toEqual([
      { postRef: "p1", problem: "Cut the price claim. Keep the rest." },
    ]);
    const copywriter = body.agents.find((entry) => entry.agent === "COPYWRITER");
    expect(copywriter).toMatchObject({ total: 3, done: 3, state: "done" });
    // The newest version of p1's copy is what the record shows for it, once.
    expect(copywriter?.outputs.map((item) => [item.postRef, item.detail])).toEqual([
      ["p1", "Second take, no price."],
      ["p2", "Cold brew, warm evenings."],
    ]);
  });

  it("says what state the work is really in", async () => {
    const pipeline = await produced();
    const [one, two] = pipeline.writes;
    const copywriterOf = async () =>
      (await results(pipeline.campaign.id)).agents.find((entry) => entry.agent === "COPYWRITER");
    const set = (id: string, data: object) => testDb().agentTask.update({ where: { id }, data });

    // An output this code can't read: the task finished, and that is all that is said.
    await set(one!.id, { output: { older: "shape" } });
    await set(two!.id, { status: "ESCALATED", finishedAt: null });
    let copywriter = await copywriterOf();
    expect(copywriter).toMatchObject({ state: "needs_attention", done: 1, stuck: 1 });
    expect(copywriter?.outputs).toHaveLength(1);
    expect(copywriter?.outputs[0]).toMatchObject({ title: "Finished", detail: null });

    await set(two!.id, { status: "BLOCKED_BUDGET" });
    copywriter = await copywriterOf();
    expect(copywriter).toMatchObject({ state: "needs_attention", waitingForBudget: 1, stuck: 0 });

    // Queued is not working: nobody is on it yet.
    await set(two!.id, { status: "QUEUED" });
    expect(await copywriterOf()).toMatchObject({ state: "waiting", running: 0, done: 1 });
    await set(two!.id, { status: "RUNNING" });
    expect(await copywriterOf()).toMatchObject({ state: "working", running: 1 });

    // Archived mid-way: the cancelled task still counts, and the agent is not "done".
    await set(two!.id, { status: "CANCELLED" });
    expect(await copywriterOf()).toMatchObject({
      state: "stopped",
      total: 2,
      done: 1,
      cancelled: 1,
    });
  });

  it("404s for a campaign that doesn't exist", async () => {
    const response = await send("GET", "/v1/campaigns/nope/results", team.cookies.editor);
    expect(response.statusCode).toBe(404);
  });
});

describe("GET /v1/campaigns/:id/activity", () => {
  it("lists what happened, oldest first, one event per stored record, and only this campaign's", async () => {
    const pipeline = await produced();
    const other = await produced("Other client");
    const post = pipeline.posts[0]!;
    await createAsset({
      client: pipeline.client,
      campaignId: pipeline.campaign.id,
      postId: post.id,
    });
    await createAsset({
      client: pipeline.client,
      campaignId: pipeline.campaign.id,
      postId: post.id,
      status: "FAILED",
      shotId: "s2",
    });
    const [first, second] = pipeline.requests;
    await testDb().approvalDecision.create({
      data: { requestId: first!.id, step: 0, userId: team.manager.id, decision: "APPROVE" },
    });
    await testDb().approvalDecision.create({
      data: {
        requestId: second!.id,
        step: 0,
        userId: team.admin.id,
        decision: "REQUEST_CHANGES",
        feedback: "Shorter.",
        target: "COPY",
      },
    });
    // The model's reasoning is stored on the run. It is not part of the record shown here.
    await testDb().agentRun.create({
      data: {
        taskId: pipeline.tasks[0]!.id,
        campaignId: pipeline.campaign.id,
        clientId: pipeline.client.id,
        agent: "COPYWRITER",
        action: "write",
        attempt: 1,
        model: "mock",
        promptVersion: "v1",
        outcome: "OK",
        thinkingText: "SECRET-REASONING",
        inputSnapshot: { secret: "SECRET-SNAPSHOT" },
      },
    });

    const body = await activity(pipeline.campaign.id);
    expect(body.truncated).toBe(false);
    const times = body.events.map((event) => event.at);
    expect([...times].sort()).toEqual(times);
    const count = (kind: string) => body.events.filter((event) => event.kind === kind).length;
    expect(count("brief_started")).toBe(1);
    expect(count("plan_proposed")).toBe(1);
    expect(count("plan_approved")).toBe(1);
    expect(count("plan_started")).toBe(0);
    expect(count("task_started")).toBe(4);
    expect(count("task_finished")).toBe(4);
    expect(count("sent_for_approval")).toBe(2);
    expect(count("render_queued")).toBe(2);
    expect(count("approved")).toBe(1);
    expect(count("changes_requested")).toBe(1);
    expect(new Set(body.events.map((event) => event.id)).size).toBe(body.events.length);

    const finished = body.events.find(
      (event) => event.kind === "task_finished" && event.agent === "COPYWRITER",
    );
    expect(finished).toMatchObject({
      postRef: "p1",
      title: "Copywriter finished writing p1",
      detail: "Caption. Cold brew, warm evenings.",
      durationMs: 4_000,
    });
    expect(finished?.taskId).toBe(pipeline.tasks[0]?.id);

    const approved = body.events.find((event) => event.kind === "approved");
    expect(approved).toMatchObject({ actor: { id: team.manager.id }, agent: null, postRef: "p1" });
    const asked = body.events.find((event) => event.kind === "changes_requested");
    expect(asked?.actor?.id).toBe(team.admin.id);
    // The reviewer's words stay on the post; the record says only that changes were asked for.
    expect(JSON.stringify(asked)).not.toContain("Shorter.");

    // A stand-in render is said to be one, and a failed render says so where it was queued.
    const renders = body.events.filter((event) => event.kind === "render_queued");
    expect(renders.every((event) => event.standIn)).toBe(true);
    expect(renders.map((event) => event.detail)).toEqual(
      expect.arrayContaining([
        "A stand-in drawn by the test server, not a real render.",
        "A stand-in drawn by the test server, not a real render. It failed.",
      ]),
    );

    const text = JSON.stringify(body);
    for (const secret of ["SECRET-REASONING", "SECRET-SNAPSHOT", "SECRET-INPUT"]) {
      expect(text).not.toContain(secret);
    }
    for (const task of other.tasks) expect(text).not.toContain(task.id);
    for (const request of other.requests) expect(text).not.toContain(request.id);
  });

  it("puts cause before effect when two records carry the same time", async () => {
    const pipeline = await produced();
    const moment = new Date(Date.now() - 30_000);
    const db = testDb();
    await db.campaign.update({
      where: { id: pipeline.campaign.id },
      data: { createdAt: moment, briefLockedAt: moment },
    });
    await db.taskGraph.update({
      where: { id: pipeline.graph.id },
      data: { createdAt: moment, approvedAt: moment },
    });
    await db.agentTask.updateMany({
      where: { graphId: pipeline.graph.id },
      data: { startedAt: moment, finishedAt: moment },
    });
    await db.approvalRequest.updateMany({
      where: { post: { campaignId: pipeline.campaign.id } },
      data: { createdAt: moment },
    });
    const kinds = (await activity(pipeline.campaign.id)).events.map((event) => event.kind);
    const order = [
      "brief_started",
      "brief_confirmed",
      "plan_proposed",
      "plan_approved",
      "task_started",
      "task_finished",
      "sent_for_approval",
    ];
    expect(kinds.filter((kind, index) => kinds.indexOf(kind) === index)).toEqual(order);
    expect(kinds).toEqual([...kinds].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  });

  it("names nobody for a plan that started with no approver on record", async () => {
    const pipeline = await produced();
    await testDb().taskGraph.update({
      where: { id: pipeline.graph.id },
      data: { approvedById: null },
    });
    const body = await activity(pipeline.campaign.id);
    expect(body.events.filter((event) => event.kind === "plan_approved")).toHaveLength(0);
    const started = body.events.find((event) => event.kind === "plan_started");
    expect(started).toMatchObject({ actor: null, agent: null });
    expect(started?.title).toBe("Plan v1 started with no sign-off on record");
  });

  it("counts as renders only what the image provider was asked for", async () => {
    const pipeline = await produced();
    const post = pipeline.posts[0]!;
    const base = { client: pipeline.client, campaignId: pipeline.campaign.id, postId: post.id };
    const clip = await createAsset({ ...base, kind: "VIDEO", shotId: "s2" });
    const imported = await createAsset({ ...base, shotId: "s3" });
    const real = await createAsset({ ...base, shotId: "s4" });
    const frame = await createAsset({ ...base, role: "VARIANT_FRAME", shotId: "s5" });
    const db = testDb();
    // A clip a person cut from an upload and an imported file are not renders.
    await db.asset.update({ where: { id: clip.id }, data: { provider: "clip" } });
    await db.asset.update({ where: { id: imported.id }, data: { provider: "import" } });
    await db.asset.update({ where: { id: real.id }, data: { provider: "higgsfield" } });

    const renders = (await activity(pipeline.campaign.id)).events.filter(
      (event) => event.kind === "render_queued",
    );
    expect(renders.map((event) => event.id)).toEqual([`render_queued:${real.id}`]);
    expect(renders[0]).toMatchObject({ standIn: false, detail: null, agent: "VISUAL_DIRECTOR" });
    expect(renders.map((event) => event.id)).not.toContain(`render_queued:${frame.id}`);
  });

  it("has no event for work that hasn't started or was cancelled, and one for work that is stuck", async () => {
    const pipeline = await produced();
    const [first, second, third] = pipeline.tasks;
    const db = testDb();
    await db.agentTask.update({
      where: { id: first!.id },
      data: { status: "PENDING", startedAt: null, finishedAt: null },
    });
    await db.agentTask.update({
      where: { id: second!.id },
      data: { status: "ESCALATED", finishedAt: null },
    });
    await db.agentTask.update({
      where: { id: third!.id },
      data: { status: "CANCELLED", finishedAt: new Date() },
    });
    let body = await activity(pipeline.campaign.id);
    expect(body.events.filter((event) => event.taskId === first!.id)).toHaveLength(0);
    expect(body.events.filter((event) => event.taskId === third!.id)).toHaveLength(0);
    const stuck = body.events.filter((event) => event.taskId === second!.id);
    expect(stuck.map((event) => event.kind)).toEqual(["task_started", "task_stuck"]);
    expect(stuck[1]?.detail).toContain("waiting for a person");

    // Archived, nobody can act on it any more, so the record doesn't say someone will.
    await db.campaign.update({ where: { id: pipeline.campaign.id }, data: { status: "ARCHIVED" } });
    body = await activity(pipeline.campaign.id);
    expect(body.events.find((event) => event.kind === "task_stuck")?.detail).toBeNull();
  });

  it("404s for a campaign that doesn't exist", async () => {
    const response = await send("GET", "/v1/campaigns/nope/activity", team.cookies.editor);
    expect(response.statusCode).toBe(404);
  });
});

describe("the plan's media line", () => {
  it("counts posts planned as video and as images, and says what this server makes of them", async () => {
    const client = await createClient();
    const seeded = await seedCampaign({
      createdBy: team.manager,
      client,
      brief: testBrief(client),
      status: "PLANNING",
    });
    const plan = testPlan(3);
    const posts = [
      ...plannedPosts(2, "REEL"),
      { ...plannedPosts(3)[2]!, type: "CAROUSEL" as const },
    ];
    const graph = await seedPlan({
      campaign: seeded.campaign,
      plan: { ...plan, posts },
      status: "PROPOSED",
    });
    const response = await send("GET", `/v1/task-graphs/${graph.id}`, team.cookies.editor);
    expect(response.statusCode).toBe(200);
    const expected = !t.deps.visual.capabilities().video
      ? "stills"
      : t.deps.videoAssembler.name === "noop"
        ? "first_clip"
        : "joined";
    expect(response.json<TaskGraphDto>().media).toEqual({
      videoPosts: 2,
      imagePosts: 1,
      provider: "mock",
      standIn: true,
      videoOutput: expected,
    });
  });
});
