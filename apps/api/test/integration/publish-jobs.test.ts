import type { Asset, Client } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  CopywriterOutput,
  type GrowthDto,
  type Platform,
  type PublishJobDto,
} from "@enmo/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { scoreIfComplete } from "../../src/learning/scoring";
import { HOUR_MS } from "../../src/lib/clock";
import { currentContentHash } from "../../src/orchestrator/approval-round";
import { lockPost } from "../../src/orchestrator/locks";
import type * as Locks from "../../src/orchestrator/locks";
import { PUBLISH_CANCEL_REASONS } from "../../src/orchestrator/publishing";
import { promoteVaultTake } from "../../src/orchestrator/vault-takes";
import { runPublish } from "../../src/publishing/publish-service";
import { bestSlotOn } from "../../src/publishing/slot-optimizer";
import { buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createUser, type TestUser } from "../helpers/factories";
import { RIYADH, seedPublishPost, type SeedPublishedPostInput } from "../helpers/publish-fixtures";
import { obliterateQueues, queuedJobs, sender } from "../helpers/route-fixtures";

// The real post lock, behind a spy: one test lets a scheduling come in while an edit holds the post.
vi.mock("../../src/orchestrator/locks", async (importOriginal) => {
  const actual = await importOriginal<typeof Locks>();
  return { ...actual, lockPost: vi.fn(actual.lockPost) };
});

/*
 * The publish-job controls behind the calendar (DESIGN §E "calendar"): a drag moves a SCHEDULED
 * job to the best free hour of the new client-local day (the slot optimizer's bestSlotOn, no LLM),
 * a FAILED job is retried (QUEUED with a publish.run for its next attempt), a job that hasn't
 * started publishing, or that failed, is cancelled. Each is MANAGER+, audited, and announced with
 * publish.updated, and the post's status follows its jobs.
 */

/** Monday 1 March 2027, 09:00 in Riyadh. */
const NOW = "2027-03-01T06:00:00.000Z";
/** Tuesday 2 March, 11:00 in Riyadh: Instagram's first peak hour. */
const TUESDAY_1100 = "2027-03-02T08:00:00.000Z";
const WEDNESDAY = "2027-03-03";

let t: TestApp;
let admin: TestUser;
let manager: TestUser;
let cookies: Record<"admin" | "manager" | "editor", CookieHeader>;
let client: Client;
const send = sender(() => t.app);

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  t.clock.set(NOW);
  await obliterateQueues(t.deps);
  admin = await createUser({ role: "ADMIN" });
  manager = await createUser({ role: "MANAGER", name: "Maha" });
  const editor = await createUser({ role: "EDITOR" });
  const now = t.clock.now();
  cookies = {
    admin: await sessionCookieFor(admin, { now }),
    manager: await sessionCookieFor(manager, { now }),
    editor: await sessionCookieFor(editor, { now }),
  };
  client = await createClient({ name: "Qahwa Co", timezone: RIYADH });
});

async function publishEvents(jobId: string) {
  const rows = await testDb().realtimeEvent.findMany({
    where: { type: "publish.updated" },
    orderBy: { id: "asc" },
  });
  return rows
    .map((row) => row.payload)
    .filter((payload) => {
      return (payload as { jobId?: string }).jobId === jobId;
    });
}

async function auditOf(action: string) {
  return testDb().auditLog.findMany({ where: { action } });
}

