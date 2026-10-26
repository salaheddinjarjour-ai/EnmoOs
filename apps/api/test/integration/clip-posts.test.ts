import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Client, ClipCandidate } from "@enmo/db";
import { videoPosterKey } from "@enmo/providers";
import {
  AUDIT_ACTIONS,
  type ApprovalListResponse,
  type ClipListResponse,
  type ClipPostResponse,
  type CreateShareLinkResponse,
  type PostDto,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { publisherScheduleProcessor } from "../../src/jobs/processors/publisher-schedule";
import { runPublish } from "../../src/publishing/publish-service";
import { schedulePost } from "../../src/publishing/schedule";
import { reviewVersion } from "../../src/services/client-review-model";
import { awaitingClientApproval } from "../../src/services/client-reviews";
import { POST_INCLUDE, postViewOf } from "../../src/services/posts";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  seedCampaign,
  sender,
  testBrief,
  type Team,
} from "../helpers/route-fixtures";

/*
 * A finished clip becomes a post (Phase 2, unit G): POST /v1/clips/:id/post. The post must take the
 * same road as every other post, so most of this follows one through it: the approvals list, the
 * team's decision, the client's approval when the client requires it, scheduling and a dry-run
 * publish. The rest pins the rules at the door and what happens to the files.
 */

let t: TestApp;
let team: Team;
let sandbox: string;
let client: Client;
let campaignId: string;
const send = sender(() => t.app);

/** 4000 bytes that tell their own positions apart. */
const VIDEO = Buffer.from(Array.from({ length: 4000 }, (_, i) => i % 251));
const POSTER = Buffer.from("jpeg-poster-bytes");

beforeAll(async () => {
  t = await buildTestApp();
  sandbox = await mkdtemp(path.join(tmpdir(), "enmo-clip-posts-"));
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
  await rm(sandbox, { recursive: true, force: true });
});

beforeEach(async () => {
  await obliterateQueues(t.deps);
  t.clock.set(Date.now());
  team = await createTeam();
  client = await createClient({ name: "Bayt Coffee" });
  campaignId = (await producingCampaign(client)).id;
});

/* ── fixtures ── */

async function producingCampaign(owner: Client, status: "PRODUCING" | "PLANNING" = "PRODUCING") {
  const { campaign } = await seedCampaign({
    createdBy: team.manager,
    client: owner,
    brief: testBrief(owner),
    status,
  });
  return campaign;
}

async function putPrivate(key: string, body: Uint8Array, type: string) {
  const file = path.join(sandbox, `${randomBytes(6).toString("hex")}.bin`);
  await writeFile(file, body);
  await t.deps.storage.putPrivateFile(key, file, type);
  await rm(file, { force: true });
}

interface ClipOptions {
  forClient?: Client;
  status?: ClipCandidate["status"];
  durationSec?: number;
  /** Leave the rendered file out of storage. */
  noFile?: boolean;
  campaignId?: string | null;
}

/** A recording of the client's, and one clip of it, rendered into the private space. */
async function seedClip(options: ClipOptions = {}): Promise<ClipCandidate> {
  const owner = options.forClient ?? client;
  const status = options.status ?? "READY";
  const upload = await testDb().upload.create({
    data: {
      clientId: owner.id,
      campaignId: options.campaignId ?? null,
      kind: "FOOTAGE",
      status: "READY",
      fileName: "interview.mp4",
      mimeType: "video/mp4",
      bytes: 10_000,
      durationSec: 600,
    },
  });
  const row = await testDb().clipCandidate.create({
    data: {
      uploadId: upload.id,
      clientId: owner.id,
      rank: 1,
      startMs: 10_000,
      endMs: 37_400,
      title: "Why the menu took a year",
      hook: "We tested it forty times",
      reason: "A clear story with a number in it",
      score: 8.4,
      status,
    },
  });
  if (status !== "READY") return row;
  const key = `clients/${owner.id}/clips/${row.id}-0123456789abcdef0123456789abcdef.mp4`;
  if (!options.noFile) {
    await putPrivate(key, VIDEO, "video/mp4");
    await putPrivate(videoPosterKey(key), POSTER, "image/jpeg");
  }
  return testDb().clipCandidate.update({
    where: { id: row.id },
    data: {
      storageKey: key,
      durationSec: options.durationSec ?? 27.4,
      bytes: VIDEO.length,
    },
  });
}

