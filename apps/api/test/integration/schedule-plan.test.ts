import type { Client, Prisma } from "@enmo/db";
import type {
  ApproveScheduleResponse,
  CalendarResponse,
  LearningListResponse,
  PostDto,
  ResultsResponse,
  SchedulePlanResponse,
  ScheduleProposalDto,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EventBatch } from "../../src/orchestrator/events";
import { cancelScheduledForPost } from "../../src/orchestrator/publishing";
import { publishTick, SCHEDULE_REDRIVE_AFTER_MS } from "../../src/publishing/publish-service";
import { schedulePost } from "../../src/publishing/schedule";
import { buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createUser, type TestUser } from "../helpers/factories";
import { RIYADH, seedPublishPost } from "../helpers/publish-fixtures";
import { seedPublished } from "../helpers/results-fixtures";
import { obliterateQueues, queuedJobs, sender } from "../helpers/route-fixtures";

/*
 * The publishing plan (full experience plan, milestone 7): for a client that approves each time,
 * publisher.schedule suggests a time per platform and schedules nothing; a manager approves it
 * (one job, the post SCHEDULED) or changes it (a new version); a post that changes sets its
 * suggestions aside. With the setting off the Publisher schedules at once, as before, and the
 * time is recorded as approved by the setting. Results say where numbers come from; learnings
 * carry their evidence posts.
 */

/** Monday 1 March 2027, 09:00 in Riyadh (UTC+3 all year). */
const NOW = "2027-03-01T06:00:00.000Z";

let t: TestApp;
let admin: TestUser;
let manager: TestUser;
let cookies: Record<"manager" | "editor", CookieHeader>;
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
    manager: await sessionCookieFor(manager, { now }),
    editor: await sessionCookieFor(editor, { now }),
  };
  client = await createClient({ name: "Qahwa Co", timezone: RIYADH, scheduleApproval: true });
});

let posts = 0;

/** An approved post with nothing scheduled, and the Publisher run on it. */
async function suggested(
  platforms: ("INSTAGRAM" | "FACEBOOK")[] = ["INSTAGRAM", "FACEBOOK"],
  campaignId?: string,
) {
  posts += 1;
  const seeded = await seedPublishPost({
    createdBy: admin,
    client,
    platforms,
    status: "APPROVED",
    ref: `p${posts}`,
    ...(campaignId ? { campaignId } : {}),
  });
  // The picture the post publishes: without one the publishing rules refuse it.
  await createAsset({
    client,
    campaignId: seeded.campaignId,
    postId: seeded.post.id,
    role: "SHOT",
  });
  const result = await schedulePost(t.deps, { postId: seeded.post.id, round: 1 });
  return { ...seeded, result };
}

async function plan(query = `clientId=${client.id}`): Promise<SchedulePlanResponse> {
  const response = await send("GET", `/v1/schedule-proposals?${query}`, cookies.editor);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<SchedulePlanResponse>();
}

async function approve(ids: string[], cookie = cookies.manager) {
  return send("POST", "/v1/schedule-proposals/approve", cookie, { ids });
}

async function waitingFor(postId: string): Promise<ScheduleProposalDto[]> {
  return (await plan()).waiting.filter((item) => item.postId === postId);
}