describe("POST /v1/publish-jobs (schedule)", () => {
  /** An approved post the Publisher left unscheduled (no free slot in its window), with a take. */
  async function unscheduledPost(overrides: Partial<SeedPublishedPostInput> = {}) {
    const seeded = await seedPublishPost({
      createdBy: admin,
      client,
      status: "APPROVED",
      ...overrides,
    });
    await testDb().post.update({
      where: { id: seeded.post.id },
      data: {
        needsAttention: true,
        attentionReason:
          "Not scheduled on Instagram: no free slot is left in the campaign window (2027-03-01 to 2027-03-02); put it on a day on the calendar; Facebook: the same",
      },
    });
    await createAsset({ client, campaignId: seeded.campaignId, postId: seeded.post.id });
    return seeded;
  }

  it("puts each platform the Publisher couldn't place on the teammate's day, answering its flag", async () => {
    const { post } = await unscheduledPost();
    const day = "2027-04-06";
    const expected = await bestSlotOn(
      testDb(),
      { clientId: client.id, platform: "INSTAGRAM", timezone: RIYADH, now: t.clock.now() },
      day,
    );
    // Instagram's first weekday peak, 11:00 in Riyadh, weeks after the campaign window.
    expect(expected?.slotStart).toBe("2027-04-06T08:00:00.000Z");

    const response = await send("POST", "/v1/publish-jobs", cookies.manager, {
      postId: post.id,
      platform: "INSTAGRAM",
      date: day,
    });
    expect(response.statusCode, response.body).toBe(201);
    const job = response.json<PublishJobDto>();
    expect(job).toMatchObject({
      postId: post.id,
      platform: "INSTAGRAM",
      status: "SCHEDULED",
      scheduledFor: expected?.slotStart,
      date: day,
      slotSource: "manual",
      dryRun: true,
      attempts: 0,
    });
    expect(job.slotReason).toContain(`Scheduled on ${day} by Maha, at the day's best free hour.`);
    // Facebook still has nothing scheduled: the post stays flagged.
    const partly = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(partly).toMatchObject({ status: "SCHEDULED", needsAttention: true });

    const facebook = await send("POST", "/v1/publish-jobs", cookies.admin, {
      postId: post.id,
      platform: "FACEBOOK",
      date: day,
    });
    expect(facebook.statusCode, facebook.body).toBe(201);
    const answered = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(answered).toMatchObject({
      status: "SCHEDULED",
      needsAttention: false,
      attentionReason: null,
    });

    const audits = await auditOf(AUDIT_ACTIONS.publishSchedule);
    expect(audits.map((audit) => audit.data)).toEqual([
      expect.objectContaining({ postId: post.id, platform: "INSTAGRAM", date: day }),
      expect.objectContaining({ postId: post.id, platform: "FACEBOOK", date: day }),
    ]);
    expect(await publishEvents(job.id)).toEqual([
      expect.objectContaining({ status: "SCHEDULED", scheduledFor: expected?.slotStart }),
    ]);
  });

  it("puts a platform on a day after the rest of the post went out: LIVE is PUBLISHING again", async () => {
    const { post } = await unscheduledPost({
      status: "LIVE",
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "PUBLISHED",
          scheduledFor: "2027-03-01T05:00:00.000Z",
          attempts: 1,
          publishedAt: new Date("2027-03-01T05:00:05.000Z"),
          liveUrl: "https://dryrun.enmo.marketing/instagram/variant",
        },
      ],
    });
    await testDb().post.update({
      where: { id: post.id },
      data: {
        attentionReason:
          "Not scheduled on Facebook: no free slot is left in the campaign window (2027-03-01 to 2027-03-02); put it on a day on the calendar",
      },
    });
    const response = await send("POST", "/v1/publish-jobs", cookies.manager, {
      postId: post.id,
      platform: "FACEBOOK",
      date: WEDNESDAY,
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<PublishJobDto>()).toMatchObject({
      platform: "FACEBOOK",
      status: "SCHEDULED",
      date: WEDNESDAY,
      slotSource: "manual",
    });
    expect(await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "PUBLISHING",
      needsAttention: false,
      attentionReason: null,
    });
    const postEvents = await testDb().realtimeEvent.findMany({ where: { type: "post.updated" } });
    expect(postEvents.map((row) => row.payload)).toContainEqual(
      expect.objectContaining({ postId: post.id, status: "PUBLISHING" }),
    );
  });

  it("puts a platform whose job was cancelled back on that row, its attempts moving on", async () => {
    const { jobs, post } = await unscheduledPost({
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "CANCELLED",
          scheduledFor: TUESDAY_1100,
          attempts: 2,
          lastError: "Cancelled by Maha",
        },
      ],
    });
    const response = await send("POST", "/v1/publish-jobs", cookies.admin, {
      postId: post.id,
      platform: "INSTAGRAM",
      date: WEDNESDAY,
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<PublishJobDto>()).toMatchObject({
      id: jobs.INSTAGRAM!.id,
      status: "SCHEDULED",
      attempts: 3,
      lastError: null,
      date: WEDNESDAY,
    });
  });

  it("refuses what can't be scheduled, and a day with no free slot", async () => {
    const schedule = (postId: string, platform = "INSTAGRAM", date = WEDNESDAY) =>
      send("POST", "/v1/publish-jobs", cookies.admin, { postId, platform, date });

    const scheduled = await unscheduledPost({
      jobs: [{ platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 }],
    });
    const taken = await schedule(scheduled.post.id);
    expect(taken.statusCode, taken.body).toBe(409);
    expect(taken.json()).toMatchObject({
      error: { message: "This post is already scheduled on Instagram; move that job instead" },
    });
    expect((await schedule(scheduled.post.id, "TIKTOK")).statusCode).toBe(409);
    expect((await schedule(scheduled.post.id, "FACEBOOK", "2027-02-27")).statusCode).toBe(409);

    const pending = await unscheduledPost({ status: "PENDING_APPROVAL", ref: "p2" });
    const notApproved = await schedule(pending.post.id);
    expect(notApproved.statusCode).toBe(409);
    expect(notApproved.json()).toMatchObject({
      error: { message: "Only an approved post can be scheduled; this one is pending approval" },
    });
    // An approved post whose latest round isn't approved is refused for that reason, not as
    // "this one is approved".
    const odd = await unscheduledPost({ ref: "p5" });
    await testDb().approvalRequest.updateMany({
      where: { postId: odd.post.id },
      data: { status: "CANCELLED" },
    });
    const roundCancelled = await schedule(odd.post.id);
    expect(roundCancelled.statusCode).toBe(409);
    expect(roundCancelled.json()).toMatchObject({
      error: {
        message:
          "This post's latest approval round is cancelled, not approved, so it can't be scheduled",
      },
    });
    // A post brought in from outside the app (the client import) stands APPROVED with no round
    // and no variants at all (the Publisher never prepared it): it is approved, its variant for
    // the platform is made from its copy, and it goes on the day like any other.
    await testDb().approvalRequest.deleteMany({ where: { postId: odd.post.id } });
    await testDb().postVariant.deleteMany({ where: { postId: odd.post.id } });
    const noRound = await schedule(odd.post.id);
    expect(noRound.statusCode, noRound.body).toBe(201);
    expect(noRound.json<PublishJobDto>()).toMatchObject({
      postId: odd.post.id,
      platform: "INSTAGRAM",
      status: "SCHEDULED",
      date: WEDNESDAY,
      slotSource: "manual",
    });
    // Its variants are made for all its platforms at once, so the scheduler's approval covers the
    // post as imported and its other platform goes on a day under the same round.
    const made = await testDb().postVariant.findMany({ where: { postId: odd.post.id } });
    expect(made.map((variant) => variant.platform).sort()).toEqual(["FACEBOOK", "INSTAGRAM"]);
    expect(made.every((variant) => variant.caption.length > 0)).toBe(true);
    // A day that has already ended in the client's calendar is refused as such, not as "full".
    const past = await schedule(scheduled.post.id, "FACEBOOK", "2027-02-28");
    expect(past.statusCode).toBe(409);
    expect(past.json()).toMatchObject({
      error: {
        message:
          "2027-02-28 has already passed for this client (it is 2027-03-01 in Asia/Riyadh); pick today or a later day",
      },
    });
    // A scored post is done with.
    const scored = await unscheduledPost({ status: "SCORED", ref: "p4" });
    expect((await schedule(scored.post.id)).statusCode).toBe(409);

    // Checked as the Publisher checks it: no visuals, nothing to publish.
    const bare = await seedPublishPost({ createdBy: admin, client, status: "APPROVED", ref: "p3" });
    const empty = await schedule(bare.post.id);
    expect(empty.statusCode, empty.body).toBe(422);
    expect(empty.json()).toMatchObject({
      error: {
        message:
          "It can't go out on Instagram: the post breaks its publishing rules: The post has no visuals to publish",
      },
    });
    expect((await schedule("nope")).statusCode).toBe(404);
    // The fixture's job and the one the post with no round got; no refusal made one.
    expect(await testDb().publishJob.count()).toBe(2);
  });

  it("leaves the variants of a post approved in the app to the Publisher", async () => {
    // Approved a moment ago: the Publisher's first transaction, which makes every platform's
    // variant and schedules them, hasn't run yet.
    const { post } = await unscheduledPost();
    await testDb().postVariant.deleteMany({ where: { postId: post.id } });
    await testDb().approvalRequest.updateMany({
      where: { postId: post.id },
      data: { contentHash: await currentContentHash(testDb(), post.id) },
    });
    const early = await send("POST", "/v1/publish-jobs", cookies.manager, {
      postId: post.id,
      platform: "INSTAGRAM",
      date: WEDNESDAY,
    });
    expect(early.statusCode, early.body).toBe(409);
    expect(early.json()).toMatchObject({
      error: {
        message: "The Publisher hasn't prepared this post for Instagram yet; try again in a minute",
      },
    });
    // Nothing the Publisher would then skip: the post is still approved, with no variant or job.
    expect(await testDb().postVariant.count({ where: { postId: post.id } })).toBe(0);
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "APPROVED",
    );
  });
});