const body = (over: Record<string, unknown> = {}) => ({
  campaignId,
  platforms: ["INSTAGRAM", "TIKTOK"],
  caption: "Why the menu took a year.",
  ...over,
});

const makePost = (clipId: string, payload: unknown = body(), cookie = team.cookies.editor) =>
  send("POST", `/v1/clips/${clipId}/post`, cookie, payload);

async function posted(clip: ClipCandidate, over: Record<string, unknown> = {}) {
  const response = await makePost(clip.id, body(over));
  expect(response.statusCode, response.body).toBe(201);
  return response.json<ClipPostResponse>();
}

const approve = (requestId: string, as: "manager" | "admin" = "manager") =>
  send("POST", `/v1/approvals/${requestId}/decision`, team.cookies[as], { decision: "APPROVE" });

async function pendingRequestOf(postId: string) {
  return testDb().approvalRequest.findFirstOrThrow({ where: { postId, status: "PENDING" } });
}

async function postDto(postId: string): Promise<PostDto> {
  const response = await send("GET", `/v1/posts/${postId}`, team.cookies.manager);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<PostDto>();
}

const scheduleJobs = async () =>
  (await queuedJobs(t.deps)).filter((job) => job.name === "publisher.schedule");

const errorOf = (response: { json: <T>() => T }) =>
  response.json<{ error: { code: string; message: string; details?: Record<string, unknown> } }>()
    .error;

/* ── the road every post takes ── */

