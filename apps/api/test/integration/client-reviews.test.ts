import type { Client, Post } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  type ApprovalRequestDto,
  type ClientReviewDto,
  type ClientReviewListResponse,
  type CreateShareLinkResponse,
  type PostDto,
  type PublicReviewPost,
  type PublicReviewResponse,
} from "@enmo/shared";
import { Worker, type Job } from "bullmq";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Deps } from "../../src/deps";
import { closeRedis, createWorkerConnection } from "../../src/jobs/connection";
import { publisherScheduleProcessor } from "../../src/jobs/processors/publisher-schedule";
import { DAY_MS, MINUTE_MS } from "../../src/lib/clock";
import { conflict } from "../../src/lib/errors";
import { currentContentHash, lockReopenableRounds } from "../../src/orchestrator/approval-round";
import type * as ApprovalRound from "../../src/orchestrator/approval-round";
import { holdForClientIn } from "../../src/publishing/client-hold";
import type * as ClientHold from "../../src/publishing/client-hold";
import { publishTick, runPublish } from "../../src/publishing/publish-service";
import { schedulePost } from "../../src/publishing/schedule";
import { decide } from "../../src/services/approvals";
import type * as Approvals from "../../src/services/approvals";
import { clientGateOf } from "../../src/services/client-gate";
import { reviewVersion } from "../../src/services/client-review-model";
import { awaitingClientApproval } from "../../src/services/client-reviews";
import { POST_INCLUDE, postViewOf } from "../../src/services/posts";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createAsset, createClient } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  seedPipeline,
  sender,
  testCopy,
  type Team,
} from "../helpers/route-fixtures";

/*
 * Approval by link (Phase 2, unit A): what a client sees and answers through /public/review/:token,
 * what the team sees of it (GET /client-reviews, POST /client-reviews/:id/handle, PostDto
 * .clientReview) and the client-approval gate in front of publisher.schedule.
 */

// The real hold, behind a spy: one test makes a single post's hold fail.
vi.mock("../../src/publishing/client-hold", async (importOriginal) => {
  const actual = await importOriginal<typeof ClientHold>();
  return { ...actual, holdForClientIn: vi.fn(actual.holdForClientIn) };
});
// The real lock, behind a spy: one test holds one answer back before it takes the post's locks.
vi.mock("../../src/orchestrator/approval-round", async (importOriginal) => {
  const actual = await importOriginal<typeof ApprovalRound>();
  return { ...actual, lockReopenableRounds: vi.fn(actual.lockReopenableRounds) };
});
// The real decision, behind a spy: one test makes a send-on's decision fail after its hold.
vi.mock("../../src/services/approvals", async (importOriginal) => {
  const actual = await importOriginal<typeof Approvals>();
  return { ...actual, decide: vi.fn(actual.decide) };
});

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
  await obliterateQueues(t.deps);
  t.clock.set(Date.now());
  team = await createTeam();
});

const publicGet = (token: string) =>
  t.app.inject({ method: "GET", url: `/v1/public/review/${token}`, headers: browserHeaders() });

const publicAnswer = (token: string, postId: string, payload: object) =>
  t.app.inject({
    method: "POST",
    url: `/v1/public/review/${token}/posts/${postId}`,
    headers: browserHeaders(),
    payload,
  });

/** A version no post has: for the answers that are refused before the version matters. */
const ANY_VERSION = "a".repeat(64);

/**
 * An answer about the version of the post the page shows now, as the shipped page sends it; a
 * `version` in the payload wins. (The API refuses an answer that doesn't name one.)
 */
async function answerNow(token: string, postId: string, payload: object) {
  return publicAnswer(token, postId, { version: await currentVersion(postId), ...payload });
}

/**
 * The version the page shows for the post, worked out from the database: asking the page for it
 * would count against the address's request limit, which the whole file shares.
 */
async function currentVersion(postId: string): Promise<string> {
  const row = await testDb().post.findUniqueOrThrow({
    where: { id: postId },
    include: POST_INCLUDE,
  });
  return reviewVersion(postViewOf(row));
}

interface Fixture {
  client: Client;
  campaignId: string;
  posts: Post[];
  requestIds: string[];
  token: string;
  linkId: string;
}

/** A client with a campaign of posts waiting for approval (each with one picture) and a review link. */
async function setup(
  options: { requireClientApproval?: boolean; postCount?: number } = {},
): Promise<Fixture> {
  const client = await createClient({ name: "Bayt Coffee" });
  if (options.requireClientApproval) {
    await testDb().client.update({
      where: { id: client.id },
      data: { requireClientApproval: true },
    });
  }
  const seeded = await seedPipeline({
    createdBy: team.manager,
    client,
    postCount: options.postCount ?? 2,
  });
  for (const post of seeded.posts) {
    await createAsset({ client, campaignId: seeded.campaign.id, postId: post.id });
  }
  const made = await send("POST", "/v1/share-links", team.cookies.manager, {
    kind: "APPROVAL",
    campaignId: seeded.campaign.id,
    label: "Ahmad at Bayt",
  });
  expect(made.statusCode, made.body).toBe(201);
  const created = made.json<CreateShareLinkResponse>();
  return {
    client: await testDb().client.findUniqueOrThrow({ where: { id: client.id } }),
    campaignId: seeded.campaign.id,
    posts: seeded.posts,
    requestIds: seeded.requests.map((request) => request.id),
    token: created.token,
    linkId: created.link.id,
  };
}

async function viewOf(token: string): Promise<PublicReviewResponse> {
  const response = await publicGet(token);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<PublicReviewResponse>();
}

async function postOf(token: string, postId: string): Promise<PublicReviewPost> {
  const post = (await viewOf(token)).posts.find((candidate) => candidate.id === postId);
  if (!post) throw new Error("the post is not on the page");
  return post;
}

const approveInternally = (requestId: string, as: "manager" | "admin" = "manager") =>
  send("POST", `/v1/approvals/${requestId}/decision`, team.cookies[as], { decision: "APPROVE" });

const scheduleJobs = async () =>
  (await queuedJobs(t.deps)).filter((job) => job.name === "publisher.schedule");

async function postDto(postId: string): Promise<PostDto> {
  const response = await send("GET", `/v1/posts/${postId}`, team.cookies.manager);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<PostDto>();
}