describe("PATCH /v1/publish-jobs/:id (reschedule)", () => {
  it("moves a scheduled job to the best free hour of the dropped day", async () => {
    const { jobs, post } = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 }],
    });
    const job = jobs.INSTAGRAM!;
    const expected = await bestSlotOn(
      testDb(),
      {
        clientId: client.id,
        platform: "INSTAGRAM",
        timezone: RIYADH,
        now: t.clock.now(),
        excludeJobId: job.id,
      },
      WEDNESDAY,
    );
    // Instagram's first weekday peak, 11:00 in Riyadh.
    expect(expected?.slotStart).toBe("2027-03-03T08:00:00.000Z");

    const response = await send("PATCH", `/v1/publish-jobs/${job.id}`, cookies.manager, {
      date: WEDNESDAY,
    });
    expect(response.statusCode, response.body).toBe(200);
    const moved = response.json<PublishJobDto>();
    expect(moved).toMatchObject({
      id: job.id,
      postId: post.id,
      clientId: client.id,
      status: "SCHEDULED",
      scheduledFor: expected?.slotStart,
      date: WEDNESDAY,
      timezone: RIYADH,
      slotSource: "manual",
    });
    expect(moved.slotReason).toContain(`Moved to ${WEDNESDAY} by Maha`);

    const [audit] = await auditOf(AUDIT_ACTIONS.publishReschedule);
    expect(audit).toMatchObject({
      actorId: manager.id,
      entityType: "PublishJob",
      entityId: job.id,
      data: {
        postId: post.id,
        platform: "INSTAGRAM",
        date: WEDNESDAY,
        from: TUESDAY_1100,
        to: expected?.slotStart,
      },
    });
    expect(await publishEvents(job.id)).toEqual([
      expect.objectContaining({ status: "SCHEDULED", scheduledFor: expected?.slotStart }),
    ]);
  });

  it("keeps the client's other posts on the platform at least 4 hours apart", async () => {
    const first = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "INSTAGRAM", scheduledFor: "2027-03-03T08:00:00.000Z" }],
    });
    const second = await seedPublishPost({
      createdBy: admin,
      client,
      campaignId: first.campaignId,
      ref: "p2",
      jobs: [{ platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 }],
    });

    const response = await send(
      "PATCH",
      `/v1/publish-jobs/${second.jobs.INSTAGRAM!.id}`,
      cookies.admin,
      { date: WEDNESDAY },
    );
    expect(response.statusCode, response.body).toBe(200);
    const moved = response.json<PublishJobDto>();
    expect(moved.date).toBe(WEDNESDAY);
    // The evening peak, 19:00 in Riyadh: 11:00 is taken and 12:00–14:00 are too close to it.
    expect(moved.scheduledFor).toBe("2027-03-03T16:00:00.000Z");
    const gap = Date.parse(moved.scheduledFor) - Date.parse("2027-03-03T08:00:00.000Z");
    expect(gap).toBeGreaterThanOrEqual(4 * HOUR_MS);
  });

  it("refuses a day already holding the client's two posts on the platform", async () => {
    const first = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "INSTAGRAM", scheduledFor: "2027-03-03T08:00:00.000Z" }],
    });
    await seedPublishPost({
      createdBy: admin,
      client,
      campaignId: first.campaignId,
      ref: "p2",
      jobs: [{ platform: "INSTAGRAM", scheduledFor: "2027-03-03T16:00:00.000Z" }],
    });
    const third = await seedPublishPost({
      createdBy: admin,
      client,
      campaignId: first.campaignId,
      ref: "p3",
      jobs: [{ platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 }],
    });

    const response = await send(
      "PATCH",
      `/v1/publish-jobs/${third.jobs.INSTAGRAM!.id}`,
      cookies.manager,
      { date: WEDNESDAY },
    );
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        code: "CONFLICT",
        message: expect.stringContaining("no free Instagram slot") as string,
      },
    });
    const stored = await testDb().publishJob.findUniqueOrThrow({
      where: { id: third.jobs.INSTAGRAM!.id },
    });
    expect(stored.scheduledFor.toISOString()).toBe(TUESDAY_1100);
    expect(await auditOf(AUDIT_ACTIONS.publishReschedule)).toEqual([]);
  });

  it("ignores other clients' posts when finding the hour", async () => {
    const other = await createClient({ name: "Other Co", timezone: RIYADH });
    await seedPublishPost({
      createdBy: admin,
      client: other,
      jobs: [{ platform: "INSTAGRAM", scheduledFor: "2027-03-03T08:00:00.000Z" }],
    });
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 }],
    });
    const response = await send("PATCH", `/v1/publish-jobs/${jobs.INSTAGRAM!.id}`, cookies.admin, {
      date: WEDNESDAY,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<PublishJobDto>().scheduledFor).toBe("2027-03-03T08:00:00.000Z");
  });

  it("refuses a day that has passed", async () => {
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "FACEBOOK", scheduledFor: TUESDAY_1100 }],
    });
    const response = await send("PATCH", `/v1/publish-jobs/${jobs.FACEBOOK!.id}`, cookies.admin, {
      date: "2027-02-27",
    });
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        message:
          "2027-02-27 has already passed for this client (it is 2027-03-01 in Asia/Riyadh); pick today or a later day",
      },
    });
  });

  it.each(["QUEUED", "PUBLISHING", "PUBLISHED", "FAILED", "CANCELLED"] as const)(
    "refuses to move a %s job",
    async (status) => {
      const { jobs } = await seedPublishPost({
        createdBy: admin,
        client,
        jobs: [{ platform: "INSTAGRAM", status, scheduledFor: TUESDAY_1100 }],
      });
      const response = await send(
        "PATCH",
        `/v1/publish-jobs/${jobs.INSTAGRAM!.id}`,
        cookies.admin,
        { date: WEDNESDAY },
      );
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json()).toMatchObject({
        error: { code: "CONFLICT", details: { status } },
      });
    },
  );

  it("is for managers and admins only, and validates the day", async () => {
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 }],
    });
    const url = `/v1/publish-jobs/${jobs.INSTAGRAM!.id}`;
    expect((await send("PATCH", url, cookies.editor, { date: WEDNESDAY })).statusCode).toBe(403);
    expect((await send("PATCH", url, undefined, { date: WEDNESDAY })).statusCode).toBe(401);
    expect((await send("PATCH", url, cookies.admin, { date: "03/03/2027" })).statusCode).toBe(400);
    expect(
      (await send("PATCH", "/v1/publish-jobs/nope", cookies.admin, { date: WEDNESDAY })).statusCode,
    ).toBe(404);
  });
});