describe("a clip becomes a post", () => {
  it("is a reel in Approvals with the clip's video as its one take", async () => {
    const clip = await seedClip();
    const { post, clip: dto } = await posted(clip);

    expect(post).toMatchObject({
      ref: "p1",
      type: "REEL",
      status: "PENDING_APPROVAL",
      campaignId,
      clientId: client.id,
      platforms: ["INSTAGRAM", "TIKTOK"],
      hook: "We tested it forty times",
      editable: true,
      source: { kind: "clip", clipId: clip.id },
    });
    expect(post.copy?.caption).toBe("Why the menu took a year.");
    expect(post.copy?.platformCaptions.map((entry) => entry.platform)).toEqual([
      "INSTAGRAM",
      "TIKTOK",
    ]);
    expect(post.qaNotes).toMatch(/No agent/);
    expect(post.currentAssets).toHaveLength(1);
    expect(post.currentAssets[0]).toMatchObject({
      kind: "VIDEO",
      status: "READY",
      mimeType: "video/mp4",
      width: 1080,
      height: 1920,
      durationSec: 27.4,
    });
    expect(post.currentAssets[0]!.posterUrl).toMatch(/-poster\.jpg$/);
    // The editor who made it can't approve it: the chain's step is for managers.
    expect(post.currentApproval).toMatchObject({ round: 1, status: "PENDING", canDecide: false });
    expect(dto.post).toEqual({
      id: post.id,
      ref: "p1",
      status: "PENDING_APPROVAL",
      campaignId,
    });

    const list = await send("GET", `/v1/approvals?clientId=${client.id}`, team.cookies.manager);
    const item = list.json<ApprovalListResponse>().items.find((each) => each.postId === post.id);
    expect(item).toMatchObject({ status: "PENDING", canDecide: true, round: 1 });
    expect(item?.campaign.id).toBe(campaignId);
  });

  it("is approved, scheduled and published (dry run) like any other post", async () => {
    const clip = await seedClip();
    const { post } = await posted(clip);

    const request = await pendingRequestOf(post.id);
    expect((await approve(request.id)).statusCode).toBe(200);
    expect((await postDto(post.id)).status).toBe("APPROVED");
    expect((await scheduleJobs()).map((job) => job.id)).toEqual([`schedule-${post.id}-r1`]);

    expect(await schedulePost(t.deps, { postId: post.id, round: 1 })).toMatchObject({
      status: "done",
      scheduled: 2,
    });
    expect((await postDto(post.id)).status).toBe("SCHEDULED");
    const jobs = await testDb().publishJob.findMany({
      where: { variant: { postId: post.id } },
      orderBy: { platform: "asc" },
    });
    expect(jobs.map((job) => [job.platform, job.dryRun, job.status])).toEqual([
      ["INSTAGRAM", true, "SCHEDULED"],
      ["TIKTOK", true, "SCHEDULED"],
    ]);

    for (const job of jobs) {
      await testDb().publishJob.update({ where: { id: job.id }, data: { status: "QUEUED" } });
      const step = await runPublish(
        t.deps,
        { publishJobId: job.id, attempt: 1 },
        { isLast: false },
      );
      expect(step).toBe("published");
    }
    const published = await testDb().publishJob.findMany({
      where: { variant: { postId: post.id } },
    });
    expect(published.map((job) => job.status)).toEqual(["PUBLISHED", "PUBLISHED"]);
    const done = await postDto(post.id);
    expect(done.status).toBe("LIVE");
    expect(done.publishing.every((platform) => platform.dryRun === true)).toBe(true);
  });

  it("is held for a client that requires approval until the client approves it by link", async () => {
    await testDb().client.update({
      where: { id: client.id },
      data: { requireClientApproval: true },
    });
    const clip = await seedClip();
    const { post } = await posted(clip);
    const made = await send("POST", "/v1/share-links", team.cookies.manager, {
      kind: "APPROVAL",
      campaignId,
      label: "Ahmad at Bayt",
    });
    expect(made.statusCode, made.body).toBe(201);
    const { token } = made.json<CreateShareLinkResponse>();

    const request = await pendingRequestOf(post.id);
    expect((await approve(request.id)).statusCode).toBe(200);
    // The team's approval queued the Publisher as usual; it finds the post held for the client.
    expect(await awaitingClientApproval(t.deps, post.id)).toBe(true);
    await expect(
      publisherScheduleProcessor(
        {
          name: "publisher.schedule",
          data: { postId: post.id, round: 1 },
          attemptsMade: 0,
          opts: {},
        },
        t.deps,
      ),
    ).resolves.toBeUndefined();
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(0);
    expect((await postDto(post.id)).status).toBe("APPROVED");
    expect((await postDto(post.id)).clientReview).toEqual({
      required: true,
      waiting: true,
      answer: null,
    });

    // The client's page shows the post, and their approval of what it shows releases it.
    const page = await t.app.inject({
      method: "GET",
      url: `/v1/public/review/${token}`,
      headers: browserHeaders(),
    });
    expect(page.statusCode, page.body).toBe(200);
    expect(page.json<{ posts: { id: string }[] }>().posts.map((each) => each.id)).toEqual([
      post.id,
    ]);
    await obliterateQueues(t.deps);
    const row = await testDb().post.findUniqueOrThrow({
      where: { id: post.id },
      include: POST_INCLUDE,
    });
    const answered = await t.app.inject({
      method: "POST",
      url: `/v1/public/review/${token}/posts/${post.id}`,
      headers: browserHeaders(),
      payload: {
        version: reviewVersion(postViewOf(row)),
        decision: "APPROVED",
        reviewerName: "Ahmad",
      },
    });
    expect(answered.statusCode, answered.body).toBe(200);
    expect(await awaitingClientApproval(t.deps, post.id)).toBe(false);
    expect((await scheduleJobs()).map((job) => job.data)).toEqual([{ postId: post.id, round: 1 }]);
    expect(await schedulePost(t.deps, { postId: post.id, round: 1 })).toMatchObject({
      status: "done",
      scheduled: 2,
    });
    expect((await postDto(post.id)).status).toBe("SCHEDULED");
  });

  it("numbers the post after the campaign's others and records who made it", async () => {
    const other = await testDb().post.create({
      data: {
        campaignId,
        clientId: client.id,
        ref: "p3",
        type: "STATIC",
        platforms: ["INSTAGRAM"],
        status: "IDEA",
      },
    });
    const clip = await seedClip();
    const { post } = await posted(clip);
    expect(post.ref).toBe("p4");
    expect(other.ref).toBe("p3");

    const audit = await testDb().auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.clipPost },
    });
    expect(audit).toMatchObject({
      actorId: team.editor.id,
      entityType: "ClipCandidate",
      entityId: clip.id,
    });
    expect(audit.data).toMatchObject({ postId: post.id, ref: "p4", campaignId });
    const asset = await testDb().asset.findFirstOrThrow({ where: { postId: post.id } });
    expect(asset).toMatchObject({
      provider: "clip",
      role: "SHOT",
      isCurrent: true,
      createdById: team.editor.id,
    });
    expect(asset.params).toMatchObject({ fromClip: { clipId: clip.id, uploadId: clip.uploadId } });
  });

  it("shows on the clip, and the clip list says which post it became", async () => {
    const clip = await seedClip();
    const list = () =>
      send("GET", `/v1/clips?uploadId=${clip.uploadId}&clientId=${client.id}`, team.cookies.editor);
    expect((await list()).json<ClipListResponse>().items[0]!.post).toBeNull();
    const { post } = await posted(clip);
    const after = (await list()).json<ClipListResponse>();
    expect(after.items[0]!.post).toEqual({
      id: post.id,
      ref: "p1",
      status: "PENDING_APPROVAL",
      campaignId,
    });
  });
});