describe("GET /v1/public/review/:token", () => {
  it("shows the campaign's posts that are ready, with each platform's words and pictures", async () => {
    const { token, posts, client } = await setup();
    const view = await viewOf(token);

    expect(view.header).toMatchObject({ kind: "APPROVAL", clientName: client.name });
    expect(view.campaignName).toBe("Ramadan iced line");
    expect(view.posts.map((post) => post.ref)).toEqual(["p1", "p2"]);
    const [first] = view.posts;
    expect(first).toMatchObject({
      id: posts[0]!.id,
      type: "STATIC",
      stage: "REVIEW",
      answer: null,
    });
    expect(first!.platforms.map((platform) => platform.platform)).toEqual(["INSTAGRAM", "TIKTOK"]);
    expect(first!.platforms[0]).toMatchObject({
      caption: "Caption for p1",
      hashtags: ["#Ramadan", "#IcedLatte"],
    });
    expect(first!.platforms[0]!.visuals).toHaveLength(1);
    expect(first!.platforms[0]!.visuals[0]).toMatchObject({
      kind: "IMAGE",
      url: expect.stringMatching(/^https:\/\//) as string,
    });
    expect(first!.version).toMatch(/^[0-9a-f]{64}$/);
  });

  it("shows nothing internal, and no post that is not ready or not this campaign's", async () => {
    const { token, posts, campaignId, client } = await setup();
    await testDb().post.update({
      where: { id: posts[0]!.id },
      data: { qaNotes: "QA: hook is weak, rewrite", attentionReason: "Budget nearly spent" },
    });
    // Neither of these is for the client: a post still being drafted, and another campaign's post.
    await testDb().post.create({
      data: {
        campaignId,
        clientId: client.id,
        ref: "p9",
        type: "STATIC",
        platforms: ["INSTAGRAM"],
        status: "DRAFTING",
        copy: testCopy("Not ready yet"),
      },
    });
    const other = await seedPipeline({ createdBy: team.manager, client, postCount: 1 });

    const response = await publicGet(token);
    const body = response.body;
    const view = response.json<PublicReviewResponse>();
    expect(view.posts.map((post) => post.ref)).toEqual(["p1", "p2"]);
    expect(view.posts.map((post) => post.id)).not.toContain(other.posts[0]!.id);

    for (const secret of [
      "QA: hook is weak",
      "Budget nearly spent",
      "Fixture shot",
      "Ahmad at Bayt",
      team.manager.name,
      team.manager.email,
      "Not ready yet",
      "costUsd",
      "prompt",
    ]) {
      expect(body, secret).not.toContain(secret);
    }
    // The shape itself is closed: only what a client needs.
    const post = view.posts[0]!;
    expect(Object.keys(view).sort()).toEqual(["campaignName", "header", "posts"]);
    expect(Object.keys(view.header).sort()).toEqual([
      "clientLogoUrl",
      "clientName",
      "expiresAt",
      "kind",
    ]);
    expect(Object.keys(post).sort()).toEqual([
      "answer",
      "id",
      "platforms",
      "ref",
      "stage",
      "targetDate",
      "type",
      "version",
    ]);
    expect(Object.keys(post.platforms[0]!).sort()).toEqual([
      "caption",
      "hashtags",
      "platform",
      "visuals",
    ]);
    expect(Object.keys(post.platforms[0]!.visuals[0]!).sort()).toEqual([
      "height",
      "id",
      "kind",
      "posterUrl",
      "url",
      "width",
    ]);
  });

  it("includes approved and scheduled posts, with where each stands", async () => {
    const { token, posts } = await setup({ postCount: 3 });
    await testDb().post.update({ where: { id: posts[1]!.id }, data: { status: "APPROVED" } });
    await testDb().post.update({ where: { id: posts[2]!.id }, data: { status: "SCHEDULED" } });
    expect((await viewOf(token)).posts.map((post) => post.stage)).toEqual([
      "REVIEW",
      "APPROVED",
      "SCHEDULED",
    ]);
  });

  it("counts the opening, and works with no session at all", async () => {
    const { token, linkId } = await setup();
    const response = await publicGet(token);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const link = await testDb().shareLink.findUniqueOrThrow({ where: { id: linkId } });
    expect(link.openCount).toBe(1);
    expect(link.lastOpenedAt?.toISOString()).toBe(t.clock.now().toISOString());
  });

  it("answers an unknown, malformed, revoked, expired or archived link with the same 404", async () => {
    const { token, linkId, campaignId, client } = await setup();
    const answers = new Set<string>();
    const record = async (candidate: string) => {
      const response = await publicGet(candidate);
      expect(response.statusCode, response.body).toBe(404);
      answers.add(response.body);
    };

    await record("not-a-real-token-at-all-0123456789");
    await record("x");
    await record(`${token}extra`);

    t.clock.advance(15 * DAY_MS);
    await record(token);
    t.clock.set(Date.now());

    await testDb().shareLink.update({ where: { id: linkId }, data: { revokedAt: new Date() } });
    await record(token);
    await testDb().shareLink.update({ where: { id: linkId }, data: { revokedAt: null } });
    expect((await publicGet(token)).statusCode).toBe(200);

    await testDb().campaign.update({ where: { id: campaignId }, data: { status: "ARCHIVED" } });
    await record(token);
    await testDb().campaign.update({ where: { id: campaignId }, data: { status: "PRODUCING" } });

    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    await record(token);

    expect(answers.size).toBe(1);
    expect(JSON.parse([...answers][0]!)).toEqual({
      error: { code: "NOT_FOUND", message: expect.stringContaining("no longer valid") as string },
    });
  });

  it("does not show one link's campaign through another client's link", async () => {
    const a = await setup();
    const b = await setup();
    const viewA = await viewOf(a.token);
    const viewB = await viewOf(b.token);
    const idsA = viewA.posts.map((post) => post.id);
    expect(idsA).toEqual(a.posts.map((post) => post.id));
    expect(viewB.posts.map((post) => post.id).filter((id) => idsA.includes(id))).toEqual([]);
  });

  it("limits how often one address may ask", async () => {
    const limited = await buildTestApp();
    try {
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 125; attempt += 1) {
        const response = await limited.app.inject({
          method: "GET",
          // A token of its own each time: the limit under test is the address's, not the link's.
          url: `/v1/public/review/nobody-has-this-token-${attempt}-0123456789`,
          headers: browserHeaders(),
        });
        statuses.push(response.statusCode);
      }
      expect(statuses.slice(0, 120).every((status) => status === 404)).toBe(true);
      expect(statuses.slice(120)).toContain(429);
    } finally {
      await limited.close();
    }
  });
});

describe("what one link can make the API do", () => {
  it("counts an opening once in half an hour, however often the page asks", async () => {
    const { token, linkId } = await setup();
    const opens = async () =>
      (await testDb().shareLink.findUniqueOrThrow({ where: { id: linkId } })).openCount;
    await publicGet(token);
    t.clock.advance(29 * 60_000);
    await publicGet(token);
    await publicGet(token);
    expect(await opens()).toBe(1);

    t.clock.advance(2 * 60_000);
    await publicGet(token);
    expect(await opens()).toBe(2);
    const link = await testDb().shareLink.findUniqueOrThrow({ where: { id: linkId } });
    expect(link.lastOpenedAt?.toISOString()).toBe(t.clock.now().toISOString());
  });

  it("limits one link however many addresses ask for it, and leaves the others alone", async () => {
    const { token } = await setup();
    const other = await setup();
    const limited = await buildTestApp();
    try {
      const from = (index: number, link: string) =>
        limited.app.inject({
          method: "GET",
          url: `/v1/public/review/${link}`,
          headers: browserHeaders(),
          remoteAddress: `10.1.${Math.floor(index / 250)}.${(index % 250) + 1}`,
        });
      const statuses: number[] = [];
      // Every request from an address of its own: no address comes near its own limit.
      for (let index = 0; index < 70; index += 1) {
        statuses.push((await from(index, token)).statusCode);
      }
      expect(statuses.slice(0, 60).every((status) => status === 200)).toBe(true);
      expect(statuses.slice(60)).toContain(429);
      expect((await from(100, other.token)).statusCode).toBe(200);
    } finally {
      await limited.close();
    }
  });
});