describe("POST /v1/publish-jobs/:id/retry", () => {
  it("queues a failed job again for its next attempt, going out now", async () => {
    const { jobs, post } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "FAILED",
      needsAttention: true,
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "FAILED",
          scheduledFor: "2027-02-28T08:00:00.000Z",
          attempts: 3,
          lastError: "Instagram is unavailable (gave up after 3 attempts)",
        },
      ],
    });
    const job = jobs.INSTAGRAM!;

    const response = await send("POST", `/v1/publish-jobs/${job.id}/retry`, cookies.manager);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<PublishJobDto>()).toMatchObject({
      id: job.id,
      status: "QUEUED",
      attempts: 3,
      lastError: null,
      scheduledFor: NOW,
      date: "2027-03-01",
      slotSource: "manual",
      slotReason: "Retried by Maha: publishing now.",
    });

    expect(await queuedJobs(t.deps, "ops")).toEqual([
      {
        id: `publish-${job.id}-run4`,
        name: "publish.run",
        data: { publishJobId: job.id, attempt: 4 },
      },
    ]);
    const stored = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(stored).toMatchObject({
      status: "SCHEDULED",
      needsAttention: false,
      attentionReason: null,
    });
    const [audit] = await auditOf(AUDIT_ACTIONS.publishRetry);
    expect(audit).toMatchObject({
      actorId: manager.id,
      entityId: job.id,
      data: {
        attempt: 4,
        previousError: "Instagram is unavailable (gave up after 3 attempts)",
      },
    });
    expect(await publishEvents(job.id)).toEqual([expect.objectContaining({ status: "QUEUED" })]);
    const postEvents = await testDb().realtimeEvent.findMany({ where: { type: "post.updated" } });
    expect(postEvents.map((row) => row.payload)).toEqual([
      expect.objectContaining({ postId: post.id, status: "SCHEDULED" }),
    ]);
  });

  it("lets a Facebook post whose answer never came back go out again: the teammate checked the Page", async () => {
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "FAILED",
      jobs: [
        {
          platform: "FACEBOOK",
          status: "FAILED",
          scheduledFor: "2027-02-28T08:00:00.000Z",
          attempts: 1,
          lastError: "Facebook may already have the post: …",
          containerId: "FB_MULTI_PHOTO;items=301,302;posting",
        },
      ],
    });
    const job = jobs.FACEBOOK!;
    const response = await send("POST", `/v1/publish-jobs/${job.id}/retry`, cookies.manager);
    expect(response.statusCode, response.body).toBe(200);
    // The staged photos are kept; only the mark that stops a second post is gone.
    const stored = await testDb().publishJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(stored).toMatchObject({ status: "QUEUED", containerId: "FB_MULTI_PHOTO;items=301,302" });
  });

  it("puts a live job whose account was disconnected on the account the client publishes through", async () => {
    const account = await testDb().socialAccount.create({
      data: {
        clientId: client.id,
        platform: "INSTAGRAM",
        externalId: "17841400000000009",
        handle: "qahwa.co",
        accessTokenEnc: t.deps.tokenCipher.encrypt("page-token"),
        status: "ACTIVE",
        isPrimary: true,
      },
    });
    // Connected later, but not chosen to publish: never picked for being the newest.
    await testDb().socialAccount.create({
      data: {
        clientId: client.id,
        platform: "INSTAGRAM",
        externalId: "17841400000000010",
        handle: "other.brand",
        accessTokenEnc: t.deps.tokenCipher.encrypt("other-token"),
        status: "ACTIVE",
      },
    });
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "FAILED",
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "FAILED",
          scheduledFor: "2027-02-28T08:00:00.000Z",
          attempts: 1,
          dryRun: false,
          socialAccountId: null,
        },
      ],
    });
    const response = await send(
      "POST",
      `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/retry`,
      cookies.admin,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<PublishJobDto>()).toMatchObject({
      dryRun: false,
      socialAccountId: account.id,
    });
  });

  it.each(["SCHEDULED", "QUEUED", "PUBLISHING", "PUBLISHED", "CANCELLED"] as const)(
    "refuses to retry a %s job",
    async (status) => {
      const { jobs } = await seedPublishPost({
        createdBy: admin,
        client,
        jobs: [{ platform: "INSTAGRAM", status, scheduledFor: TUESDAY_1100 }],
      });
      const response = await send(
        "POST",
        `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/retry`,
        cookies.admin,
      );
      expect(response.statusCode, response.body).toBe(409);
      expect(await queuedJobs(t.deps, "ops")).toEqual([]);
    },
  );

  it("refuses once the campaign or the client is archived", async () => {
    const seed = () =>
      seedPublishPost({
        createdBy: admin,
        client,
        status: "FAILED",
        jobs: [{ platform: "INSTAGRAM", status: "FAILED", scheduledFor: TUESDAY_1100 }],
      });
    const inCampaign = await seed();
    await testDb().campaign.update({
      where: { id: inCampaign.campaignId },
      data: { status: "ARCHIVED" },
    });
    const campaignRetry = await send(
      "POST",
      `/v1/publish-jobs/${inCampaign.jobs.INSTAGRAM!.id}/retry`,
      cookies.admin,
    );
    expect(campaignRetry.statusCode, campaignRetry.body).toBe(409);
    expect(campaignRetry.json()).toMatchObject({
      error: { message: "The campaign is archived, so nothing of it publishes any more" },
    });

    const ofClient = await seed();
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    const clientRetry = await send(
      "POST",
      `/v1/publish-jobs/${ofClient.jobs.INSTAGRAM!.id}/retry`,
      cookies.admin,
    );
    expect(clientRetry.statusCode, clientRetry.body).toBe(409);
    expect(await queuedJobs(t.deps, "ops")).toEqual([]);
  });

  it("refuses once the post has gone back to approval", async () => {
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "PENDING_APPROVAL",
      jobs: [{ platform: "INSTAGRAM", status: "FAILED", scheduledFor: TUESDAY_1100 }],
    });
    const response = await send(
      "POST",
      `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/retry`,
      cookies.admin,
    );
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json()).toMatchObject({
      error: { details: { postStatus: "PENDING_APPROVAL" } },
    });
  });

  it("is for managers and admins only", async () => {
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "FAILED",
      jobs: [{ platform: "INSTAGRAM", status: "FAILED", scheduledFor: TUESDAY_1100 }],
    });
    const url = `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/retry`;
    expect((await send("POST", url, cookies.editor)).statusCode).toBe(403);
    expect((await send("POST", "/v1/publish-jobs/nope/retry", cookies.admin)).statusCode).toBe(404);
  });
});

