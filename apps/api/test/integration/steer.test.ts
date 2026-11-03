import type { ChatMessageDto } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  seedPipeline,
  sender,
  type Team,
} from "../helpers/route-fixtures";
import type { ManagerSteerApplyJob, ManagerSteerJob } from "../../src/jobs/queues";
import { runSteer, runSteerApply, STEER_APPLY_MAX_TRIES } from "../../src/orchestrator/steer";

/* Talking to the Manager while a campaign is in production (orchestrator/steer.ts). */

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

async function pipeline(input: { postCount: number; postStatus?: "DRAFTING" | "APPROVED" }) {
  const client = await createClient({ name: "Test Cafe", timezone: "UTC" });
  return { client, ...(await seedPipeline({ createdBy: team.manager, client, ...input })) };
}

/** Posts through the route, then runs the job the route queued. */
async function write(threadId: string, content: string, cookie = team.cookies.manager) {
  const response = await send("POST", `/v1/threads/${threadId}/messages`, cookie, { content });
  expect(response.statusCode).toBe(201);
  const message = response.json<ChatMessageDto>();
  const job = (await queuedJobs(t.deps)).find(
    (row) => row.name === "manager.steer" && (row.data as ManagerSteerJob).messageId === message.id,
  );
  expect(job).toBeDefined();
  await runSteer(t.deps, job!.data as ManagerSteerJob, { isLast: true });
  return message;
}