/* ── the files ── */

describe("the files of a clip post", () => {
  it("copies the video to the public asset space and leaves the private clip alone", async () => {
    const clip = await seedClip();
    const response = await makePost(clip.id);
    expect(response.statusCode, response.body).toBe(201);
    const { post } = response.json<ClipPostResponse>();
    const asset = await testDb().asset.findFirstOrThrow({ where: { postId: post.id } });

    // The copy is under the asset keys, not the footage ones, and anyone (Meta, TikTok) can fetch it.
    expect(asset.storageKey).toMatch(new RegExp(`^clients/${client.id}/assets/[\\w-]+\\.mp4$`));
    const url = new URL(asset.url!, "http://app.enmo.test");
    const fetched = await t.app.inject({ method: "GET", url: url.pathname });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.rawPayload.equals(VIDEO)).toBe(true);
    expect(fetched.headers["content-type"]).toBe("video/mp4");
    expect(fetched.headers["cache-control"]).toMatch(/public/);
    expect(asset.bytes).toBe(VIDEO.length);
    const poster = await t.app.inject({
      method: "GET",
      url: new URL(asset.posterUrl!, "http://app.enmo.test").pathname,
    });
    expect(poster.statusCode).toBe(200);
    expect(poster.rawPayload.equals(POSTER)).toBe(true);

    // The clip's own file is still private, still there, and has no public address.
    const stored = await t.deps.storage.statObject("private", clip.storageKey!);
    expect(stored).toMatchObject({ size: VIDEO.length });
    expect(await t.deps.storage.statObject("public", clip.storageKey!)).toBeNull();
    const direct = await t.app.inject({ method: "GET", url: `/files/${clip.storageKey}` });
    expect(direct.statusCode).toBe(404);
    const anonymous = await t.app.inject({
      method: "GET",
      url: `/v1/clips/${clip.id}/file`,
      headers: browserHeaders(),
    });
    expect(anonymous.statusCode).toBe(401);
    const signedIn = await t.app.inject({
      method: "GET",
      url: `/v1/clips/${clip.id}/file`,
      headers: browserHeaders(team.cookies.editor),
    });
    expect(signedIn.statusCode).toBe(200);
    expect(signedIn.rawPayload.equals(VIDEO)).toBe(true);
    expect(
      (await testDb().clipCandidate.findUniqueOrThrow({ where: { id: clip.id } })).storageKey,
    ).toBe(clip.storageKey);
  });

  it("never lets a private storage key into the answer", async () => {
    const clip = await seedClip();
    const response = await makePost(clip.id);
    expect(response.statusCode, response.body).toBe(201);
    expect(response.body).not.toContain(clip.storageKey!);
    expect(response.body).not.toContain(`clients/${client.id}/clips`);
    expect(response.body).not.toContain("storageKey");
    // What it does carry is the public copy's address: that file is meant to be fetched.
    const { post } = response.json<ClipPostResponse>();
    expect(post.currentAssets[0]!.url).toContain("/assets/");
  });

  it("is not counted as a visual a provider rendered", async () => {
    const clip = await seedClip();
    await posted(clip);
    const usage = await send("GET", "/v1/provider-usage", team.cookies.manager);
    expect(usage.statusCode, usage.body).toBe(200);
    const lines = usage.json<{ lines: { area: string; provider: string }[] }>().lines;
    expect(lines.filter((line) => line.area === "visuals")).toEqual([]);
  });

  it("works for a clip made before the private space existed", async () => {
    const clip = await seedClip({ noFile: true });
    await t.deps.storage.put(clip.storageKey!, VIDEO, "video/mp4");
    const response = await makePost(clip.id);
    expect(response.statusCode, response.body).toBe(201);
    // No poster was ever stored: the post has the video alone.
    const { post } = response.json<ClipPostResponse>();
    expect(post.currentAssets[0]!.posterUrl).toBeNull();
  });

  it("is refused, with nothing left behind, when the clip's file is gone", async () => {
    const clip = await seedClip({ noFile: true });
    const response = await makePost(clip.id);
    expect(response.statusCode, response.body).toBe(409);
    expect(errorOf(response).message).toMatch(/Render the clip again/);
    expect(await testDb().post.count()).toBe(0);
    expect(await testDb().asset.count()).toBe(0);
  });
});