describe("POST /v1/publish-jobs/:id/cancel", () => {
  it("cancels a scheduled job, and the post is only approved once none is left", async () => {
    const { jobs, post } = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [
        { platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 },
        { platform: "FACEBOOK", status: "QUEUED", scheduledFor: "2027-03-01T05:00:00.000Z" },
      ],
    });

    const first = await send(
      "POST",
      `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/cancel`,
      cookies.manager,
    );
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json<PublishJobDto>()).toMatchObject({
      status: "CANCELLED",
      lastError: "Cancelled by Maha",
    });
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "SCHEDULED",
    );

    const second = await send(
      "POST",
      `/v1/publish-jobs/${jobs.FACEBOOK!.id}/cancel`,
      cookies.admin,
    );
    expect(second.statusCode, second.body).toBe(200);
    expect(second.json<PublishJobDto>().status).toBe("CANCELLED");
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "APPROVED",
    );

    const audits = await auditOf(AUDIT_ACTIONS.publishCancel);
    expect(audits.map((audit) => audit.data)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ platform: "INSTAGRAM", previousStatus: "SCHEDULED" }),
        expect.objectContaining({ platform: "FACEBOOK", previousStatus: "QUEUED" }),
      ]),
    );
    expect(await publishEvents(jobs.INSTAGRAM!.id)).toEqual([
      expect.objectContaining({ status: "CANCELLED" }),
    ]);
    const postEvents = await testDb().realtimeEvent.findMany({ where: { type: "post.updated" } });
    expect(postEvents.map((row) => row.payload)).toEqual([
      expect.objectContaining({ postId: post.id, status: "APPROVED" }),
    ]);
  });

  it("drops a failed platform: the post goes LIVE on the rest, the failure kept in the audit", async () => {
    const liveUrl = "https://dryrun.enmo.marketing/facebook/variant";
    const error = "Instagram can't take this post: the image is 9:16";
    const { jobs, post } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "FAILED",
      needsAttention: true,
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "FAILED",
          scheduledFor: "2027-03-01T05:00:00.000Z",
          attempts: 1,
          lastError: error,
        },
        {
          platform: "FACEBOOK",
          status: "PUBLISHED",
          scheduledFor: "2027-03-01T04:00:00.000Z",
          attempts: 1,
          publishedAt: new Date("2027-03-01T04:00:05.000Z"),
          liveUrl,
        },
      ],
    });

    const response = await send(
      "POST",
      `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/cancel`,
      cookies.manager,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<PublishJobDto>()).toMatchObject({
      status: "CANCELLED",
      lastError: "Cancelled by Maha",
    });
    expect(await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "LIVE",
      needsAttention: false,
      attentionReason: null,
      liveAt: new Date("2027-03-01T04:00:05.000Z"),
    });
    const [audit] = await auditOf(AUDIT_ACTIONS.publishCancel);
    expect(audit?.data).toMatchObject({ previousStatus: "FAILED", previousError: error });
    // Nothing is queued: a dropped platform stays dropped.
    expect(await queuedJobs(t.deps, "ops")).toEqual([]);
  });

  it("drops the only failed job: the post is approved again, and editable", async () => {
    const { jobs, post } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "FAILED",
      needsAttention: true,
      platforms: ["INSTAGRAM"],
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "FAILED",
          scheduledFor: "2027-03-01T05:00:00.000Z",
          attempts: 3,
          lastError: "Instagram rejected the post",
        },
      ],
    });
    const response = await send(
      "POST",
      `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/cancel`,
      cookies.admin,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "APPROVED",
      needsAttention: false,
    });
    const dto = await send("GET", `/v1/posts/${post.id}`, cookies.admin);
    expect(dto.json<{ editable: boolean }>().editable).toBe(true);
  });

  it("refuses to cancel a retry resuming a container that already reached the platform", async () => {
    const { jobs, post } = await seedPublishPost({
      createdBy: admin,
      client,
      status: "PUBLISHING",
      platforms: ["INSTAGRAM"],
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "QUEUED",
          scheduledFor: "2027-03-01T05:00:00.000Z",
          attempts: 1,
          dryRun: false,
          lastError: "Instagram is unavailable: Meta did not answer POST /v26.0/1789/media_publish",
          containerId: "IG_IMAGE;items=17890000000000001",
        },
      ],
    });
    const response = await send(
      "POST",
      `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/cancel`,
      cookies.admin,
    );
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json()).toMatchObject({
      error: {
        message:
          "This Instagram job is retrying a publish that already reached Instagram, so it can't be cancelled until that settles",
        details: { status: "QUEUED" },
      },
    });
    expect(
      await testDb().publishJob.findUniqueOrThrow({ where: { id: jobs.INSTAGRAM!.id } }),
    ).toMatchObject({
      status: "QUEUED",
      containerId: "IG_IMAGE;items=17890000000000001",
    });
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "PUBLISHING",
    );
    expect(await auditOf(AUDIT_ACTIONS.publishCancel)).toEqual([]);
  });

  it.each(["PUBLISHING", "PUBLISHED", "CANCELLED"] as const)(
    "refuses to cancel a %s job",
    async (status) => {
      const { jobs } = await seedPublishPost({
        createdBy: admin,
        client,
        jobs: [{ platform: "INSTAGRAM", status, scheduledFor: TUESDAY_1100 }],
      });
      const response = await send(
        "POST",
        `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/cancel`,
        cookies.admin,
      );
      expect(response.statusCode, response.body).toBe(409);
      const stored = await testDb().publishJob.findUniqueOrThrow({
        where: { id: jobs.INSTAGRAM!.id },
      });
      expect(stored.status).toBe(status);
    },
  );

  it("is for managers and admins only", async () => {
    const { jobs } = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "INSTAGRAM", scheduledFor: TUESDAY_1100 }],
    });
    const url = `/v1/publish-jobs/${jobs.INSTAGRAM!.id}/cancel`;
    expect((await send("POST", url, cookies.editor)).statusCode).toBe(403);
    expect((await send("POST", "/v1/publish-jobs/nope/cancel", cookies.admin)).statusCode).toBe(
      404,
    );
  });
});

