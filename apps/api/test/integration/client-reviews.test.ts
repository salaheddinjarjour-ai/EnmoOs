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
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { publisherScheduleProcessor } from "../../src/jobs/processors/publisher-schedule";
import { DAY_MS } from "../../src/lib/clock";
import { awaitingClientApproval } from "../../src/services/client-reviews";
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
          url: "/v1/public/review/nobody-has-this-token-0123456789",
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

describe("POST /v1/public/review/:token/posts/:postId", () => {
  it("stores the answer word for word, audits it with the address, and tells the team's screens", async () => {
    const { token, posts, linkId, client, campaignId } = await setup();
    const publish = vi.spyOn(t.deps.realtime, "publish");
    const post = await postOf(token, posts[0]!.id);
    const words = "  Please make the logo bigger.\n\nAnd the green  more minty — thanks!  ";

    const response = await publicAnswer(token, post.id, {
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

    await publicAnswer(token, first!.id, { decision: "APPROVED", ...name });
    t.clock.advance(1000);
    await publicAnswer(token, first!.id, {
      decision: "CHANGES_REQUESTED",
      comment: "Actually, no.",
      ...name,
    });
    t.clock.advance(1000);
    await publicAnswer(token, second!.id, {
      decision: "CHANGES_REQUESTED",
      comment: "Too dark.",
      ...name,
    });
    t.clock.advance(1000);
    await publicAnswer(token, second!.id, { decision: "APPROVED", ...name });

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
    await publicAnswer(token, post.id, { decision: "APPROVED", reviewerName: "Ahmad" });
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

    const stale = await publicAnswer(token, post.id, {
      decision: "APPROVED",
      reviewerName: "Ahmad",
      version: post.version,
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(await testDb().clientReview.count()).toBe(0);

    const current = await postOf(token, post.id);
    const fresh = await publicAnswer(token, post.id, {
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
      const response = await publicAnswer(token, id, payload);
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
    const body = { decision: "APPROVED", reviewerName: "Ahmad" };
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
    const body = { decision: "APPROVED", reviewerName: "Ahmad" };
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
    await publicAnswer(fixture.token, first!.id, {
      decision: "CHANGES_REQUESTED",
      comment: "The logo is too small.",
      reviewerName: "Ahmad",
    });
    t.clock.advance(1000);
    await publicAnswer(fixture.token, second!.id, { decision: "APPROVED", reviewerName: "Ahmad" });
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
    await publicAnswer(other.token, other.posts[0]!.id, {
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
    await publicAnswer(token, id, {
      decision: "CHANGES_REQUESTED",
      comment: "Bigger logo.",
      reviewerName: "Ahmad",
    });
    t.clock.advance(1000);
    await publicAnswer(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });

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
    const answer = await publicAnswer(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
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

    await publicAnswer(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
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

    await publicAnswer(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    t.clock.advance(1000);
    await publicAnswer(token, id, {
      decision: "CHANGES_REQUESTED",
      comment: "Wait, the price is wrong.",
      reviewerName: "Ahmad",
    });
    expect(await awaitingClientApproval(t.deps, id)).toBe(true);

    t.clock.advance(1000);
    await publicAnswer(token, id, { decision: "APPROVED", reviewerName: "Ahmad" });
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    // The copy changes after the client's approval: it no longer covers what would go out.
    await testDb().post.update({ where: { id }, data: { copy: testCopy("New price") } });
    expect(await awaitingClientApproval(t.deps, id)).toBe(true);
    expect((await postDto(id)).clientReview).toMatchObject({ waiting: true });
  });

  it("does not hold a client that does not require approval, even with answers on file", async () => {
    const { posts, requestIds, token } = await setup();
    const id = posts[0]!.id;
    await publicAnswer(token, id, {
      decision: "CHANGES_REQUESTED",
      comment: "Hmm.",
      reviewerName: "Ahmad",
    });
    await approveInternally(requestIds[0]!);
    expect(await awaitingClientApproval(t.deps, id)).toBe(false);
    expect((await scheduleJobs()).map((job) => job.id)).toEqual([`schedule-${id}-r1`]);

    // And a client's approval of a post that is not waiting for it queues nothing.
    await obliterateQueues(t.deps);
    await publicAnswer(token, posts[1]!.id, { decision: "APPROVED", reviewerName: "Ahmad" });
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