/* ── the rules at the door ── */

describe("POST /v1/clips/:id/post refusals", () => {
  it("needs a session", async () => {
    const clip = await seedClip();
    const response = await send("POST", `/v1/clips/${clip.id}/post`, undefined, body());
    expect(response.statusCode).toBe(401);
  });

  it("404s an unknown clip, another client's clip, and an archived client's clip", async () => {
    const clip = await seedClip();
    expect((await makePost("nope")).statusCode).toBe(404);
    const other = await createClient({ name: "Other" });
    expect(
      (
        await send(
          "POST",
          `/v1/clips/${clip.id}/post?clientId=${other.id}`,
          team.cookies.editor,
          body(),
        )
      ).statusCode,
    ).toBe(404);
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    expect((await makePost(clip.id)).statusCode).toBe(404);
    expect(await testDb().post.count()).toBe(0);
  });

  it("404s a campaign of another client, an unknown one and an archived one", async () => {
    const clip = await seedClip();
    const other = await createClient({ name: "Other" });
    const theirs = await producingCampaign(other);
    expect((await makePost(clip.id, body({ campaignId: theirs.id }))).statusCode).toBe(404);
    expect((await makePost(clip.id, body({ campaignId: "nope" }))).statusCode).toBe(404);
    await testDb().campaign.update({ where: { id: campaignId }, data: { status: "ARCHIVED" } });
    expect((await makePost(clip.id)).statusCode).toBe(404);
    expect(await testDb().post.count()).toBe(0);
  });

  it("refuses a campaign whose plan isn't approved yet", async () => {
    const clip = await seedClip();
    const planning = await producingCampaign(client, "PLANNING");
    const response = await makePost(clip.id, body({ campaignId: planning.id }));
    expect(response.statusCode, response.body).toBe(409);
    expect(errorOf(response).details).toMatchObject({ field: "campaignId" });
  });

  it.each(["PROPOSED", "SELECTED", "RENDERING", "FAILED", "DISMISSED"] as const)(
    "refuses a clip that is %s",
    async (status) => {
      const clip = await seedClip({ status });
      const response = await makePost(clip.id);
      expect(response.statusCode, response.body).toBe(409);
      expect(errorOf(response).message).toMatch(/Render the clip first/);
      expect(await testDb().post.count()).toBe(0);
    },
  );

  it("refuses a caption with a banned word, the way a copy edit does", async () => {
    await testDb().client.update({ where: { id: client.id }, data: { bannedWords: ["cheap"] } });
    const clip = await seedClip();
    const response = await makePost(clip.id, body({ caption: "Our cheap new menu" }));
    expect(response.statusCode, response.body).toBe(422);
    const { details } = errorOf(response);
    const hits = (details as { bannedWords: { path: string; term: string }[] }).bannedWords;
    expect(hits.map((hit) => hit.path)).toContain("caption");
    expect(hits.every((hit) => hit.term === "cheap")).toBe(true);
    expect(await testDb().post.count()).toBe(0);
    expect(await testDb().asset.count()).toBe(0);
  });

  it("refuses an empty caption and one over the limit, at the caption", async () => {
    const clip = await seedClip();
    for (const caption of ["   ", "x".repeat(2201)]) {
      const response = await makePost(clip.id, body({ caption }));
      expect(response.statusCode, response.body).toBe(422);
      const issues = (errorOf(response).details as { issues: { path: string }[] }).issues;
      expect(issues.map((issue) => issue.path)).toContain("caption");
    }
    expect(await testDb().post.count()).toBe(0);
  });

  it("refuses a platform the client doesn't use, and one that won't take the clip's length", async () => {
    await testDb().client.update({
      where: { id: client.id },
      data: { enabledPlatforms: ["INSTAGRAM", "FACEBOOK"] },
    });
    const clip = await seedClip();
    const unused = await makePost(clip.id, body({ platforms: ["INSTAGRAM", "TIKTOK"] }));
    expect(unused.statusCode, unused.body).toBe(422);
    expect(errorOf(unused)).toMatchObject({
      message: "TikTok isn't one of this client's platforms",
      details: { field: "platforms" },
    });

    const short = await seedClip({ durationSec: 2 });
    const tooShort = await makePost(short.id, body({ platforms: ["INSTAGRAM"] }));
    expect(tooShort.statusCode, tooShort.body).toBe(422);
    expect(errorOf(tooShort).message).toMatch(/Instagram takes videos of 3 to 900 seconds/);
    expect((await makePost(clip.id, body({ platforms: [] }))).statusCode).toBe(400);
    expect(await testDb().post.count()).toBe(0);
  });

  it("answers a second request for the same clip with 409 and the existing post", async () => {
    const clip = await seedClip();
    const { post } = await posted(clip);
    const again = await makePost(clip.id);
    expect(again.statusCode, again.body).toBe(409);
    expect(errorOf(again).details).toEqual({ postId: post.id, ref: "p1" });
    expect(await testDb().post.count()).toBe(1);
    expect(await testDb().asset.count()).toBe(1);
  });

  it("lets only one of two simultaneous requests through", async () => {
    const clip = await seedClip();
    const [a, b] = await Promise.all([makePost(clip.id), makePost(clip.id)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect(await testDb().post.count()).toBe(1);
    expect(await testDb().asset.count()).toBe(1);
  });

  it("allows a new post once the first was deleted, or its campaign archived", async () => {
    const clip = await seedClip();
    const first = await posted(clip);
    await testDb().post.delete({ where: { id: first.post.id } });
    const second = await posted(clip);
    expect(second.post.id).not.toBe(first.post.id);

    await testDb().campaign.update({ where: { id: campaignId }, data: { status: "ARCHIVED" } });
    const next = await producingCampaign(client);
    const third = await posted(clip, { campaignId: next.id });
    expect(third.post.campaignId).toBe(next.id);
    expect(third.post.ref).toBe("p1");
  });
});

/* ── asking for changes ── */

describe("asking for changes to a clip post", () => {
  it("is answered plainly, changes nothing, and points to editing the caption", async () => {
    const clip = await seedClip();
    const { post } = await posted(clip);
    const request = await pendingRequestOf(post.id);

    const response = await send(
      "POST",
      `/v1/approvals/${request.id}/decision`,
      team.cookies.manager,
      {
        decision: "REQUEST_CHANGES",
        feedback: "Shorter caption, please.",
        target: "COPY",
      },
    );
    expect(response.statusCode, response.body).toBe(409);
    expect(errorOf(response).message).toMatch(/edit the caption yourself/i);
    expect((await postDto(post.id)).status).toBe("PENDING_APPROVAL");
    expect(await testDb().approvalDecision.count()).toBe(0);
    expect((await pendingRequestOf(post.id)).id).toBe(request.id);
  });

  it("is done by editing the caption, which sends the post back to approval", async () => {
    const clip = await seedClip();
    const { post } = await posted(clip);
    const copy = post.copy!;
    const shorter = "Shorter.";

    const edited = await send("PATCH", `/v1/posts/${post.id}/copy`, team.cookies.editor, {
      copy: {
        ...copy,
        caption: shorter,
        platformCaptions: copy.platformCaptions.map((entry) => ({ ...entry, caption: shorter })),
      },
    });
    expect(edited.statusCode, edited.body).toBe(200);
    const after = edited.json<PostDto>();
    expect(after).toMatchObject({ status: "PENDING_APPROVAL", humanEditCount: 1 });
    expect(after.currentApproval).toMatchObject({ round: 2, status: "PENDING" });
    const rounds = await testDb().approvalRequest.findMany({
      where: { postId: post.id },
      orderBy: { round: "asc" },
    });
    expect(rounds.map((round) => round.status)).toEqual(["CANCELLED", "PENDING"]);
    expect(rounds[1]!.contentHash).not.toBe(rounds[0]!.contentHash);

    // The banned words are checked on the way in, as for every post.
    await testDb().client.update({ where: { id: client.id }, data: { bannedWords: ["cheap"] } });
    const banned = await send("PATCH", `/v1/posts/${post.id}/copy`, team.cookies.editor, {
      copy: { ...after.copy!, caption: "So cheap" },
    });
    expect(banned.statusCode).toBe(422);
  });

  it("is refused for a client's comment sent on, too", async () => {
    const clip = await seedClip();
    const { post } = await posted(clip);
    const made = await send("POST", "/v1/share-links", team.cookies.manager, {
      kind: "APPROVAL",
      campaignId,
      label: "Ahmad at Bayt",
    });
    const { token } = made.json<CreateShareLinkResponse>();
    const row = await testDb().post.findUniqueOrThrow({
      where: { id: post.id },
      include: POST_INCLUDE,
    });
    const answered = await t.app.inject({
      method: "POST",
      url: `/v1/public/review/${token}/posts/${post.id}`,
      headers: browserHeaders(),
      payload: {
        version: reviewVersion(postViewOf(row)),
        decision: "CHANGES_REQUESTED",
        comment: "Please shorten it.",
        reviewerName: "Ahmad",
      },
    });
    expect(answered.statusCode, answered.body).toBe(200);
    const review = await testDb().clientReview.findFirstOrThrow({ where: { postId: post.id } });
    const sent = await send(
      "POST",
      `/v1/client-reviews/${review.id}/handle`,
      team.cookies.manager,
      {
        action: "REQUEST_CHANGES",
        target: "COPY",
      },
    );
    expect(sent.statusCode, sent.body).toBe(409);
    expect(errorOf(sent).message).toMatch(/edit the caption yourself/i);
    // Nothing was lost: the request is still open for the team to set aside.
    const aside = await send(
      "POST",
      `/v1/client-reviews/${review.id}/handle`,
      team.cookies.manager,
      {
        action: "SET_ASIDE",
      },
    );
    expect(aside.statusCode, aside.body).toBe(200);
  });
});