describe("a post brought in standing approved, with no approval round", () => {
  /**
   * As the client import leaves a post: APPROVED with its copy and a take, but no round and no
   * variants (the Publisher never prepared it).
   */
  async function importedPost() {
    const seeded = await seedPublishPost({ createdBy: admin, client, status: "APPROVED" });
    const postId = seeded.post.id;
    await testDb().approvalRequest.deleteMany({ where: { postId } });
    await testDb().postVariant.deleteMany({ where: { postId } });
    const take = await createAsset({ client, campaignId: seeded.campaignId, postId });
    return { post: seeded.post, take };
  }

  async function scheduled(postId: string, platform: Platform = "INSTAGRAM") {
    const response = await send("POST", "/v1/publish-jobs", cookies.manager, {
      postId,
      platform,
      date: WEDNESDAY,
    });
    expect(response.statusCode, response.body).toBe(201);
    return response.json<PublishJobDto>();
  }

  /** A take accepted in the Vault for the post's only place, waiting to go up. */
  function vaultTake(post: { id: string; campaignId: string }) {
    return createAsset({
      client,
      campaignId: post.campaignId,
      postId: post.id,
      isCurrent: false,
      params: { origin: "vault", taskId: null, onTrial: true },
    });
  }

  const roundsOf = async (postId: string) =>
    (await testDb().approvalRequest.findMany({ where: { postId }, orderBy: { round: "asc" } })).map(
      (round) => [round.round, round.status],
    );
  const jobOf = (id: string) => testDb().publishJob.findUniqueOrThrow({ where: { id } });
  const postOf = (id: string) => testDb().post.findUniqueOrThrow({ where: { id } });
  /** The job's run at its slot: what it came to, and why when it didn't go out. */
  const publishAt = async (jobId: string) => {
    await testDb().publishJob.update({ where: { id: jobId }, data: { status: "QUEUED" } });
    const step = await runPublish(t.deps, { publishJobId: jobId, attempt: 1 }, { isLast: false });
    return `${step}${step === "published" ? "" : `: ${(await jobOf(jobId)).lastError}`}`;
  };

  /** The take's master in storage, so a job showing it can really go out. */
  async function stored(take: Asset) {
    const master = await sharp({
      create: { width: take.width!, height: take.height!, channels: 3, background: "#0E7C66" },
    })
      .png()
      .toBuffer();
    await t.deps.storage.put(take.storageKey!, master, "image/png");
  }

  /** A caption edit that fits the post's platforms. */
  function captionEdit(post: { copy: unknown; platforms: readonly Platform[] }, caption: string) {
    const copy = CopywriterOutput.parse(post.copy);
    return {
      copy: {
        ...copy,
        caption,
        platformCaptions: post.platforms.map((platform) => ({ platform, caption })),
      },
    };
  }

  /** The client's chain: one step only an admin signs. */
  const OWNER_SIGN_OFF = {
    steps: [
      { name: "Owner sign-off", approverRoles: ["ADMIN"], approverUserIds: [], minApprovals: 1 },
    ],
  };

  const scheduleAttempt = (postId: string) =>
    send("POST", "/v1/publish-jobs", cookies.manager, {
      postId,
      platform: "INSTAGRAM",
      date: WEDNESDAY,
    });

  it("is approved by whoever schedules it: round 1, over what goes out, on the record", async () => {
    const { post, take } = await importedPost();
    await stored(take);
    const instagram = await scheduled(post.id);

    const [audit] = await auditOf(AUDIT_ACTIONS.publishSchedule);
    expect(audit!.data).toMatchObject({ postId: post.id, platform: "INSTAGRAM", approvedRound: 1 });
    const rounds = await testDb().approvalRequest.findMany({
      where: { postId: post.id },
      include: { decisions: true },
    });
    expect(rounds).toEqual([
      expect.objectContaining({
        round: 1,
        status: "APPROVED",
        contentHash: await currentContentHash(testDb(), post.id),
        resolvedAt: new Date(NOW),
        decisions: [
          expect.objectContaining({
            userId: manager.id,
            decision: "APPROVE",
            auditLogId: audit!.id,
          }),
        ],
      }),
    ]);

    // Its other platform goes on a day under the same approval, which then covers that variant.
    await scheduled(post.id, "FACEBOOK");
    expect(await roundsOf(post.id)).toEqual([[1, "APPROVED"]]);
    const [round] = await testDb().approvalRequest.findMany({ where: { postId: post.id } });
    expect(round!.contentHash).toBe(await currentContentHash(testDb(), post.id));

    // At its slot the guard holds it to that approval, and it goes out.
    expect(await publishAt(instagram.id)).toBe("published");
  });

  it("goes back to approval, off the calendar, when its copy is edited", async () => {
    const { post } = await importedPost();
    const job = await scheduled(post.id);
    const copy = CopywriterOutput.parse(post.copy);

    const edited = await send("PATCH", `/v1/posts/${post.id}/copy`, cookies.editor, {
      copy: {
        ...copy,
        cta: "Order ahead",
        platformCaptions: post.platforms.map((platform) => ({ platform, caption: copy.caption })),
      },
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(await jobOf(job.id)).toMatchObject({
      status: "CANCELLED",
      lastError: PUBLISH_CANCEL_REASONS.copyEdited,
    });
    expect(await roundsOf(post.id)).toEqual([
      [1, "CANCELLED"],
      [2, "PENDING"],
    ]);
    expect((await postOf(post.id)).status).toBe("PENDING_APPROVAL");
  });

  it("goes back to approval, off the calendar, when a Vault take replaces its take", async () => {
    const { post, take } = await importedPost();
    const job = await scheduled(post.id);

    const trial = await vaultTake(post);
    await promoteVaultTake(t.deps, trial.id);
    expect((await testDb().asset.findUniqueOrThrow({ where: { id: take.id } })).isCurrent).toBe(
      false,
    );
    expect(await jobOf(job.id)).toMatchObject({
      status: "CANCELLED",
      lastError: PUBLISH_CANCEL_REASONS.takeReplaced,
    });
    expect(await roundsOf(post.id)).toEqual([
      [1, "CANCELLED"],
      [2, "PENDING"],
    ]);
    expect((await postOf(post.id)).status).toBe("PENDING_APPROVAL");
  });

  it("waits for its re-cut, off the calendar, when the take its platform frames show is replaced", async () => {
    const { post } = await importedPost();
    const job = await scheduled(post.id);
    await createAsset({
      client,
      campaignId: post.campaignId,
      postId: post.id,
      role: "VARIANT_FRAME",
    });

    const trial = await vaultTake(post);
    await promoteVaultTake(t.deps, trial.id);
    expect(await jobOf(job.id)).toMatchObject({
      status: "CANCELLED",
      lastError: PUBLISH_CANCEL_REASONS.takeReplaced,
    });
    // No round covers the frames cut from the old take; the re-cut opens the next one.
    expect(await roundsOf(post.id)).toEqual([[1, "CANCELLED"]]);
    expect((await postOf(post.id)).status).toBe("PENDING_APPROVAL");
  });

  it("is held back at its slot when it was scheduled with no round on record", async () => {
    const { post } = await importedPost();
    const job = await scheduled(post.id);
    // As scheduling it before the scheduler's approval was recorded left it.
    await testDb().approvalRequest.deleteMany({ where: { postId: post.id } });

    expect(await publishAt(job.id)).toBe(`refused: ${PUBLISH_CANCEL_REASONS.approvalWithdrawn}`);
    expect((await jobOf(job.id)).status).toBe("CANCELLED");
    expect(await postOf(post.id)).toMatchObject({
      status: "PENDING_APPROVAL",
      needsAttention: true,
      attentionReason: "The post has no approval round",
    });
    expect(await roundsOf(post.id)).toEqual([[1, "PENDING"]]);
  });

  it("goes through the client's chain when it is edited before anyone schedules it", async () => {
    await testDb().client.update({
      where: { id: client.id },
      data: { approvalChain: OWNER_SIGN_OFF },
    });
    const { post } = await importedPost();
    const edited = await send(
      "PATCH",
      `/v1/posts/${post.id}/copy`,
      cookies.editor,
      captionEdit(post, "Fresh from the oven at seven."),
    );
    expect(edited.statusCode, edited.body).toBe(200);
    // Approved as imported, not as edited: round 1 waits on the client's chain.
    expect((await postOf(post.id)).status).toBe("PENDING_APPROVAL");
    const [round, ...more] = await testDb().approvalRequest.findMany({
      where: { postId: post.id },
    });
    expect(more).toEqual([]);
    expect(round).toMatchObject({ round: 1, status: "PENDING", chain: OWNER_SIGN_OFF });

    // A manager can neither schedule it nor sign the owner's step.
    const refused = await scheduleAttempt(post.id);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({
      error: { message: "Only an approved post can be scheduled; this one is pending approval" },
    });
    const decide = (cookie: CookieHeader) =>
      send("POST", `/v1/approvals/${round!.id}/decision`, cookie, { decision: "APPROVE" });
    expect((await decide(cookies.manager)).statusCode).toBe(403);
    expect((await decide(cookies.admin)).statusCode).toBe(200);
    expect((await postOf(post.id)).status).toBe("APPROVED");
    expect(await testDb().publishJob.count()).toBe(0);
  });

  it("goes back to approval when a Vault take replaces its take before anyone schedules it", async () => {
    const { post } = await importedPost();
    const trial = await vaultTake(post);
    await promoteVaultTake(t.deps, trial.id);
    expect((await postOf(post.id)).status).toBe("PENDING_APPROVAL");
    expect(await roundsOf(post.id)).toEqual([[1, "PENDING"]]);
    expect((await scheduleAttempt(post.id)).statusCode).toBe(409);
  });

  it("waits for its re-cut when the take its platform frames show is replaced before scheduling", async () => {
    const { post } = await importedPost();
    await createAsset({
      client,
      campaignId: post.campaignId,
      postId: post.id,
      role: "VARIANT_FRAME",
    });
    const trial = await vaultTake(post);
    await promoteVaultTake(t.deps, trial.id);
    // The re-cut opens round 1 once the new frames are in; nothing goes on a day meanwhile.
    expect((await postOf(post.id)).status).toBe("PENDING_APPROVAL");
    expect(await roundsOf(post.id)).toEqual([]);
    expect((await scheduleAttempt(post.id)).statusCode).toBe(409);
  });

  it("refuses to schedule it after an edit that landed while the scheduling waited for the post", async () => {
    const { post } = await importedPost();
    const actual = await vi.importActual<typeof Locks>("../../src/orchestrator/locks");
    let scheduling: ReturnType<typeof scheduleAttempt> | undefined;
    vi.mocked(lockPost).mockImplementationOnce(async (tx, postId) => {
      // The edit holds the post; the scheduling comes in now and waits for it.
      await actual.lockPost(tx, postId);
      scheduling = scheduleAttempt(post.id);
      for (let tries = 0; tries < 60; tries += 1) {
        const [waiting] = await testDb().$queryRaw<{ count: bigint }[]>`
          SELECT count(*) AS count FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`;
        if (waiting && waiting.count > 0n) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    });
    const edited = await send(
      "PATCH",
      `/v1/posts/${post.id}/copy`,
      cookies.editor,
      captionEdit(post, "Fresh from the oven at seven."),
    );
    expect(edited.statusCode, edited.body).toBe(200);
    const refused = await scheduling!;
    expect(refused.statusCode, refused.body).toBe(409);
    expect(await testDb().publishJob.count()).toBe(0);
    expect(await roundsOf(post.id)).toEqual([[1, "PENDING"]]);
  });

  it("keeps its other platform schedulable once the first is live and scored", async () => {
    const { post, take } = await importedPost();
    await stored(take);
    const instagram = await scheduled(post.id);
    expect(await publishAt(instagram.id)).toBe("published");
    expect((await postOf(post.id)).status).toBe("LIVE");

    // Instagram's variant is scored: Facebook, still to go out, keeps the post from being done.
    await testDb().postVariant.updateMany({
      where: { postId: post.id, platform: "INSTAGRAM" },
      data: { scoredAt: new Date(NOW) },
    });
    const scored = await testDb().$transaction((tx) => scoreIfComplete(tx, post.id, new Date(NOW)));
    expect(scored).toBeNull();
    expect((await postOf(post.id)).status).toBe("LIVE");
    await scheduled(post.id, "FACEBOOK");
  });

  it("leaves the scheduler's approval out of the first-round approval rate", async () => {
    const { post } = await importedPost();
    await scheduled(post.id);
    const growth = await send("GET", `/v1/dashboard/growth?clientId=${client.id}`, cookies.manager);
    expect(growth.statusCode, growth.body).toBe(200);
    // Approved outside the app: counted as approved, never as passing review the first time.
    expect(growth.json<GrowthDto>()).toMatchObject({ approvedPosts: 1, approvalPassRate: 0 });
  });
});

describe("the publish guard and the post's own status", () => {
  it("never publishes a job whose post went back to approval, whatever its rounds say", async () => {
    const { jobs, post } = await seedPublishPost({
      createdBy: admin,
      client,
      jobs: [{ platform: "INSTAGRAM", status: "QUEUED", scheduledFor: TUESDAY_1100 }],
    });
    await createAsset({ client, postId: post.id });
    // An approved round over exactly what the post holds, but the post itself waits on approval
    // (a hold that missed its job): the job must not go out.
    await testDb().approvalRequest.updateMany({
      where: { postId: post.id },
      data: { contentHash: await currentContentHash(testDb(), post.id) },
    });
    await testDb().post.update({ where: { id: post.id }, data: { status: "PENDING_APPROVAL" } });

    const job = jobs.INSTAGRAM!;
    const step = await runPublish(t.deps, { publishJobId: job.id, attempt: 1 }, { isLast: false });
    const stored = await testDb().publishJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(step, stored.lastError ?? "").toBe("refused");
    expect(stored).toMatchObject({
      status: "CANCELLED",
      lastError: PUBLISH_CANCEL_REASONS.approvalWithdrawn,
      externalId: null,
    });
    expect(await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "PENDING_APPROVAL",
      needsAttention: true,
      attentionReason: "The post is pending approval, not approved",
    });
  });
});