describe("POST /v1/public/review/:token/posts/:postId", () => {
  it("refuses an answer that does not say which version of the post it is about", async () => {
    const { token, posts } = await setup();
    const post = await postOf(token, posts[0]!.id);
    for (const decision of ["APPROVED", "CHANGES_REQUESTED"] as const) {
      const response = await publicAnswer(token, post.id, {
        decision,
        reviewerName: "Ahmad",
        comment: "Fine.",
      });
      expect(response.statusCode, response.body).toBe(400);
    }
    expect(await testDb().clientReview.count()).toBe(0);
  });

  it("answers the same answer twice with the first one: no new row, audit row or event", async () => {
    const { token, posts } = await setup();
    const post = await postOf(token, posts[0]!.id);
    const answer = {
      decision: "CHANGES_REQUESTED",
      comment: "Make the logo bigger.",
      reviewerName: "Ahmad",
      version: post.version,
    };
    const first = await answerNow(token, post.id, answer);
    expect(first.statusCode, first.body).toBe(200);

    const publish = vi.spyOn(t.deps.realtime, "publish");
    t.clock.advance(1000);
    const again = await answerNow(token, post.id, answer);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json<PublicReviewPost>().answer).toEqual(first.json<PublicReviewPost>().answer);
    expect(await testDb().clientReview.count({ where: { postId: post.id } })).toBe(1);
    expect(await testDb().auditLog.count({ where: { action: AUDIT_ACTIONS.clientReview } })).toBe(
      1,
    );
    expect(publish).not.toHaveBeenCalled();
    publish.mockRestore();

    // Any difference is a new answer: other words, or another decision after them.
    t.clock.advance(1000);
    await answerNow(token, post.id, { ...answer, comment: "Bigger still." });
    t.clock.advance(1000);
    await answerNow(token, post.id, {
      decision: "APPROVED",
      reviewerName: "Ahmad",
      version: post.version,
    });
    t.clock.advance(1000);
    await answerNow(token, post.id, answer);
    expect(await testDb().clientReview.count({ where: { postId: post.id } })).toBe(4);
  });

  it("stores the answer word for word, audits it with the address, and tells the team's screens", async () => {
    const { token, posts, linkId, client, campaignId } = await setup();
    const publish = vi.spyOn(t.deps.realtime, "publish");
    const post = await postOf(token, posts[0]!.id);
    const words = "  Please make the logo bigger.\n\nAnd the green  more minty — thanks!  ";

    const response = await answerNow(token, post.id, {
      decision: "CHANGES_REQUESTED",
      comment: words,
      reviewerName: " Ahmad ",
      version: post.version,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<PublicReviewPost>().answer).toMatchObject({
      decision: "CHANGES_REQUESTED",
      comment: words,
      reviewerName: "Ahmad",
      outOfDate: false,
    });

    const row = await testDb().clientReview.findFirstOrThrow({ where: { postId: post.id } });
    expect(row).toMatchObject({
      linkId,
      decision: "CHANGES_REQUESTED",
      comment: words,
      reviewerName: "Ahmad",
      contentHash: post.version,
      handledAt: null,
    });
    const audit = await testDb().auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.clientReview },
    });
    expect(audit).toMatchObject({
      actorId: null,
      entityType: "ClientReview",
      entityId: row.id,
      ip: expect.any(String) as string,
    });
    expect(audit.ip).not.toBe("");
    expect(audit.data).toMatchObject({ decision: "CHANGES_REQUESTED", postId: post.id });
    expect(publish).toHaveBeenCalledWith(
      expect.anything(),
      "entity.updated",
      expect.objectContaining({
        entity: "clientReview",
        id: row.id,
        clientId: client.id,
        campaignId,
      }),
    );
    publish.mockRestore();

    // The page shows it back, and the post itself is untouched by a client's answer.
    expect((await postOf(token, post.id)).answer?.comment).toBe(words);
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "PENDING_APPROVAL",
    );
  });

  it("keeps the newest answer, whichever way round the two come", async () => {
    const { token, posts } = await setup();
    const [first, second] = posts;
    const name = { reviewerName: "Ahmad" };

    await answerNow(token, first!.id, { decision: "APPROVED", ...name });
    t.clock.advance(1000);
    await answerNow(token, first!.id, {
      decision: "CHANGES_REQUESTED",
      comment: "Actually, no.",
      ...name,
    });
    t.clock.advance(1000);
    await answerNow(token, second!.id, {
      decision: "CHANGES_REQUESTED",
      comment: "Too dark.",
      ...name,
    });
    t.clock.advance(1000);
    await answerNow(token, second!.id, { decision: "APPROVED", ...name });

    const view = await viewOf(token);
    expect(view.posts.map((post) => post.answer?.decision)).toEqual([
      "CHANGES_REQUESTED",
      "APPROVED",
    ]);
    expect(await testDb().clientReview.count()).toBe(4);
  });

  it("shows an answer as out of date once the post changed", async () => {
    const { token, posts } = await setup();
    const post = await postOf(token, posts[0]!.id);
    await answerNow(token, post.id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect((await postOf(token, post.id)).answer?.outOfDate).toBe(false);

    await testDb().post.update({
      where: { id: post.id },
      data: { copy: testCopy("A brand new caption") },
    });
    const changed = await postOf(token, post.id);
    expect(changed.answer).toMatchObject({ decision: "APPROVED", outOfDate: true });
    expect(changed.version).not.toBe(post.version);
    expect(changed.platforms[0]!.caption).toBe("A brand new caption");
  });

  it("refuses an answer about a version the client never saw", async () => {
    const { token, posts } = await setup();
    const post = await postOf(token, posts[0]!.id);
    await testDb().post.update({ where: { id: post.id }, data: { copy: testCopy("Edited") } });

    const stale = await answerNow(token, post.id, {
      decision: "APPROVED",
      reviewerName: "Ahmad",
      version: post.version,
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(await testDb().clientReview.count()).toBe(0);

    const current = await postOf(token, post.id);
    const fresh = await answerNow(token, post.id, {
      decision: "APPROVED",
      reviewerName: "Ahmad",
      version: current.version,
    });
    expect(fresh.statusCode, fresh.body).toBe(200);
  });

  it("needs a name, a known decision and, for changes, the client's words", async () => {
    const { token, posts } = await setup();
    const id = posts[0]!.id;
    for (const payload of [
      { decision: "APPROVED" },
      { decision: "APPROVED", reviewerName: "  " },
      { decision: "MAYBE", reviewerName: "Ahmad" },
      { decision: "CHANGES_REQUESTED", reviewerName: "Ahmad" },
      { decision: "CHANGES_REQUESTED", comment: "   ", reviewerName: "Ahmad" },
    ]) {
      const response = await publicAnswer(token, id, { version: ANY_VERSION, ...payload });
      expect(response.statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(await testDb().clientReview.count()).toBe(0);
  });

  it("answers 404 for a post that is not this link's, or not ready, or not there", async () => {
    const { token, client, campaignId } = await setup();
    const elsewhere = await seedPipeline({ createdBy: team.manager, client, postCount: 1 });
    const drafting = await testDb().post.create({
      data: {
        campaignId,
        clientId: client.id,
        ref: "p9",
        type: "STATIC",
        platforms: ["INSTAGRAM"],
        status: "DRAFTING",
      },
    });
    const body = { decision: "APPROVED", reviewerName: "Ahmad", version: ANY_VERSION };
    for (const id of [elsewhere.posts[0]!.id, drafting.id, "no-such-post"]) {
      const response = await publicAnswer(token, id, body);
      expect(response.statusCode, id).toBe(404);
    }
    const bad = await publicAnswer("not-a-real-token-at-all-0123456789", drafting.id, body);
    expect(bad.statusCode).toBe(404);
    expect(await testDb().clientReview.count()).toBe(0);
  });

  it("does not accept an answer through a revoked or expired link", async () => {
    const { token, posts, linkId } = await setup();
    const body = { decision: "APPROVED", reviewerName: "Ahmad", version: ANY_VERSION };
    await testDb().shareLink.update({ where: { id: linkId }, data: { revokedAt: new Date() } });
    expect((await publicAnswer(token, posts[0]!.id, body)).statusCode).toBe(404);
    await testDb().shareLink.update({ where: { id: linkId }, data: { revokedAt: null } });
    t.clock.advance(15 * DAY_MS);
    expect((await publicAnswer(token, posts[0]!.id, body)).statusCode).toBe(404);
    expect(await testDb().clientReview.count()).toBe(0);
  });
});

describe("the team's side", () => {
  async function answered() {
    const fixture = await setup();
    const [first, second] = fixture.posts;
    await answerNow(fixture.token, first!.id, {
      decision: "CHANGES_REQUESTED",
      comment: "The logo is too small.",
      reviewerName: "Ahmad",
    });
    t.clock.advance(1000);
    await answerNow(fixture.token, second!.id, { decision: "APPROVED", reviewerName: "Ahmad" });
    return fixture;
  }

  const listReviews = async (query = "", as: "manager" | "admin" | "editor" = "manager") => {
    const response = await send("GET", `/v1/client-reviews${query}`, team.cookies[as]);
    expect(response.statusCode, response.body).toBe(200);
    return response.json<ClientReviewListResponse>().items;
  };

  it("lists answers newest first, filtered, with who and what they were about", async () => {
    const { client, campaignId, posts } = await answered();
    const other = await setup();
    await answerNow(other.token, other.posts[0]!.id, {
      decision: "APPROVED",
      reviewerName: "Sara",
    });

    const all = await listReviews();
    expect(all).toHaveLength(3);
    expect(all.map((review) => review.reviewerName)).toEqual(["Sara", "Ahmad", "Ahmad"]);
    expect(all[2]).toMatchObject({
      client: { id: client.id, name: "Bayt Coffee" },
      campaign: { id: campaignId, name: "Ramadan iced line" },
      post: { id: posts[0]!.id, ref: "p1" },
      decision: "CHANGES_REQUESTED",
      comment: "The logo is too small.",
      linkLabel: "Ahmad at Bayt",
      outOfDate: false,
      latest: true,
      handledAt: null,
      handledBy: null,
    });

    expect(await listReviews(`?clientId=${client.id}`)).toHaveLength(2);
    expect(await listReviews(`?campaignId=${campaignId}`)).toHaveLength(2);
    expect(await listReviews(`?postId=${posts[1]!.id}`)).toHaveLength(1);
    expect(await listReviews("?postId=nope")).toEqual([]);
    const unhandled = await listReviews("?unhandled=true");
    expect(unhandled.map((review) => review.comment)).toEqual(["The logo is too small."]);
  });

  it("marks what was superseded, and what the post has changed since", async () => {
    const { token, posts } = await setup();
    const id = posts[0]!.id;
    await answerNow(token, id, {
      decision: "CHANGES_REQUESTED",
      comment: "Bigger logo.",
      reviewerName: "Ahmad",
    });
    t.clock.advance(1000);
    await answerNow(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });

    const [newest, oldest] = await listReviews();
    expect(newest).toMatchObject({ decision: "APPROVED", latest: true, outOfDate: false });
    expect(oldest).toMatchObject({ decision: "CHANGES_REQUESTED", latest: false });
    // A change request the client has since approved past is no longer waiting for anyone.
    expect(await listReviews("?unhandled=true")).toEqual([]);

    await testDb().post.update({ where: { id }, data: { copy: testCopy("Bigger logo caption") } });
    expect((await listReviews())[0]).toMatchObject({ outOfDate: true });
  });

  it("is open to every signed-in role and to nobody else", async () => {
    await answered();
    for (const role of ["admin", "manager", "editor"] as const) {
      expect(await listReviews("", role)).toHaveLength(2);
    }
    const anonymous = await t.app.inject({
      method: "GET",
      url: "/v1/client-reviews",
      headers: browserHeaders(),
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it("shows the client's answer on the post and on the approval tile", async () => {
    const { posts, requestIds } = await answered();
    expect((await postDto(posts[0]!.id)).clientReview).toMatchObject({
      required: false,
      waiting: false,
      answer: {
        decision: "CHANGES_REQUESTED",
        comment: "The logo is too small.",
        reviewerName: "Ahmad",
      },
    });
    expect((await postDto(posts[1]!.id)).clientReview?.answer?.decision).toBe("APPROVED");

    const queue = await send("GET", "/v1/approvals", team.cookies.manager);
    const tiles = queue.json<{ items: ApprovalRequestDto[] }>().items;
    const tile = tiles.find((item) => item.id === requestIds[0])!;
    expect(tile.post.clientReview?.answer?.decision).toBe("CHANGES_REQUESTED");
  });

  it("leaves clientReview off a post nobody asked the client about", async () => {
    const client = await createClient();
    const { posts } = await seedPipeline({ createdBy: team.manager, client, postCount: 1 });
    expect(await postDto(posts[0]!.id)).not.toHaveProperty("clientReview");
  });

  describe("POST /v1/client-reviews/:id/handle", () => {
    const handle = (id: string, payload: object, as: "manager" | "admin" | "editor" = "manager") =>
      send("POST", `/v1/client-reviews/${id}/handle`, team.cookies[as], payload);

    it("sets a change request aside, once, saying who", async () => {
      await answered();
      const [request] = await listReviews("?unhandled=true");
      const response = await handle(request!.id, { action: "SET_ASIDE" });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json<ClientReviewDto>()).toMatchObject({
        id: request!.id,
        handledAt: t.clock.now().toISOString(),
        handledBy: { id: team.manager.id },
      });
      expect(await listReviews("?unhandled=true")).toEqual([]);
      expect(
        await testDb().auditLog.count({ where: { action: AUDIT_ACTIONS.clientReviewHandle } }),
      ).toBe(1);

      expect((await handle(request!.id, { action: "SET_ASIDE" })).statusCode).toBe(409);
      // The post's own round is untouched by setting a request aside.
      const round = await testDb().approvalRequest.findFirstOrThrow({
        where: { postId: request!.post.id },
      });
      expect(round.status).toBe("PENDING");
    });

    it("passes the client's words on as the teammate's own Request changes", async () => {
      const { requestIds, posts } = await answered();
      const [request] = await listReviews("?unhandled=true");
      const response = await handle(request!.id, { action: "REQUEST_CHANGES", target: "VISUAL" });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json<ClientReviewDto>().handledBy?.id).toBe(team.manager.id);

      const decision = await testDb().approvalDecision.findFirstOrThrow({
        where: { requestId: requestIds[0] },
      });
      expect(decision).toMatchObject({
        userId: team.manager.id,
        decision: "REQUEST_CHANGES",
        feedback: "The logo is too small.",
        target: "VISUAL",
      });
      expect(
        (await testDb().approvalRequest.findUniqueOrThrow({ where: { id: requestIds[0] } })).status,
      ).toBe("CHANGES_REQUESTED");
      expect((await testDb().post.findUniqueOrThrow({ where: { id: posts[0]!.id } })).status).toBe(
        "CHANGES_REQUESTED",
      );

      // The agents get the words as the client's, not as the team's: the revision tasks carry
      // source CLIENT (inside the task's JSON), still byte for byte, tied to the decision.
      const carried = (await testDb().agentTask.findMany({ where: { postId: posts[0]!.id } }))
        .map((task) => task.feedback)
        .filter((feedback) => feedback !== null);
      expect(carried.length).toBeGreaterThan(0);
      for (const feedback of carried) {
        expect(feedback).toEqual({
          verbatim: "The logo is too small.",
          source: "CLIENT",
          decisionId: decision.id,
        });
      }
    });

    it("refuses to send on a comment about a version the post no longer shows", async () => {
      const fixture = await answered();
      const [first] = fixture.posts;
      const [request] = await listReviews("?unhandled=true");
      expect(request!.outOfDate).toBe(false);
      // A teammate changes the post (a new picture) after the client wrote.
      await createAsset({
        client: fixture.client,
        campaignId: fixture.campaignId,
        postId: first!.id,
      });
      expect((await listReviews("?unhandled=true"))[0]!.outOfDate).toBe(true);

      const response = await handle(request!.id, { action: "REQUEST_CHANGES", target: "COPY" });
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json<{ error: { message: string } }>().error.message).toMatch(
        /changed since the client wrote this/i,
      );
      // Nothing happened: the request is still open, the round and the post as they were.
      expect((await listReviews("?unhandled=true")).map((review) => review.id)).toEqual([
        request!.id,
      ]);
      expect(
        await testDb().approvalDecision.count({ where: { request: { postId: first!.id } } }),
      ).toBe(0);
      expect(
        (await testDb().approvalRequest.findFirstOrThrow({ where: { postId: first!.id } })).status,
      ).toBe("PENDING");
      // Setting it aside is still allowed.
      expect((await handle(request!.id, { action: "SET_ASIDE" })).statusCode).toBe(200);
    });

    it("keeps a teammate's own Request changes as team feedback", async () => {
      const { requestIds, posts } = await answered();
      const response = await send(
        "POST",
        `/v1/approvals/${requestIds[0]}/decision`,
        team.cookies.manager,
        { decision: "REQUEST_CHANGES", feedback: "Make the caption warmer.", target: "COPY" },
      );
      expect(response.statusCode, response.body).toBe(200);
      const carried = (await testDb().agentTask.findMany({ where: { postId: posts[0]!.id } }))
        .map((task) => task.feedback)
        .filter((feedback) => feedback !== null);
      expect(carried.length).toBeGreaterThan(0);
      for (const feedback of carried) {
        expect(feedback).toMatchObject({ verbatim: "Make the caption warmer.", source: "HUMAN" });
      }
    });

    it("needs an open approval round and an approver to pass it on, and changes nothing otherwise", async () => {
      const { posts } = await answered();
      const [request] = await listReviews("?unhandled=true");

      // An editor may set requests aside but isn't an approver in the default chain.
      const editor = await handle(request!.id, { action: "REQUEST_CHANGES" }, "editor");
      expect(editor.statusCode, editor.body).toBe(403);

      await testDb().approvalRequest.updateMany({
        where: { postId: posts[0]!.id },
        data: { status: "CANCELLED" },
      });
      const closed = await handle(request!.id, { action: "REQUEST_CHANGES" });
      expect(closed.statusCode, closed.body).toBe(409);
      expect((await listReviews("?unhandled=true")).map((review) => review.id)).toEqual([
        request!.id,
      ]);
      expect((await handle(request!.id, { action: "SET_ASIDE" }, "editor")).statusCode).toBe(200);
    });

    it("holds a scheduled post the client objected to, then sends the words on (no approval switch)", async () => {
      const fixture = await setup();
      const [first] = fixture.posts;
      const postId = first!.id;
      expect((await approveInternally(fixture.requestIds[0]!)).statusCode).toBe(200);
      await testDb().approvalRequest.updateMany({
        where: { postId },
        data: { contentHash: await currentContentHash(testDb(), postId) },
      });
      expect(await schedulePost(t.deps, { postId, round: 1 })).toMatchObject({
        status: "done",
        scheduled: 2,
      });
      const statusOf = async () =>
        (await testDb().post.findUniqueOrThrow({ where: { id: postId } })).status;
      const jobStatuses = async () =>
        (await testDb().publishJob.findMany({ where: { variant: { postId } } })).map(
          (job) => job.status,
        );
      expect(await statusOf()).toBe("SCHEDULED");

      // The client doesn't gate publishing, so their objection holds nothing by itself.
      t.clock.advance(1000);
      const answer = await answerNow(fixture.token, postId, {
        decision: "CHANGES_REQUESTED",
        comment: "Please show the price on the second slide.",
        reviewerName: "Ahmad",
      });
      expect(answer.statusCode, answer.body).toBe(200);
      expect(await statusOf()).toBe("SCHEDULED");
      const [request] = await listReviews("?unhandled=true");

      // Someone who can't decide the first step can't send it on; nothing moves.
      const refused = await handle(request!.id, { action: "REQUEST_CHANGES" }, "editor");
      expect(refused.statusCode, refused.body).toBe(403);
      expect(await statusOf()).toBe("SCHEDULED");
      expect(await jobStatuses()).toEqual(["SCHEDULED", "SCHEDULED"]);

      // An approver sends it on: the post comes off the schedule, its approval opens again and
      // the words go to the agents as the client's, through the new round.
      const response = await handle(request!.id, { action: "REQUEST_CHANGES", target: "COPY" });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json<ClientReviewDto>().handledBy?.id).toBe(team.manager.id);
      expect(await statusOf()).toBe("CHANGES_REQUESTED");
      expect(await jobStatuses()).toEqual(["CANCELLED", "CANCELLED"]);
      const rounds = await testDb().approvalRequest.findMany({
        where: { postId },
        orderBy: { round: "asc" },
        include: { decisions: true },
      });
      expect(rounds.map((round) => [round.round, round.status])).toEqual([
        [1, "CANCELLED"],
        [2, "CHANGES_REQUESTED"],
      ]);
      expect(rounds[1]!.decisions).toMatchObject([
        {
          userId: team.manager.id,
          decision: "REQUEST_CHANGES",
          feedback: "Please show the price on the second slide.",
          target: "COPY",
        },
      ]);
      const carried = (await testDb().agentTask.findMany({ where: { postId } }))
        .map((task) => task.feedback)
        .filter((feedback) => feedback !== null);
      expect(carried.length).toBeGreaterThan(0);
      for (const feedback of carried) {
        expect(feedback).toMatchObject({
          verbatim: "Please show the price on the second slide.",
          source: "CLIENT",
        });
      }

      // The team hears why: in the thread and as an alert.
      const held =
        "p1 was taken off the schedule: the client asked for changes, and the team sent their note on to the agents.";
      const notes = await testDb().chatMessage.findMany({ where: { agent: "PUBLISHER" } });
      expect(notes.map((note) => note.content)).toContainEqual(held);
      const alerts = (await testDb().realtimeEvent.findMany({ where: { type: "alert" } }))
        .map((row) => row.payload as { entityId: string | null; message: string })
        .filter((alert) => alert.entityId === postId);
      expect(alerts.map((alert) => alert.message)).toContainEqual(held);
      expect(await listReviews("?unhandled=true")).toEqual([]);
    });

    it("only handles change requests, and knows what it does not know", async () => {
      await answered();
      const approval = (await listReviews()).find((review) => review.decision === "APPROVED")!;
      expect((await handle(approval.id, { action: "SET_ASIDE" })).statusCode).toBe(409);
      expect((await handle("nope", { action: "SET_ASIDE" })).statusCode).toBe(404);
      expect((await handle(approval.id, { action: "DELETE" })).statusCode).toBe(400);
    });
  });
});

describe("a client that requires its own approval", () => {
  it("holds a team-approved post until the client approves it, then starts the scheduling", async () => {
    const { posts, requestIds, token } = await setup({ requireClientApproval: true });
    const id = posts[0]!.id;

    expect((await approveInternally(requestIds[0]!)).statusCode).toBe(200);
    // The team's approval queued the Publisher as usual; it finds the post held.
    expect((await scheduleJobs()).map((job) => job.id)).toEqual([`schedule-${id}-r1`]);
    expect(await awaitingClientApproval(t.deps, id)).toBe(true);
    await expect(
      publisherScheduleProcessor(
        { name: "publisher.schedule", data: { postId: id, round: 1 }, attemptsMade: 0, opts: {} },
        t.deps,
      ),
    ).resolves.toBeUndefined();
    expect(await testDb().postVariant.count({ where: { postId: id } })).toBe(0);
    expect((await testDb().post.findUniqueOrThrow({ where: { id } })).status).toBe("APPROVED");
    expect((await postDto(id)).clientReview).toEqual({
      required: true,
      waiting: true,
      answer: null,
    });
    // A teammate placing it by hand on the calendar doesn't get around the client either.
    const manual = await send("POST", "/v1/publish-jobs", team.cookies.manager, {
      postId: id,
      platform: "INSTAGRAM",
      date: "2026-10-21",
    });
    expect(manual.statusCode, manual.body).toBe(409);
    expect(manual.body).toContain("approves each post");

    await obliterateQueues(t.deps);
    const answer = await answerNow(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect(answer.statusCode, answer.body).toBe(200);
    const review = await testDb().clientReview.findFirstOrThrow({ where: { postId: id } });
    expect((await scheduleJobs()).map((job) => job.id)).toEqual([
      `schedule-${id}-r1-client-${review.id}`,
    ]);
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    expect((await postDto(id)).clientReview).toMatchObject({ required: true, waiting: false });
  });

  it("schedules as soon as both have approved, when the client came first", async () => {
    const { posts, requestIds, token } = await setup({ requireClientApproval: true });
    const id = posts[0]!.id;

    await answerNow(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect(await scheduleJobs()).toEqual([]);
    expect((await postDto(id)).clientReview).toMatchObject({ waiting: false });

    expect((await approveInternally(requestIds[0]!)).statusCode).toBe(200);
    expect((await scheduleJobs()).map((job) => job.id)).toEqual([`schedule-${id}-r1`]);
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
  });

  it("is not released by a request for changes, nor by approval of an older version", async () => {
    const { posts, requestIds, token } = await setup({ requireClientApproval: true });
    const id = posts[0]!.id;
    await approveInternally(requestIds[0]!);

    await answerNow(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    t.clock.advance(1000);
    await answerNow(token, id, {
      decision: "CHANGES_REQUESTED",
      comment: "Wait, the price is wrong.",
      reviewerName: "Ahmad",
    });
    // The request reopened the team's approval (the post was approved but not scheduled), and the
    // client's approval is still owed. Once the team approves again, the post waits for the client.
    expect((await clientGateOf(testDb(), id)).owed).toBe(true);
    const reopened = await testDb().approvalRequest.findFirstOrThrow({
      where: { postId: id, status: "PENDING" },
    });
    expect((await approveInternally(reopened.id)).statusCode).toBe(200);
    expect(await awaitingClientApproval(t.deps, id)).toBe(true);

    t.clock.advance(1000);
    await answerNow(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    // The copy changes after the client's approval: it no longer covers what would go out.
    await testDb().post.update({ where: { id }, data: { copy: testCopy("New price") } });
    expect(await awaitingClientApproval(t.deps, id)).toBe(true);
    expect((await postDto(id)).clientReview).toMatchObject({ waiting: true });
  });

  it("does not hold a client that does not require approval, even with answers on file", async () => {
    const { posts, requestIds, token } = await setup();
    const id = posts[0]!.id;
    await answerNow(token, id, {
      decision: "CHANGES_REQUESTED",
      comment: "Hmm.",
      reviewerName: "Ahmad",
    });
    await approveInternally(requestIds[0]!);
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    expect((await scheduleJobs()).map((job) => job.id)).toEqual([`schedule-${id}-r1`]);

    // And a client's approval of a post that is not waiting for it queues nothing.
    await obliterateQueues(t.deps);
    await answerNow(token, posts[1]!.id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect(await scheduleJobs()).toEqual([]);
  });

  it("lets go of held posts when the switch is turned off", async () => {
    const { posts, requestIds, client } = await setup({ requireClientApproval: true });
    const id = posts[0]!.id;
    await approveInternally(requestIds[0]!);
    await obliterateQueues(t.deps);

    const other = await send("PATCH", `/v1/clients/${client.id}`, team.cookies.manager, {
      name: "Bayt Coffee Roasters",
    });
    expect(other.statusCode, other.body).toBe(200);
    expect(await scheduleJobs()).toEqual([]);

    const off = await send("PATCH", `/v1/clients/${client.id}`, team.cookies.manager, {
      requireClientApproval: false,
    });
    expect(off.statusCode, off.body).toBe(200);
    const jobs = await scheduleJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ data: { postId: id, round: 1 } });
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
  });
});

describe("the client-approval gate holds at every step", () => {
  const statusOf = async (id: string) =>
    (await testDb().post.findUniqueOrThrow({ where: { id } })).status;

  /** The client answers through their link about the version of the post they see now. */
  async function clientAnswers(
    token: string,
    post: Pick<Post, "id">,
    decision: "APPROVED" | "CHANGES_REQUESTED",
    comment = "Wait, the price is wrong.",
  ) {
    t.clock.advance(1000);
    const response = await answerNow(token, post.id, {
      decision,
      reviewerName: "Ahmad",
      ...(decision === "CHANGES_REQUESTED" ? { comment } : {}),
    });
    expect(response.statusCode, response.body).toBe(200);
  }

  /** Posts the team approved and the Publisher scheduled (without a worker running). */
  async function scheduled(fixture: Fixture, which: number[] = [0]) {
    for (const index of which) {
      const id = fixture.posts[index]!.id;
      expect((await approveInternally(fixture.requestIds[index]!)).statusCode).toBe(200);
      // The fixture's round carries a placeholder hash; the publish guard compares the real one.
      await testDb().approvalRequest.updateMany({
        where: { postId: id },
        data: { contentHash: await currentContentHash(testDb(), id) },
      });
      expect(await schedulePost(t.deps, { postId: id, round: 1 })).toMatchObject({
        status: "done",
        scheduled: 2,
      });
      expect(await statusOf(id)).toBe("SCHEDULED");
    }
  }

  const jobsOf = (postId: string) =>
    testDb().publishJob.findMany({ where: { variant: { postId } } });

  const alertsAbout = async (postId: string) =>
    (await testDb().realtimeEvent.findMany({ where: { type: "alert" } }))
      .map((row) => row.payload as { kind: string; entityId: string | null; message: string })
      .filter((alert) => alert.entityId === postId);

  it("honours an answer that arrives while the Publisher is picking slots", async () => {
    const fixture = await setup({ requireClientApproval: true });
    const post = fixture.posts[0]!;
    await approveInternally(fixture.requestIds[0]!);
    await clientAnswers(fixture.token, post, "APPROVED");
    expect(await awaitingClientApproval(t.deps, post.id)).toBe(false);

    // The client changes their mind while the Publisher's slot-picking call is out.
    const racing: Deps = {
      ...t.deps,
      llm: {
        provider: t.deps.llm.provider,
        model: t.deps.llm.model,
        complete: async (request) => {
          await clientAnswers(fixture.token, post, "CHANGES_REQUESTED");
          return t.deps.llm.complete(request);
        },
      },
    };
    // The answer reopened the post's approval, so the Publisher's round is stale and nothing is
    // scheduled; the client's approval is still owed.
    expect(await schedulePost(racing, { postId: post.id, round: 1 })).toEqual({ status: "stale" });
    expect(await jobsOf(post.id)).toEqual([]);
    expect(await statusOf(post.id)).toBe("PENDING_APPROVAL");
    expect((await clientGateOf(testDb(), post.id)).owed).toBe(true);
  });

  it("holds the post when the requirement is switched on while the Publisher is picking slots", async () => {
    const fixture = await setup();
    const post = fixture.posts[0]!;
    await approveInternally(fixture.requestIds[0]!);

    const racing: Deps = {
      ...t.deps,
      llm: {
        provider: t.deps.llm.provider,
        model: t.deps.llm.model,
        complete: async (request) => {
          await testDb().client.update({
            where: { id: fixture.client.id },
            data: { requireClientApproval: true },
          });
          return t.deps.llm.complete(request);
        },
      },
    };
    expect(await schedulePost(racing, { postId: post.id, round: 1 })).toEqual({ status: "held" });
    expect(await jobsOf(post.id)).toEqual([]);
    expect(await statusOf(post.id)).toBe("APPROVED");
    expect(await awaitingClientApproval(t.deps, post.id)).toBe(true);
  });

  it("does not publish a job whose client no longer approves, and tells the team why", async () => {
    const fixture = await setup({ requireClientApproval: true });
    const post = fixture.posts[0]!;
    await clientAnswers(fixture.token, post, "APPROVED");
    await scheduled(fixture);
    const [job] = await jobsOf(post.id);

    // An answer that slipped in without unscheduling anything, as a racing one would land.
    const { version } = await postOf(fixture.token, post.id);
    await testDb().clientReview.create({
      data: {
        linkId: fixture.linkId,
        postId: post.id,
        decision: "CHANGES_REQUESTED",
        comment: "The logo is too small.",
        reviewerName: "Ahmad",
        contentHash: version,
        createdAt: t.clock.advance(1000),
      },
    });
    await testDb().publishJob.update({ where: { id: job!.id }, data: { status: "QUEUED" } });

    const step = await runPublish(t.deps, { publishJobId: job!.id, attempt: 1 }, { isLast: false });
    const after = await testDb().publishJob.findUniqueOrThrow({ where: { id: job!.id } });
    expect(step).toBe("refused");
    expect(after.status).toBe("CANCELLED");
    expect(after.lastError).toMatch(/client/i);
    // Its sibling on the other platform goes with it: the whole post is off the schedule.
    expect((await jobsOf(post.id)).map((each) => each.status)).toEqual(["CANCELLED", "CANCELLED"]);
    // The client's words are the team's to deal with, so the approval is open again.
    const row = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(row).toMatchObject({ status: "PENDING_APPROVAL", needsAttention: true });
    expect(row.attentionReason).toMatch(/client asked for changes/i);
    const alerts = await alertsAbout(post.id);
    expect(alerts.map((alert) => alert.message).join("\n")).toMatch(/client asked for changes/i);
  });

  it("holds a job whose client now requires an approval nobody gave", async () => {
    const fixture = await setup({ postCount: 1 });
    const post = fixture.posts[0]!;
    await scheduled(fixture);
    const [job] = await jobsOf(post.id);
    await testDb().client.update({
      where: { id: fixture.client.id },
      data: { requireClientApproval: true },
    });
    await testDb().publishJob.update({ where: { id: job!.id }, data: { status: "QUEUED" } });

    const step = await runPublish(t.deps, { publishJobId: job!.id, attempt: 1 }, { isLast: false });
    expect(step).toBe("refused");
    expect((await jobsOf(post.id)).map((each) => each.status)).toEqual(["CANCELLED", "CANCELLED"]);
    // Nothing for the client to answer yet: the post waits, approved, for their approval.
    expect(await statusOf(post.id)).toBe("APPROVED");
    expect((await postDto(post.id)).clientReview).toMatchObject({ required: true, waiting: true });
    expect((await alertsAbout(post.id)).map((alert) => alert.message).join("\n")).toMatch(
      /hasn't approved/i,
    );

    // Their approval puts it back on the calendar.
    await obliterateQueues(t.deps);
    await clientAnswers(fixture.token, post, "APPROVED");
    expect((await scheduleJobs()).map((queued) => queued.data)).toEqual([
      { postId: post.id, round: 1 },
    ]);
    expect(await schedulePost(t.deps, { postId: post.id, round: 1 })).toMatchObject({
      status: "done",
      scheduled: 2,
    });
    expect(await statusOf(post.id)).toBe("SCHEDULED");
    expect((await jobsOf(post.id)).map((each) => each.status)).toEqual(["SCHEDULED", "SCHEDULED"]);
  });

  it("takes a scheduled post off the schedule when the client asks for changes, and lets the team send them on", async () => {
    const fixture = await setup({ requireClientApproval: true });
    const post = fixture.posts[0]!;
    await clientAnswers(fixture.token, post, "APPROVED");
    await scheduled(fixture);

    await clientAnswers(fixture.token, post, "CHANGES_REQUESTED", "The logo is too small.");

    const jobs = await jobsOf(post.id);
    expect(jobs.map((job) => job.status)).toEqual(["CANCELLED", "CANCELLED"]);
    expect(jobs[0]!.lastError).toMatch(/client/i);
    const row = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(row).toMatchObject({ status: "PENDING_APPROVAL", needsAttention: true });
    const open = await testDb().approvalRequest.findFirstOrThrow({
      where: { postId: post.id, status: "PENDING" },
    });
    expect(open.round).toBe(2);
    expect((await alertsAbout(post.id)).map((alert) => alert.message).join("\n")).toMatch(
      /client asked for changes/i,
    );

    // The team's "send on" has an approval round to send the words to, instead of a 409.
    const [request] = (
      await send("GET", "/v1/client-reviews?unhandled=true", team.cookies.manager)
    ).json<ClientReviewListResponse>().items;
    const sent = await send(
      "POST",
      `/v1/client-reviews/${request!.id}/handle`,
      team.cookies.manager,
      { action: "REQUEST_CHANGES", target: "VISUAL" },
    );
    expect(sent.statusCode, sent.body).toBe(200);
    expect(await statusOf(post.id)).toBe("CHANGES_REQUESTED");
  });

  /** The team's "send on" for the client's newest unhandled change request. */
  async function sendOn() {
    const [request] = (
      await send("GET", "/v1/client-reviews?unhandled=true", team.cookies.manager)
    ).json<ClientReviewListResponse>().items;
    return send("POST", `/v1/client-reviews/${request!.id}/handle`, team.cookies.manager, {
      action: "REQUEST_CHANGES",
      target: "VISUAL",
    });
  }

  /** A change request for an approved post nothing has scheduled: the approval opens again. */
  async function expectReopenedForTheTeam(postId: string) {
    expect(await jobsOf(postId)).toEqual([]);
    const row = await testDb().post.findUniqueOrThrow({ where: { id: postId } });
    expect(row).toMatchObject({ status: "PENDING_APPROVAL", needsAttention: true });
    expect(row.attentionReason).toMatch(/client asked for changes/i);
    const open = await testDb().approvalRequest.findFirstOrThrow({
      where: { postId, status: "PENDING" },
    });
    expect(open.round).toBe(2);
    expect((await alertsAbout(postId)).map((alert) => alert.message).join("\n")).toMatch(
      /client asked for changes/i,
    );

    // "Send on" has a round to send the client's words to, instead of a 409.
    const sent = await sendOn();
    expect(sent.statusCode, sent.body).toBe(200);
    expect(await statusOf(postId)).toBe("CHANGES_REQUESTED");
  }

  it("reopens the approval when the client asks for changes to a post held for them, and lets the team send them on", async () => {
    const fixture = await setup({ requireClientApproval: true });
    const post = fixture.posts[0]!;
    expect((await approveInternally(fixture.requestIds[0]!)).statusCode).toBe(200);
    expect(await schedulePost(t.deps, { postId: post.id, round: 1 })).toEqual({ status: "held" });
    expect(await statusOf(post.id)).toBe("APPROVED");

    await clientAnswers(fixture.token, post, "CHANGES_REQUESTED", "The logo is too small.");
    await expectReopenedForTheTeam(post.id);
  });

  it("reopens the approval when the client asks for changes to an approved post nothing has scheduled yet", async () => {
    const fixture = await setup({ requireClientApproval: true });
    const post = fixture.posts[0]!;
    expect((await approveInternally(fixture.requestIds[0]!)).statusCode).toBe(200);
    expect(await statusOf(post.id)).toBe("APPROVED");

    await clientAnswers(fixture.token, post, "CHANGES_REQUESTED", "The logo is too small.");
    await expectReopenedForTheTeam(post.id);
    // The Publisher's job for the old round, still in the queue, finds the post no longer approved.
    expect(await schedulePost(t.deps, { postId: post.id, round: 1 })).toEqual({ status: "stale" });
  });

  it("leaves an approved, unscheduled post alone when its client does not require approval, until the team sends the words on", async () => {
    const fixture = await setup();
    const post = fixture.posts[0]!;
    expect((await approveInternally(fixture.requestIds[0]!)).statusCode).toBe(200);

    // The answer alone holds nothing: this client doesn't gate the post.
    await clientAnswers(fixture.token, post, "CHANGES_REQUESTED", "Hmm.");
    expect(await statusOf(post.id)).toBe("APPROVED");
    expect(await testDb().approvalRequest.count({ where: { postId: post.id } })).toBe(1);
    // The team's send-on needs a round to send the words to, so it opens the approval again
    // rather than dead-ending; the team hears why.
    const sent = await sendOn();
    expect(sent.statusCode, sent.body).toBe(200);
    expect(await statusOf(post.id)).toBe("CHANGES_REQUESTED");
    expect(await testDb().approvalRequest.count({ where: { postId: post.id } })).toBe(2);
    expect((await alertsAbout(post.id)).map((alert) => alert.message)).toContainEqual(
      "p1 went back to the agents: the client asked for changes, and the team sent their note on.",
    );
  });

  it("says the client's words were sent on only once they were", async () => {
    const fixture = await setup();
    const post = fixture.posts[0]!;
    expect((await approveInternally(fixture.requestIds[0]!)).statusCode).toBe(200);
    await clientAnswers(fixture.token, post, "CHANGES_REQUESTED", "Hmm.");
    const sentOn = /sent their note on/;
    const notes = async () =>
      (await testDb().chatMessage.findMany({ where: { agent: "PUBLISHER" } })).map(
        (message) => message.content,
      );

    // The send-on holds the post, then its decision fails (a reviewer decided the round first).
    vi.mocked(decide).mockRejectedValueOnce(conflict("This approval round is no longer pending"));
    const failed = await sendOn();
    expect(failed.statusCode, failed.body).toBe(409);
    expect((await alertsAbout(post.id)).map((alert) => alert.message).join("\n")).not.toMatch(
      sentOn,
    );
    expect((await notes()).join("\n")).not.toMatch(sentOn);
    // What the post says is still true: the words are under it, to send on or set aside.
    const held = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(held).toMatchObject({ status: "PENDING_APPROVAL", needsAttention: true });
    expect(held.attentionReason).toBe(
      "p1's approval is open again: the client asked for changes. Their words are under the post; send them on or set them aside.",
    );

    // Sent on again, they go to the round the hold opened.
    const sent = await sendOn();
    expect(sent.statusCode, sent.body).toBe(200);
    expect(await statusOf(post.id)).toBe("CHANGES_REQUESTED");
  });

  it("leaves a scheduled post alone when its client does not require approval", async () => {
    const fixture = await setup();
    const post = fixture.posts[0]!;
    await scheduled(fixture);
    await clientAnswers(fixture.token, post, "CHANGES_REQUESTED", "Hmm.");
    expect((await jobsOf(post.id)).map((job) => job.status)).toEqual(["SCHEDULED", "SCHEDULED"]);
    expect(await statusOf(post.id)).toBe("SCHEDULED");
  });

  it("holds the posts already scheduled when the requirement is switched on, and says how many", async () => {
    const fixture = await setup({ postCount: 2 });
    const [kept, held] = fixture.posts as [Post, Post];
    await scheduled(fixture, [0, 1]);
    // One of them already has the client's approval of what it shows.
    await clientAnswers(fixture.token, kept, "APPROVED");

    const response = await send("PATCH", `/v1/clients/${fixture.client.id}`, team.cookies.manager, {
      requireClientApproval: true,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<{ requireClientApproval: boolean; heldPosts?: number }>()).toMatchObject({
      requireClientApproval: true,
      heldPosts: 1,
    });

    expect((await jobsOf(kept.id)).map((job) => job.status)).toEqual(["SCHEDULED", "SCHEDULED"]);
    expect(await statusOf(kept.id)).toBe("SCHEDULED");
    const jobs = await jobsOf(held.id);
    expect(jobs.map((job) => job.status)).toEqual(["CANCELLED", "CANCELLED"]);
    expect(jobs[0]!.lastError).toMatch(/client/i);
    expect(await statusOf(held.id)).toBe("APPROVED");
    expect((await postDto(held.id)).clientReview).toMatchObject({ required: true, waiting: true });
    expect((await alertsAbout(held.id)).length).toBeGreaterThan(0);
    const audit = await testDb().auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.clientPostsHeld },
      orderBy: { createdAt: "desc" },
    });
    expect(audit.data).toMatchObject({ heldPosts: 1 });

    // Switching it on again, with nothing left to hold, says so.
    const again = await send("PATCH", `/v1/clients/${fixture.client.id}`, team.cookies.manager, {
      requireClientApproval: true,
    });
    expect(again.json<{ heldPosts?: number }>().heldPosts ?? 0).toBe(0);
  });

  it("holds each post in a transaction of its own, so one that fails neither undoes the switch nor the others", async () => {
    const fixture = await setup({ postCount: 3 });
    await scheduled(fixture, [0, 1, 2]);
    const [first, failing, last] = fixture.posts as [Post, Post, Post];
    const actual = await vi.importActual<typeof ClientHold>("../../src/publishing/client-hold");
    const transactions = new Set<unknown>();
    const warned = vi.spyOn(t.deps.logger, "error");
    vi.mocked(holdForClientIn).mockImplementation((tx, events, postId, now, trigger) => {
      transactions.add(tx);
      if (postId === failing.id) return Promise.reject(new Error("the database hiccuped"));
      return actual.holdForClientIn(tx, events, postId, now, trigger);
    });
    try {
      const response = await send(
        "PATCH",
        `/v1/clients/${fixture.client.id}`,
        team.cookies.manager,
        { requireClientApproval: true },
      );
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json<{ heldPosts?: number }>()).toMatchObject({
        requireClientApproval: true,
        heldPosts: 2,
      });
    } finally {
      vi.mocked(holdForClientIn).mockImplementation(actual.holdForClientIn);
    }

    // The switch stays on; the posts before and after the failure are held; the failed one still
    // has its jobs, and the claim-time guard is what stops it.
    expect(
      (await testDb().client.findUniqueOrThrow({ where: { id: fixture.client.id } }))
        .requireClientApproval,
    ).toBe(true);
    for (const post of [first, last]) {
      expect((await jobsOf(post.id)).map((job) => job.status)).toEqual(["CANCELLED", "CANCELLED"]);
      expect(await statusOf(post.id)).toBe("APPROVED");
    }
    expect((await jobsOf(failing.id)).map((job) => job.status)).toEqual(["SCHEDULED", "SCHEDULED"]);
    // One transaction for each post, not one for all of them.
    expect(transactions.size).toBe(3);
    // The failure is logged, with the post it was about.
    expect(warned).toHaveBeenCalledWith(
      expect.objectContaining({ postId: failing.id }),
      expect.stringMatching(/hold/i),
    );
    warned.mockRestore();
    const audit = await testDb().auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.clientPostsHeld },
      orderBy: { createdAt: "desc" },
    });
    expect(audit.data).toMatchObject({ heldPosts: 2 });
  });

  it("takes an answer's time after the post's lock, so the answer that commits last is the newest", async () => {
    const fixture = await setup({ requireClientApproval: true });
    const post = fixture.posts[0]!;
    const version = await currentVersion(post.id);
    const actual = await vi.importActual<typeof ApprovalRound>(
      "../../src/orchestrator/approval-round",
    );
    let atTheLock!: () => void;
    const arrived = new Promise<void>((resolve) => {
      atTheLock = resolve;
    });
    let letThrough!: () => void;
    const gate = new Promise<void>((resolve) => {
      letThrough = resolve;
    });
    // The first answer to reach the post's locks waits there until the test lets it through.
    vi.mocked(lockReopenableRounds).mockImplementationOnce(async (tx, postId) => {
      atTheLock();
      await gate;
      return actual.lockReopenableRounds(tx, postId);
    });

    const start = Date.now();
    t.clock.set(start);
    const changes = publicAnswer(fixture.token, post.id, {
      version,
      decision: "CHANGES_REQUESTED",
      comment: "The logo is too small.",
      reviewerName: "Ahmad",
    });
    await arrived;
    // A second answer is sent later and commits before it ...
    t.clock.set(start + 1000);
    const approval = await publicAnswer(fixture.token, post.id, {
      version,
      decision: "APPROVED",
      reviewerName: "Ahmad",
    });
    expect(approval.statusCode, approval.body).toBe(200);
    // ... so the first one, which commits last, is the client's last word.
    t.clock.set(start + 2000);
    letThrough();
    const first = await changes;
    expect(first.statusCode, first.body).toBe(200);

    expect(await clientGateOf(testDb(), post.id)).toMatchObject({
      owed: true,
      changesRequested: true,
    });
  });
});