describe("suggested times", () => {
  it("are suggested per platform, with where they came from and how much backs them, and nothing is scheduled", async () => {
    const { post, result } = await suggested();
    expect(result).toMatchObject({ status: "done", scheduled: 0, suggested: 2, unscheduled: 0 });
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "APPROVED",
    );
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(0);

    const waiting = await waitingFor(post.id);
    expect(waiting.map((item) => item.platform).sort()).toEqual(["FACEBOOK", "INSTAGRAM"]);
    for (const item of waiting) {
      expect(item).toMatchObject({
        status: "PROPOSED",
        version: 1,
        timezone: RIYADH,
        confidence: "LOW",
        round: 1,
        createdBy: null,
        decidedBy: null,
        publishJobId: null,
        publishStatus: null,
        dryRun: null,
      });
      expect(["publisher", "optimizer"]).toContain(item.source);
      expect(item.reason.length).toBeGreaterThan(0);
      expect(item.confidenceNote).toMatch(/has been measured yet/);
      expect(item.localTime).toMatch(/^\d{2}:00$/);
      expect(Date.parse(item.slotStart)).toBeGreaterThan(Date.parse(NOW));
    }

    // Run again for the same round (a requeue): the suggestions stand, no new versions.
    await schedulePost(t.deps, { postId: post.id, round: 1 });
    expect(
      (await waitingFor(post.id)).map((item) => `${item.platform} v${item.version}`).sort(),
    ).toEqual(["FACEBOOK v1", "INSTAGRAM v1"]);
  });

  it("show on the calendar as suggestions, with no ghost for those platforms", async () => {
    const { post } = await suggested();
    const response = await send(
      "GET",
      `/v1/calendar?from=2027-03-01&to=2027-03-31&clientId=${client.id}`,
      cookies.editor,
    );
    expect(response.statusCode, response.body).toBe(200);
    const items = response.json<CalendarResponse>().items.filter((item) => item.postId === post.id);
    expect(items.map((item) => item.kind)).toEqual(["proposal", "proposal"]);
    for (const item of items) {
      expect(item).toMatchObject({ confidence: "LOW", createdBy: null });
      if (item.kind === "proposal") expect(item.confidenceNote).toMatch(/measured yet/);
    }

    // The post itself says a time waits for approval on each platform: nothing is scheduled.
    const detail = await send("GET", `/v1/posts/${post.id}`, cookies.editor);
    expect(detail.statusCode, detail.body).toBe(200);
    const waiting = await waitingFor(post.id);
    for (const entry of detail.json<PostDto>().publishing) {
      const time = waiting.find((item) => item.platform === entry.platform);
      expect(entry).toMatchObject({ status: null, jobId: null, suggestedFor: time!.slotStart });
    }
  });

  it("never take a slot another suggestion holds", async () => {
    const first = await suggested(["INSTAGRAM"]);
    const second = await suggested(["INSTAGRAM"], first.campaignId);
    const [a] = await waitingFor(first.post.id);
    const [b] = await waitingFor(second.post.id);
    const apart = Math.abs(Date.parse(a!.slotStart) - Date.parse(b!.slotStart));
    expect(apart).toBeGreaterThanOrEqual(4 * 3_600_000);
  });

  it("aren't paid for again by the publish tick while they wait for a person", async () => {
    const { post } = await suggested();
    // Approved now, with no publisher.schedule job on record: what the re-drive looks for.
    await testDb().post.update({ where: { id: post.id }, data: { approvedAt: t.clock.now() } });
    await obliterateQueues(t.deps);
    t.clock.advance(SCHEDULE_REDRIVE_AFTER_MS + 60_000);
    expect((await publishTick(t.deps)).redriven).toBe(0);
    expect((await queuedJobs(t.deps)).filter((job) => job.name === "publisher.schedule")).toEqual(
      [],
    );
  });

  it("report the client's checks: accounts, test publishing, posts by where they stand", async () => {
    await suggested();
    const { readiness } = await plan();
    expect(readiness).toMatchObject({
      client: { id: client.id, name: "Qahwa Co" },
      timezone: RIYADH,
      scheduleApproval: true,
      requireClientApproval: false,
      clientApprovalOwed: 0,
      posts: { waitingForTime: 1, scheduled: 0 },
    });
    for (const account of readiness.accounts) {
      expect(account).toMatchObject({ state: "none", account: null, mode: "test" });
    }
  });
});