async function lastReply(threadId: string) {
  const row = await testDb().chatMessage.findFirst({
    where: { threadId, role: "AGENT", kind: "TEXT" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { content: true, agent: true },
  });
  return row;
}

describe("talking to the Manager during production", () => {
  it("answers a question and changes nothing", async () => {
    const { threadId, posts } = await pipeline({ postCount: 2 });
    await write(threadId, "how is it going?");
    expect((await lastReply(threadId))?.content).toBe("2 of 2 posts are waiting for approval.");
    const rows = await testDb().post.findMany({ where: { id: { in: posts.map((p) => p.id) } } });
    expect(rows.every((post) => post.status === "PENDING_APPROVAL")).toBe(true);
  });

  it("sends a post waiting for approval back with the note, and only that post", async () => {
    const { threadId, posts, requests } = await pipeline({ postCount: 2 });
    await write(threadId, "p1 make the caption shorter");

    const [first, second] = await Promise.all(
      posts.map((post) => testDb().post.findUniqueOrThrow({ where: { id: post.id } })),
    );
    expect(first?.status).toBe("CHANGES_REQUESTED");
    expect(second?.status).toBe("PENDING_APPROVAL");
    const decision = await testDb().approvalDecision.findFirstOrThrow({
      where: { requestId: requests[0]!.id },
    });
    expect(decision).toMatchObject({
      decision: "REQUEST_CHANGES",
      feedback: "p1 make the caption shorter",
      target: "COPY",
      userId: team.manager.id,
    });
    expect((await lastReply(threadId))?.content).toBe("I sent p1 back to the team with your note.");
  });

  it("asks which post when a change could mean several", async () => {
    const { threadId, posts } = await pipeline({ postCount: 2 });
    await write(threadId, "make it shorter");
    expect((await lastReply(threadId))?.content).toContain("Which post");
    const rows = await testDb().post.findMany({ where: { id: { in: posts.map((p) => p.id) } } });
    expect(rows.every((post) => post.status === "PENDING_APPROVAL")).toBe(true);
  });

  it("means the only post when there is one", async () => {
    const { threadId, posts } = await pipeline({ postCount: 1 });
    await write(threadId, "use a brighter picture");
    const post = await testDb().post.findUniqueOrThrow({ where: { id: posts[0]!.id } });
    expect(post.status).toBe("CHANGES_REQUESTED");
  });

  it("reports a refusal instead of claiming the post went back", async () => {
    const { threadId, posts } = await pipeline({ postCount: 1 });
    await write(threadId, "p1 make it shorter", team.cookies.editor);
    expect((await lastReply(threadId))?.content).toContain("I couldn't send p1 back");
    const post = await testDb().post.findUniqueOrThrow({ where: { id: posts[0]!.id } });
    expect(post.status).toBe("PENDING_APPROVAL");
  });

  it("leaves an approved post as it is, and says so", async () => {
    const { threadId } = await pipeline({ postCount: 1, postStatus: "APPROVED" });
    await write(threadId, "p1 make it shorter");
    expect((await lastReply(threadId))?.content).toBe(
      "p1 is already approved, so I left it as it is.",
    );
  });
});

describe("a change for a post still being made", () => {
  async function waiting() {
    const seeded = await pipeline({ postCount: 1, postStatus: "DRAFTING" });
    const message = await write(seeded.threadId, "p1 make the caption shorter");
    expect((await lastReply(seeded.threadId))?.content).toContain("as soon as its draft is ready");
    const job = (await queuedJobs(t.deps)).find(
      (row) =>
        row.name === "manager.steerApply" &&
        (row.data as ManagerSteerApplyJob).messageId === message.id,
    );
    expect(job).toBeDefined();
    return { ...seeded, job: job!.data as ManagerSteerApplyJob };
  }

  it("waits on while the post is in the works", async () => {
    const { job } = await waiting();
    await runSteerApply(t.deps, job);
    const next = (await queuedJobs(t.deps)).filter(
      (row) =>
        row.name === "manager.steerApply" &&
        (row.data as ManagerSteerApplyJob).messageId === job.messageId,
    );
    expect(next.map((row) => (row.data as ManagerSteerApplyJob).tries).sort()).toEqual([0, 1]);
  });

  it("goes back once the draft is up", async () => {
    const { job, posts, threadId, client } = await waiting();
    await testDb().post.update({
      where: { id: posts[0]!.id },
      data: { status: "PENDING_APPROVAL" },
    });
    await testDb().approvalRequest.create({
      data: {
        postId: posts[0]!.id,
        round: 1,
        status: "PENDING",
        chain: client.approvalChain as object,
        currentStep: 0,
        contentHash: "fixture",
      },
    });
    await runSteerApply(t.deps, job);
    const post = await testDb().post.findUniqueOrThrow({ where: { id: posts[0]!.id } });
    expect(post.status).toBe("CHANGES_REQUESTED");
    expect((await lastReply(threadId))?.content).toBe("I sent p1 back to the team with your note.");
  });

  it("does not send the note twice when the job runs again", async () => {
    const { job, posts, client } = await waiting();
    await testDb().post.update({
      where: { id: posts[0]!.id },
      data: { status: "PENDING_APPROVAL" },
    });
    await testDb().approvalRequest.create({
      data: {
        postId: posts[0]!.id,
        round: 1,
        status: "PENDING",
        chain: client.approvalChain as object,
        currentStep: 0,
        contentHash: "fixture",
      },
    });
    await runSteerApply(t.deps, job);
    await runSteerApply(t.deps, job);
    const decisions = await testDb().approvalDecision.count({
      where: { request: { postId: posts[0]!.id } },
    });
    expect(decisions).toBe(1);
    const again = (await queuedJobs(t.deps)).filter(
      (row) =>
        row.name === "manager.steerApply" &&
        (row.data as ManagerSteerApplyJob).messageId === job.messageId &&
        (row.data as ManagerSteerApplyJob).tries > 0,
    );
    expect(again).toEqual([]);
  });

  it("says so when the post is gone", async () => {
    const { job, threadId } = await waiting();
    await runSteerApply(t.deps, { ...job, postId: "nope" });
    expect((await lastReply(threadId))?.content).toContain("no longer exists");
  });

  it("gives up in the open, so the note is never silently lost", async () => {
    const { job, threadId } = await waiting();
    await runSteerApply(t.deps, { ...job, tries: STEER_APPLY_MAX_TRIES - 1 });
    expect((await lastReply(threadId))?.content).toContain("I did not send your note");
  });
});