describe("a client's release that could not be queued", () => {
  /** The Publisher's job for the round ran and held the post: finished, in BullMQ's books too. */
  async function finishScheduleJob(postId: string) {
    const jobId = `schedule-${postId}-r1`;
    const connection = createWorkerConnection(t.deps.config.REDIS_URL, t.deps.logger);
    const worker = new Worker("agents", null, { connection, prefix: t.deps.queues.prefix });
    try {
      const token = `test-${jobId}`;
      const job = (await worker.getNextJob(token, { block: false })) as Job | undefined;
      if (job?.id !== jobId) throw new Error(`Expected ${jobId} waiting, got ${job?.id}`);
      await job.moveToCompleted(undefined, token, false);
    } finally {
      await worker.close();
      await closeRedis(connection);
    }
  }

  const alertsAbout = async (postId: string) =>
    (await testDb().realtimeEvent.findMany({ where: { type: "alert" } }))
      .map((row) => row.payload as { kind: string; entityId: string | null; message: string })
      .filter((alert) => alert.entityId === postId);

  /** A post the team approved, whose held Publisher job has finished. */
  async function heldPost(options: { requireClientApproval: boolean }) {
    const fixture = await setup({ requireClientApproval: options.requireClientApproval });
    const id = fixture.posts[0]!.id;
    expect((await approveInternally(fixture.requestIds[0]!)).statusCode).toBe(200);
    await finishScheduleJob(id);
    return { ...fixture, id };
  }

  it("is queued again by tick.publish, and raised as an alert when it fails", async () => {
    const { id, token } = await heldPost({ requireClientApproval: true });
    const { version } = await postOf(token, id);

    // Redis is down for exactly the one call that would release the post.
    vi.spyOn(t.deps.queues, "add").mockRejectedValueOnce(new Error("redis is down"));
    t.clock.advance(1000);
    const answer = await answerNow(token, id, {
      decision: "APPROVED",
      reviewerName: "Ahmad",
      version,
    });
    vi.restoreAllMocks();
    expect(answer.statusCode, answer.body).toBe(200);
    const review = await testDb().clientReview.findFirstOrThrow({ where: { postId: id } });
    expect(await scheduleJobs()).toEqual([]);
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    expect((await alertsAbout(id)).map((alert) => alert.kind)).toEqual(["failed"]);

    // Nothing else would ever look at it again, but the sweep does.
    t.clock.advance(6 * MINUTE_MS);
    expect((await publishTick(t.deps)).rescheduled).toBe(1);
    expect((await scheduleJobs()).map((job) => job.id)).toEqual([
      `schedule-${id}-r1-client-${review.id}`,
    ]);
    // And once queued it is left alone.
    expect((await publishTick(t.deps)).rescheduled).toBe(0);
  });

  it("leaves a post alone that is still waiting for the client", async () => {
    const { id } = await heldPost({ requireClientApproval: true });
    t.clock.advance(6 * MINUTE_MS);
    expect((await publishTick(t.deps)).rescheduled).toBe(0);
    expect(await scheduleJobs()).toEqual([]);
    expect(await awaitingClientApproval(t.deps, id)).toBe(true);
  });

  it("covers the posts held for a switch that was turned off", async () => {
    const { id, client } = await heldPost({ requireClientApproval: true });

    vi.spyOn(t.deps.queues, "add").mockRejectedValueOnce(new Error("redis is down"));
    const off = await send("PATCH", `/v1/clients/${client.id}`, team.cookies.manager, {
      requireClientApproval: false,
    });
    vi.restoreAllMocks();
    expect(off.statusCode, off.body).toBe(200);
    expect(await scheduleJobs()).toEqual([]);
    expect((await alertsAbout(id)).map((alert) => alert.kind)).toEqual(["failed"]);

    t.clock.advance(6 * MINUTE_MS);
    expect((await publishTick(t.deps)).rescheduled).toBe(1);
    const jobs = await scheduleJobs();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ data: { postId: id, round: 1 } });
    expect((await publishTick(t.deps)).rescheduled).toBe(0);
  });
});