describe("approving a suggested time", () => {
  it("makes one job at that time, the post SCHEDULED, once, and only for a manager", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [proposal] = await waitingFor(post.id);

    const editor = await approve([proposal!.id], cookies.editor);
    expect(editor.statusCode, editor.body).toBe(403);

    // Two approvals at once: one job.
    const [one, two] = await Promise.all([approve([proposal!.id]), approve([proposal!.id])]);
    const outcomes = [one, two]
      .map((response) => response.json<ApproveScheduleResponse>().results[0]!.outcome)
      .sort();
    expect(outcomes).toEqual(["already", "approved"]);

    const jobs = await testDb().publishJob.findMany({ where: { variant: { postId: post.id } } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ status: "SCHEDULED", slotSource: proposal!.source });
    expect(jobs[0]!.scheduledFor.toISOString()).toBe(proposal!.slotStart);
    expect(jobs[0]!.slotReason).toMatch(/Approved by Maha\.$/);
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "SCHEDULED",
    );

    const after = await plan();
    expect(after.waiting.filter((item) => item.postId === post.id)).toEqual([]);
    expect(after.approved.find((item) => item.id === proposal!.id)).toMatchObject({
      status: "APPROVED",
      decidedBy: { name: "Maha" },
      publishJobId: jobs[0]!.id,
    });
    expect(
      await testDb().auditLog.count({
        where: { action: "publish.schedule_approve", entityId: proposal!.id },
      }),
    ).toBe(1);
  });

  it("is refused, with the reason, while the client's own approval is owed", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [proposal] = await waitingFor(post.id);
    await testDb().client.update({
      where: { id: client.id },
      data: { requireClientApproval: true },
    });
    const response = await approve([proposal!.id]);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<ApproveScheduleResponse>().results[0]).toMatchObject({
      outcome: "refused",
      message:
        "This client approves each post before it is scheduled, and hasn't approved this one yet",
      proposal: { status: "PROPOSED" },
    });
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(0);
  });

  it("is refused, and the time set aside, when the post changed after it was suggested", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [proposal] = await waitingFor(post.id);
    await testDb().approvalRequest.updateMany({
      where: { postId: post.id },
      data: { contentHash: "changed-since" },
    });
    const [result] = (await approve([proposal!.id])).json<ApproveScheduleResponse>().results;
    expect(result).toMatchObject({
      outcome: "refused",
      proposal: {
        status: "SUPERSEDED",
        supersededReason: "Set aside: the post changed after this time was suggested",
      },
    });
    expect(result!.message).toMatch(/^The post changed after this time was suggested/);
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(0);
  });

  it("is refused once the time has passed", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [proposal] = await waitingFor(post.id);
    t.clock.set(new Date(Date.parse(proposal!.slotStart) - 10 * 60_000).toISOString());
    const [result] = (await approve([proposal!.id])).json<ApproveScheduleResponse>().results;
    expect(result).toMatchObject({ outcome: "refused" });
    expect(result!.message).toMatch(/is too soon or has passed; change it to a later time$/);
  });

  it("goes for each id on its own: one refused doesn't stop the others", async () => {
    const { post } = await suggested();
    const ids = (await waitingFor(post.id)).map((item) => item.id);
    const response = await approve([...ids, "cmissingmissingmissing00"]);
    const results = response.json<ApproveScheduleResponse>().results;
    expect(results.map((result) => result.outcome)).toEqual(["approved", "approved", "refused"]);
    expect(results[2]).toMatchObject({ proposal: null });
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(2);
  });
});

describe("changing a suggested time", () => {
  it("makes a new version at the person's time, sets the old one aside, and only that one can be approved", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [first] = await waitingFor(post.id);
    const response = await send(
      "POST",
      `/v1/schedule-proposals/${first!.id}/change`,
      cookies.manager,
      { date: "2027-03-04", time: "19:30", note: "After the evening rush" },
    );
    expect(response.statusCode, response.body).toBe(200);
    const changed = response.json<ScheduleProposalDto>();
    expect(changed).toMatchObject({
      version: 2,
      status: "PROPOSED",
      source: "manual",
      confidence: null,
      localDate: "2027-03-04",
      localTime: "19:30",
      slotStart: "2027-03-04T16:30:00.000Z",
      reason: "Maha: After the evening rush",
      createdBy: { name: "Maha" },
    });
    const old = await testDb().scheduleProposal.findUniqueOrThrow({ where: { id: first!.id } });
    expect(old).toMatchObject({ status: "SUPERSEDED" });
    expect(old.supersededReason).toMatch(/^Set aside: Maha changed it to Thu 4 Mar 19:30$/);

    const stale = (await approve([first!.id])).json<ApproveScheduleResponse>().results[0];
    expect(stale).toMatchObject({ outcome: "refused" });
    expect(stale!.message).toMatch(/^This time was set aside \(Maha changed it to/);

    // The calendar names who chose it; a time a person chose has no confidence to explain.
    const calendar = await send(
      "GET",
      `/v1/calendar?from=2027-03-01&to=2027-03-31&clientId=${client.id}`,
      cookies.editor,
    );
    const shown = calendar
      .json<CalendarResponse>()
      .items.find((item) => item.kind === "proposal" && item.id === changed.id);
    expect(shown).toMatchObject({
      version: 2,
      confidence: null,
      confidenceNote: null,
      createdBy: { name: "Maha" },
    });

    const [ok] = (await approve([changed.id])).json<ApproveScheduleResponse>().results;
    expect(ok).toMatchObject({ outcome: "approved" });
    const job = await testDb().publishJob.findFirstOrThrow({
      where: { variant: { postId: post.id } },
    });
    expect(job).toMatchObject({ slotSource: "manual" });
    expect(job.scheduledFor.toISOString()).toBe("2027-03-04T16:30:00.000Z");
  });

  it("refuses a time too soon, a taken one, a time that doesn't exist, and an editor", async () => {
    const one = await suggested(["INSTAGRAM"]);
    const two = await suggested(["INSTAGRAM"], one.campaignId);
    const [a] = await waitingFor(one.post.id);
    const [b] = await waitingFor(two.post.id);
    const change = (id: string, date: string, time: string, cookie = cookies.manager) =>
      send("POST", `/v1/schedule-proposals/${id}/change`, cookie, { date, time });

    expect((await change(a!.id, "2027-03-04", "19:30", cookies.editor)).statusCode).toBe(403);
    const soon = await change(a!.id, "2027-03-01", "09:10");
    expect(soon.statusCode, soon.body).toBe(409);

    // b's own time, for a: another suggestion holds it.
    const taken = await change(a!.id, b!.localDate, b!.localTime);
    expect(taken.statusCode, taken.body).toBe(409);
    expect(taken.json<{ error: { message: string } }>().error.message).toMatch(
      /posts on one platform go out at least 4 hours apart/,
    );

    // Berlin's clocks skip 02:00–03:00 on 28 March 2027 (a time is read in the client's zone).
    await testDb().client.update({ where: { id: client.id }, data: { timezone: "Europe/Berlin" } });
    const gap = await change(a!.id, "2027-03-28", "02:30");
    expect(gap.statusCode, gap.body).toBe(409);
    expect(gap.json<{ error: { message: string } }>().error.message).toMatch(
      /doesn't exist in Europe\/Berlin/,
    );
  });
});

describe("a post that changes", () => {
  it("sets its waiting times aside with the reason", async () => {
    const { post } = await suggested();
    await testDb().$transaction((tx) =>
      cancelScheduledForPost(tx, new EventBatch(), post.id, "copyEdited"),
    );
    const rows = await testDb().scheduleProposal.findMany({ where: { postId: post.id } });
    expect(rows.map((row) => `${row.status}: ${row.supersededReason}`)).toEqual([
      "SUPERSEDED: Set aside: the copy was edited after approval",
      "SUPERSEDED: Set aside: the copy was edited after approval",
    ]);
  });

  it("sets them aside when the campaign is archived", async () => {
    const { post, campaignId } = await suggested(["INSTAGRAM"]);
    const archived = await send("POST", `/v1/campaigns/${campaignId}/archive`, cookies.manager);
    expect([200, 204]).toContain(archived.statusCode);
    const rows = await testDb().scheduleProposal.findMany({ where: { postId: post.id } });
    expect(rows.map((row) => row.status)).toEqual(["SUPERSEDED"]);
  });
});

describe("a client whose times aren't approved first", () => {
  it("is scheduled at once, and the time recorded as approved by the setting", async () => {
    await testDb().client.update({ where: { id: client.id }, data: { scheduleApproval: false } });
    const { post, result } = await suggested(["INSTAGRAM"]);
    expect(result).toMatchObject({ status: "done", scheduled: 1, suggested: 0 });
    const job = await testDb().publishJob.findFirstOrThrow({
      where: { variant: { postId: post.id } },
    });
    const { approved, waiting, readiness } = await plan();
    expect(readiness.scheduleApproval).toBe(false);
    expect(waiting).toEqual([]);
    expect(approved).toHaveLength(1);
    expect(approved[0]).toMatchObject({
      status: "APPROVED",
      decidedBy: null,
      decidedBySetting: true,
      movedFrom: null,
      publishJobId: job.id,
      slotStart: job.scheduledFor.toISOString(),
    });
  });

  it("is switched by a manager, not an editor", async () => {
    const editor = await send("PATCH", `/v1/clients/${client.id}`, cookies.editor, {
      scheduleApproval: false,
    });
    expect(editor.statusCode).toBe(403);
    const ok = await send("PATCH", `/v1/clients/${client.id}`, cookies.manager, {
      scheduleApproval: false,
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json<{ scheduleApproval: boolean }>().scheduleApproval).toBe(false);
  });
});

describe("results and learnings", () => {
  it("say where numbers come from, label test numbers, and narrow to a campaign", async () => {
    const one = await seedPublished({
      createdBy: admin,
      client,
      ref: "p1",
      publishedAt: new Date("2027-02-20T15:00:00Z"),
      captures: [{ ageHours: 72, rate: 0.04 }],
    });
    await seedPublished({
      createdBy: admin,
      client,
      ref: "p2",
      publishedAt: new Date("2027-02-21T15:00:00Z"),
      captures: [{ ageHours: 24, rate: 0.03 }],
    });
    const all = await send("GET", `/v1/results?clientId=${client.id}`, cookies.manager);
    expect(all.statusCode, all.body).toBe(200);
    const body = all.json<ResultsResponse>();
    expect(body).toMatchObject({ campaign: null, testPosts: 2 });
    expect(body.lastCapturedAt).toBe("2027-02-23T15:00:00.000Z");
    expect(body.posts.map((post) => post.source)).toEqual(["synthetic", "synthetic"]);

    const narrowed = await send(
      "GET",
      `/v1/results?clientId=${client.id}&campaignId=${one.campaignId}`,
      cookies.manager,
    );
    expect(narrowed.statusCode, narrowed.body).toBe(200);
    const only = narrowed.json<ResultsResponse>();
    expect(only.campaign?.id).toBe(one.campaignId);
    expect(only.posts.map((post) => post.ref)).toEqual(["p1"]);

    const other = await createClient({ name: "Other" });
    const foreign = await send(
      "GET",
      `/v1/results?clientId=${other.id}&campaignId=${one.campaignId}`,
      cookies.manager,
    );
    expect(foreign.statusCode).toBe(404);
  });

  it("learnings carry the posts they are based on", async () => {
    const one = await seedPublished({
      createdBy: admin,
      client,
      ref: "p1",
      hook: "Cold brew at dawn",
      publishedAt: new Date("2027-02-20T15:00:00Z"),
    });
    await testDb().post.update({
      where: { id: one.postId },
      data: { liveAt: new Date("2027-02-20T15:00:00Z") },
    });
    await testDb().learningLog.create({
      data: {
        clientId: client.id,
        takeaway: "Fast hooks win",
        recommendation: "Land the hook by 1s",
        metric: "hook_sec",
        direction: "lower",
        threshold: 1.2,
        claimedLift: 2,
        computedLift: 1.8,
        confidence: "MEDIUM",
        evidencePostIds: [one.postId, "gone-post"],
        appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL"] },
      },
    });
    const response = await send(
      "GET",
      `/v1/dashboard/learnings?clientId=${client.id}`,
      cookies.manager,
    );
    expect(response.statusCode, response.body).toBe(200);
    const [learning] = response.json<LearningListResponse>().items;
    const campaign = await testDb().campaign.findUniqueOrThrow({ where: { id: one.campaignId } });
    expect(learning!.evidence).toEqual([
      {
        postId: one.postId,
        ref: "p1",
        title: "Cold brew at dawn",
        campaign: { id: one.campaignId, name: campaign.name },
        type: "REEL",
        liveAt: "2027-02-20T15:00:00.000Z",
        // The fixture's job went out as a dry run: its numbers are test numbers.
        liveUrl: null,
        testOnly: true,
        score: null,
      },
    ]);

    // Where test results are switched off (a production server), a post only ever tested is
    // no evidence: its numbers are test numbers.
    const production = await buildTestApp({ env: { SHOW_SIMULATED_RESULTS: "false" } });
    try {
      const hidden = await sender(() => production.app)(
        "GET",
        `/v1/dashboard/learnings?clientId=${client.id}`,
        cookies.manager,
      );
      expect(hidden.statusCode, hidden.body).toBe(200);
      expect(hidden.json<LearningListResponse>().items[0]!.evidence).toEqual([]);
    } finally {
      await production.close();
    }
  });
});

describe("around a waiting time", () => {
  it("gives way to a teammate who puts the platform on a day from the calendar", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [waiting] = await waitingFor(post.id);
    const response = await send("POST", "/v1/publish-jobs", cookies.manager, {
      postId: post.id,
      platform: "INSTAGRAM",
      date: "2027-03-05",
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(await waitingFor(post.id)).toEqual([]);
    const old = await testDb().scheduleProposal.findUniqueOrThrow({ where: { id: waiting!.id } });
    expect(old).toMatchObject({ status: "SUPERSEDED" });
    expect(old.supersededReason).toBe("Set aside: Maha put it on the calendar on 2027-03-05");
    const detail = await send("GET", `/v1/posts/${post.id}`, cookies.editor);
    expect(detail.json<PostDto>().publishing[0]).toMatchObject({
      status: "SCHEDULED",
      suggestedFor: null,
    });
  });

  it("isn't suggested again, or paid for again, when the Publisher runs once more", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const runs = await testDb().agentRun.count();
    expect(runs).toBeGreaterThan(0);
    const again = await schedulePost(t.deps, { postId: post.id, round: 1 });
    expect(again).toMatchObject({ status: "done", scheduled: 0, suggested: 0 });
    expect(await testDb().agentRun.count()).toBe(runs);

    // Switched off since: the time already waiting still waits for a person, never scheduled by
    // a re-run (a client's approval coming in, say).
    await testDb().client.update({ where: { id: client.id }, data: { scheduleApproval: false } });
    await schedulePost(t.deps, { postId: post.id, round: 1 });
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(0);

    // Not seen before the Publisher ran (as if suggested in the meantime): the commit, under the
    // post's lock, still leaves it for a person. The client below hides it from that first read.
    let hidden = 0;
    const real = t.deps.prisma;
    const blind = new Proxy(real, {
      get(target, key) {
        if (key === "scheduleProposal") {
          const model = target.scheduleProposal;
          return new Proxy(model, {
            get(delegate, method) {
              if (method !== "findMany") return Reflect.get(delegate, method) as unknown;
              return (args: Prisma.ScheduleProposalFindManyArgs) => {
                if (args.where?.round === undefined) return delegate.findMany(args);
                hidden += 1;
                return Promise.resolve([]);
              };
            },
          });
        }
        const value = Reflect.get(target, key) as unknown;
        return typeof value === "function" ? (value as () => unknown).bind(target) : value;
      },
    });
    await schedulePost({ ...t.deps, prisma: blind }, { postId: post.id, round: 1 });
    expect(hidden).toBe(1);
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(0);
    expect((await waitingFor(post.id)).map((item) => item.version)).toEqual([1]);
  });

  it("flags the post once its times run out before anyone approved them, and later times answer it", async () => {
    const { post } = await suggested();
    const waiting = await waitingFor(post.id);
    expect(waiting.map((item) => item.tooSoon)).toEqual([false, false]);
    // Ten minutes before the later of the two times: inside the lead for both.
    const last = Math.max(...waiting.map((item) => Date.parse(item.slotStart)));
    t.clock.set(new Date(last - 10 * 60_000).toISOString());
    expect((await waitingFor(post.id)).map((item) => item.tooSoon)).toEqual([true, true]);

    expect((await publishTick(t.deps)).suggestionsPassed).toBe(1);
    const flagged = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(flagged.needsAttention).toBe(true);
    expect(flagged.attentionReason).toMatch(
      /^Suggested time ran out: the time suggested for (Instagram and Facebook|Facebook and Instagram) wasn't approved in time; change it to a later time in the publishing plan$/,
    );
    // Once: a flagged post isn't flagged again.
    expect((await publishTick(t.deps)).suggestionsPassed).toBe(0);

    const change = (id: string, time: string) =>
      send("POST", `/v1/schedule-proposals/${id}/change`, cookies.manager, {
        date: "2027-03-20",
        time,
      });
    // One later time: the other has still run out, so the flag stands.
    expect((await change(waiting[0]!.id, "13:30")).statusCode).toBe(200);
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).needsAttention).toBe(
      true,
    );
    // Both: answered.
    expect((await change(waiting[1]!.id, "19:30")).statusCode).toBe(200);
    const answered = await testDb().post.findUniqueOrThrow({ where: { id: post.id } });
    expect(answered).toMatchObject({ needsAttention: false, attentionReason: null });
  });

  it("flags a post whose other platform is scheduled already, when its own time runs out", async () => {
    const { post } = await suggested();
    const waiting = await waitingFor(post.id);
    const instagram = waiting.find((item) => item.platform === "INSTAGRAM")!;
    const facebook = waiting.find((item) => item.platform === "FACEBOOK")!;
    expect((await approve([instagram.id])).statusCode).toBe(200);
    expect((await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "SCHEDULED",
    );
    t.clock.set(new Date(Date.parse(facebook.slotStart) - 10 * 60_000).toISOString());
    expect((await publishTick(t.deps)).suggestionsPassed).toBe(1);
    expect(
      (await testDb().post.findUniqueOrThrow({ where: { id: post.id } })).attentionReason,
    ).toBe(
      "Suggested time ran out: the time suggested for Facebook wasn't approved in time; change it to a later time in the publishing plan",
    );
  });

  it("stands or falls alone when something of ours goes wrong approving another", async () => {
    const one = await suggested(["INSTAGRAM"]);
    const two = await suggested(["FACEBOOK"], one.campaignId);
    const [a] = await waitingFor(one.post.id);
    const [b] = await waitingFor(two.post.id);
    const failing = vi
      .spyOn(t.deps.prisma, "$transaction")
      .mockRejectedValueOnce(new Error("deadlock detected"));
    let response;
    try {
      response = await approve([a!.id, b!.id]);
    } finally {
      failing.mockRestore();
    }
    expect(response.statusCode, response.body).toBe(200);
    const results = response.json<ApproveScheduleResponse>().results;
    expect(results.map((result) => result.outcome)).toEqual(["refused", "approved"]);
    expect(results[0]!.message).toMatch(/^Something went wrong on our side/);
    expect(results[0]!.proposal).toMatchObject({ status: "PROPOSED" });
    expect(await testDb().publishJob.count({ where: { variant: { postId: one.post.id } } })).toBe(
      0,
    );
    expect(await testDb().publishJob.count({ where: { variant: { postId: two.post.id } } })).toBe(
      1,
    );
  });

  it("is read, and changed, in the client's time zone as it is now", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [before] = await waitingFor(post.id);
    await testDb().client.update({ where: { id: client.id }, data: { timezone: "UTC" } });
    const [after] = await waitingFor(post.id);
    expect(after).toMatchObject({
      timezone: "UTC",
      slotStart: before!.slotStart,
      localTime: before!.slotStart.slice(11, 16),
    });
    const changed = await send(
      "POST",
      `/v1/schedule-proposals/${before!.id}/change`,
      cookies.manager,
      { date: "2027-03-04", time: "19:30" },
    );
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json<ScheduleProposalDto>()).toMatchObject({
      slotStart: "2027-03-04T19:30:00.000Z",
      timezone: "UTC",
      localTime: "19:30",
    });
  });

  it("once approved and moved on the calendar, says what it was approved for", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [waiting] = await waitingFor(post.id);
    expect((await approve([waiting!.id])).statusCode).toBe(200);
    const job = await testDb().publishJob.findFirstOrThrow({
      where: { variant: { postId: post.id } },
    });
    const moved = await send("PATCH", `/v1/publish-jobs/${job.id}`, cookies.manager, {
      date: "2027-03-12",
    });
    expect(moved.statusCode, moved.body).toBe(200);
    const [row] = (await plan()).approved.filter((item) => item.postId === post.id);
    expect(row).toMatchObject({
      decidedBy: { name: "Maha" },
      decidedBySetting: false,
      movedFrom: waiting!.slotStart,
      localDate: "2027-03-12",
      // Where its job stands now: scheduled, as a test run (no account is connected).
      publishStatus: "SCHEDULED",
      dryRun: true,
    });
  });

  it("is refused when the post can't go out as it stands", async () => {
    const { post } = await suggested(["INSTAGRAM"]);
    const [waiting] = await waitingFor(post.id);
    // A banned word added after the time was suggested: the fixture's caption is "Cold brew".
    await testDb().client.update({ where: { id: client.id }, data: { bannedWords: ["brew"] } });
    const [result] = (await approve([waiting!.id])).json<ApproveScheduleResponse>().results;
    expect(result).toMatchObject({ outcome: "refused" });
    expect(result!.message).toMatch(/^It can't go out on Instagram: /);
    expect(await testDb().publishJob.count({ where: { variant: { postId: post.id } } })).toBe(0);
  });

  it("can't be changed, and isn't listed, once its campaign is archived", async () => {
    const { post, campaignId } = await suggested(["INSTAGRAM"]);
    const [waiting] = await waitingFor(post.id);
    // As if the archive's own clean-up missed it (a change committing at that moment).
    await testDb().campaign.update({ where: { id: campaignId }, data: { status: "ARCHIVED" } });
    const response = await send(
      "POST",
      `/v1/schedule-proposals/${waiting!.id}/change`,
      cookies.manager,
      { date: "2027-03-20", time: "19:30" },
    );
    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { message: string } }>().error.message).toMatch(
      /campaign is archived/,
    );
    expect(await waitingFor(post.id)).toEqual([]);
  });
});
