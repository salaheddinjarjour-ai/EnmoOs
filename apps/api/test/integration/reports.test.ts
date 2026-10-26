import type { Client } from "@enmo/db";
import {
  type CreateShareLinkResponse,
  type PublicReportResponse,
  type ReportDto,
  type ReportListResponse,
  type ResultsResponse,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Deps } from "../../src/deps";
import { reportBuildProcessor } from "../../src/jobs/processors/report-build";
import { tickReportsProcessor } from "../../src/jobs/processors/tick-reports";
import { EDIT_KEPT_NOTE, SUMMARY_FAILED_NOTE } from "../../src/services/report-build";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { seedBaseline, seedPublished } from "../helpers/results-fixtures";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  sender,
  type Team,
} from "../helpers/route-fixtures";

/*
 * Client reports (Phase 2, unit E): POST /v1/reports and its report.build job, editing and marking
 * a report ready or sent, the daily tick that builds last month's, and the page a client opens
 * through a REPORT share link (/public/report/:token).
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);

/** 5 November 2026, midday in Riyadh (UTC+3 all year). */
const NOW = new Date("2026-11-05T09:00:00Z");
const OCTOBER = { periodStart: "2026-10-01", periodEnd: "2026-10-31" };

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  await obliterateQueues(t.deps);
  t.clock.set(NOW);
  team = await createTeam();
});

const job = (name: string, data: object) => ({ name, data, attemptsMade: 0, opts: {} });
const at = (iso: string) => new Date(iso);

/** An October of posts for a Riyadh client: three measured, one without numbers yet. */
async function barada(): Promise<Client> {
  const client = await createClient({ name: "Barada Pack", timezone: "Asia/Riyadh" });
  await seedBaseline(client, "INSTAGRAM", 0.04);
  await seedBaseline(client, "TIKTOK", 0.05);
  const make = (ref: string, publishedAt: string, extra: object = {}) =>
    seedPublished({
      createdBy: team.manager,
      client,
      ref,
      publishedAt: at(publishedAt),
      ...extra,
    });
  await make("p1", "2026-10-03T09:00:00Z", {
    hook: "The box that folds itself",
    captures: [{ ageHours: 72, rate: 0.1, views: 5000, reach: 3000 }],
  });
  await make("p2", "2026-10-10T09:00:00Z", {
    type: "TIKTOK",
    platform: "TIKTOK",
    hook: "Folded in a minute",
    captures: [{ ageHours: 24, rate: 0.05, views: 2000, reach: 1500 }],
  });
  await make("p3", "2026-10-20T09:00:00Z", {
    type: "CAROUSEL",
    hook: "Eight colours",
    captures: [{ ageHours: 168, rate: 0.03, views: 900, reach: 700 }],
  });
  await make("p4", "2026-10-28T09:00:00Z");
  return client;
}

async function request(clientId: string, period = OCTOBER, as: keyof Team["cookies"] = "manager") {
  return send("POST", "/v1/reports", team.cookies[as], { clientId, ...period });
}

async function requested(clientId: string, period = OCTOBER): Promise<ReportDto> {
  const response = await request(clientId, period);
  expect(response.statusCode, response.body).toBe(202);
  return response.json<ReportDto>();
}

async function build(reportId: string, app: TestApp = t) {
  return reportBuildProcessor(job("report.build", { reportId }), app.deps);
}

async function reportOf(id: string, as: keyof Team["cookies"] = "manager"): Promise<ReportDto> {
  const response = await send("GET", `/v1/reports/${id}`, team.cookies[as]);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ReportDto>();
}

const patch = (id: string, payload: object, as: keyof Team["cookies"] = "manager") =>
  send("PATCH", `/v1/reports/${id}`, team.cookies[as], payload);

describe("POST /v1/reports", () => {
  it("makes a draft for the period and queues its build", async () => {
    const client = await barada();
    const report = await requested(client.id);

    expect(report).toMatchObject({
      client: { id: client.id, name: "Barada Pack" },
      ...OCTOBER,
      title: "October 2026 report",
      status: "DRAFT",
      summary: "",
      sentAt: null,
      createdBy: { id: team.manager.id },
      data: { state: "QUEUED", error: null, builtAt: null, timezone: "Asia/Riyadh" },
    });
    expect(await queuedJobs(t.deps)).toEqual([
      { id: `report-${report.id}`, name: "report.build", data: { reportId: report.id } },
    ]);
  });

  it("lists at most 200 reports, the newest period first", async () => {
    const client = await createClient({ name: "Barada Pack" });
    const original = await requested(client.id);
    const row = await testDb().clientReport.findUniqueOrThrow({ where: { id: original.id } });
    // 205 later periods (one day each, from 2027), so the original is the oldest of 206.
    const day = (n: number) => new Date(Date.UTC(2027, 0, 1 + n));
    await testDb().clientReport.createMany({
      data: Array.from({ length: 205 }, (_, n) => ({
        clientId: client.id,
        periodStart: day(n),
        periodEnd: day(n),
        title: row.title,
        data: row.data as object,
      })),
    });

    const response = await send("GET", `/v1/reports?clientId=${client.id}`, team.cookies.manager);
    expect(response.statusCode, response.body).toBe(200);
    const listed = response.json<{ items: ReportDto[] }>().items;
    expect(listed).toHaveLength(200);
    expect(listed[0]!.periodEnd).toBe("2027-07-24");
    expect(listed.map((report) => report.id)).not.toContain(original.id);
    const ends = listed.map((report) => report.periodEnd);
    expect(ends).toEqual([...ends].sort().reverse());
  });

  it("builds a period once: asking again refreshes the draft", async () => {
    const client = await barada();
    const first = await requested(client.id);
    await build(first.id);
    expect((await patch(first.id, { summary: "Edited by hand." })).statusCode).toBe(200);
    expect((await patch(first.id, { status: "READY" })).statusCode).toBe(200);

    t.clock.advance(60_000);
    const again = await requested(client.id);
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ status: "DRAFT", data: { state: "QUEUED" } });
    expect(await testDb().clientReport.count({ where: { clientId: client.id } })).toBe(1);
    expect((await queuedJobs(t.deps)).map((queued) => queued.id).sort()).toEqual(
      [`report-${first.id}`, `report-${first.id}-again-${t.clock.now().getTime()}`].sort(),
    );

    // Building it replaces the summary with a fresh one.
    await build(first.id);
    expect((await reportOf(first.id)).summary).toContain("Barada Pack published 4 posts");
  });

  it("never rebuilds a report that was sent", async () => {
    const client = await barada();
    const report = await requested(client.id);
    await build(report.id);
    await patch(report.id, { status: "READY" });
    const sent = await patch(report.id, { status: "SENT" });
    expect(sent.statusCode, sent.body).toBe(200);
    await obliterateQueues(t.deps);

    const again = await request(client.id);
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: "CONFLICT" } });
    expect(await queuedJobs(t.deps)).toEqual([]);

    // Not even a stray report.build touches it.
    const before = await testDb().clientReport.findUniqueOrThrow({ where: { id: report.id } });
    await testDb().clientReport.update({ where: { id: report.id }, data: { summary: "As sent." } });
    expect(await build(report.id)).toEqual({ skipped: "the report was already sent" });
    const after = await testDb().clientReport.findUniqueOrThrow({ where: { id: report.id } });
    expect(after).toMatchObject({ summary: "As sent.", status: "SENT", data: before.data });
  });

  it("is for a manager, for days that have happened, and for a client that exists", async () => {
    const client = await createClient({ timezone: "Asia/Riyadh" });
    expect((await request(client.id, OCTOBER, "editor")).statusCode).toBe(403);
    expect((await request(client.id, OCTOBER, "admin")).statusCode).toBe(202);

    const future = await request(client.id, { periodStart: "2026-11-01", periodEnd: "2026-11-30" });
    expect(future.statusCode).toBe(422);
    // 5 November is today in Riyadh.
    expect(
      (await request(client.id, { periodStart: "2026-11-01", periodEnd: "2026-11-05" })).statusCode,
    ).toBe(202);
    expect(
      (await request(client.id, { periodStart: "2026-10-31", periodEnd: "2026-10-01" })).statusCode,
    ).toBe(400);
    expect((await request("nope")).statusCode).toBe(404);

    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: NOW } });
    expect(
      (await request(client.id, { periodStart: "2026-09-01", periodEnd: "2026-09-30" })).statusCode,
    ).toBe(404);
  });
});

describe("report.build", () => {
  it("snapshots the period's numbers, the same ones Results shows, and stores the Analyst's summary", async () => {
    const client = await barada();
    const report = await requested(client.id);
    expect(await build(report.id)).toEqual({ built: true, measured: 3, summaryWritten: true });

    const built = await reportOf(report.id);
    const resultsResponse = await send(
      "GET",
      `/v1/results?clientId=${client.id}&from=2026-10-01&to=2026-10-31`,
      team.cookies.editor,
    );
    const results = resultsResponse.json<ResultsResponse>();
    expect(built.data).toMatchObject({
      state: "BUILT",
      error: null,
      builtAt: NOW.toISOString(),
      timezone: "Asia/Riyadh",
      totals: results.totals,
      byPlatform: results.byPlatform,
      byType: results.byType,
    });
    expect(built.data.totals).toMatchObject({ posts: 4, variants: 4, measured: 3, views: 7900 });
    expect(built.data.topPosts.map((post) => post.title)).toEqual([
      "The box that folds itself",
      "Folded in a minute",
      "Eight colours",
    ]);
    expect(built.summary).toContain(
      "Barada Pack published 4 posts between 2026-10-01 and 2026-10-31",
    );
    expect(built.summary).toContain("7,900 views");
    expect(built.summary).toContain("Results for 1 platform post is still coming in");

    const run = await testDb().agentRun.findFirstOrThrow({
      where: { clientId: client.id, agent: "ANALYST", action: "report" },
    });
    expect(run.outcome).toBe("OK");
    const row = await testDb().clientReport.findUniqueOrThrow({ where: { id: report.id } });
    expect(row.agentRunId).toBe(run.id);
  });

  it("says plainly that nothing is measured, without asking a model", async () => {
    const client = await createClient({ name: "Quiet Co", timezone: "UTC" });
    const report = await requested(client.id);
    await build(report.id);
    const built = await reportOf(report.id);
    // In the title's words, not ISO dates: the client reads it under "October 2026 report".
    expect(built.summary).toBe("Quiet Co had no posts published in October 2026.");
    expect(built.data).toMatchObject({ state: "BUILT", totals: { posts: 0, variants: 0 } });
    expect(await testDb().agentRun.count()).toBe(0);
  });

  it("skips a report that is gone", async () => {
    expect(await build("nope")).toEqual({ skipped: "the report is gone" });
  });

  it("marks the build failed on its last attempt and rethrows, so the team can build again", async () => {
    const client = await barada();
    const report = await requested(client.id);
    // A time zone nobody can read the days of: the numbers can't be built.
    await testDb().client.update({ where: { id: client.id }, data: { timezone: "Not/AZone" } });
    const attempt = (attemptsMade: number) =>
      reportBuildProcessor(
        { ...job("report.build", { reportId: report.id }), attemptsMade },
        t.deps,
      );

    await expect(attempt(0)).rejects.toBeInstanceOf(Error);
    // Attempts remained, so nothing was shown to the team yet.
    expect((await reportOf(report.id)).data.state).toBe("QUEUED");

    await expect(attempt(2)).rejects.toBeInstanceOf(Error);
    expect((await reportOf(report.id)).data).toMatchObject({
      state: "FAILED",
      error: "The report couldn't be built. Try again in a moment.",
    });
  });
});

describe("when the Analyst cannot write the summary", () => {
  let faulty: TestApp;

  beforeAll(async () => {
    faulty = await buildTestApp({ env: { MOCK_LLM_FAULTS: "ANALYST.report:invalid*3" } });
  });

  afterAll(async () => {
    await faulty.close();
  });

  it("keeps the numbers and says so, so a person can write it or build again", async () => {
    const client = await barada();
    const report = await requested(client.id);
    expect(await build(report.id, faulty)).toMatchObject({ built: true, summaryWritten: false });

    const built = await reportOf(report.id);
    expect(built.summary).toBe("");
    expect(built.data).toMatchObject({
      state: "BUILT",
      error: SUMMARY_FAILED_NOTE,
      totals: { posts: 4, measured: 3 },
    });
    // It can't be marked ready without words, and can once a person writes them.
    expect((await patch(report.id, { status: "READY" })).statusCode).toBe(409);
    expect((await patch(report.id, { summary: "A good month.", status: "READY" })).statusCode).toBe(
      200,
    );
  });
});

describe("a build that is no longer the current one", () => {
  /**
   * Deps whose Analyst call first runs `during`, as the slow part of a build that other work
   * overtakes (the real call takes seconds).
   */
  function slowAnalyst(during: () => Promise<void>): Deps {
    let once = false;
    return {
      ...t.deps,
      llm: {
        provider: t.deps.llm.provider,
        model: t.deps.llm.model,
        complete: async (request) => {
          if (!once) {
            once = true;
            await during();
          }
          return t.deps.llm.complete(request);
        },
      },
    };
  }

  const buildWith = (reportId: string, deps: Deps) =>
    reportBuildProcessor(job("report.build", { reportId }), deps);

  it("never rewrites a report a teammate has marked ready since: the two-builds case", async () => {
    const client = await barada();
    const report = await requested(client.id);
    // The same period asked for twice: two builds are queued for one report.
    t.clock.advance(60_000);
    await requested(client.id);

    // The second build is in its Analyst call when the first finishes and a teammate reviews it.
    const second = await buildWith(
      report.id,
      slowAnalyst(async () => {
        await build(report.id);
        expect((await patch(report.id, { summary: "Edited by hand." })).statusCode).toBe(200);
        expect((await patch(report.id, { status: "READY" })).statusCode).toBe(200);
      }),
    );

    expect(second).toMatchObject({ built: false });
    expect(await reportOf(report.id)).toMatchObject({
      status: "READY",
      summary: "Edited by hand.",
      data: { state: "BUILT" },
    });
  });

  it("cannot make a report that was asked for again look built while that build is queued", async () => {
    const client = await barada();
    const report = await requested(client.id);

    // The first build is still running when the team asks for the period again.
    const first = await buildWith(
      report.id,
      slowAnalyst(async () => {
        t.clock.advance(60_000);
        await requested(client.id);
      }),
    );

    expect(first).toMatchObject({ built: false });
    expect((await reportOf(report.id)).data.state).toBe("QUEUED");
    const ready = await patch(report.id, { summary: "Looks fine.", status: "READY" });
    expect(ready.statusCode, ready.body).toBe(409);

    // The build that was asked for last is the one that lands.
    expect(await build(report.id)).toMatchObject({ built: true });
    expect((await patch(report.id, { status: "READY" })).statusCode).toBe(200);
  });

  it("keeps a teammate's edit made during the build, and says it did", async () => {
    const client = await barada();
    const report = await requested(client.id);
    await build(report.id);
    t.clock.advance(60_000);
    await requested(client.id);

    const result = await buildWith(
      report.id,
      slowAnalyst(async () => {
        expect((await patch(report.id, { summary: "Mine, written meanwhile." })).statusCode).toBe(
          200,
        );
      }),
    );

    expect(result).toMatchObject({ built: true, summaryWritten: false });
    const kept = await reportOf(report.id);
    expect(kept.summary).toBe("Mine, written meanwhile.");
    expect(kept.data).toMatchObject({ state: "BUILT", error: EDIT_KEPT_NOTE });
    expect(kept.data.totals).toMatchObject({ posts: 4, measured: 3 });
  });
});

describe("PATCH /v1/reports/:id", () => {
  it("edits the title and summary, then marks the report ready and sent", async () => {
    const client = await barada();
    const report = await requested(client.id);

    // Not before the numbers are built.
    const early = await patch(report.id, { status: "READY" });
    expect(early.statusCode, early.body).toBe(409);

    await build(report.id);
    const edited = await patch(report.id, {
      title: "October for Barada",
      summary: "  Our own words.  ",
    });
    expect(edited.json<ReportDto>()).toMatchObject({
      title: "October for Barada",
      summary: "Our own words.",
      status: "DRAFT",
    });
    const ready = await patch(report.id, { status: "READY" });
    expect(ready.json<ReportDto>()).toMatchObject({ status: "READY", sentAt: null });
    // Back to a draft, and ready again.
    expect((await patch(report.id, { status: "DRAFT" })).json<ReportDto>().status).toBe("DRAFT");
    await patch(report.id, { status: "READY" });

    t.clock.advance(3_600_000);
    const sent = await patch(report.id, { status: "SENT" });
    expect(sent.json<ReportDto>()).toMatchObject({
      status: "SENT",
      sentAt: t.clock.now().toISOString(),
    });
    expect(
      await testDb().auditLog.count({
        where: { action: "report.send", entityId: report.id, actorId: team.manager.id },
      }),
    ).toBe(1);

    // A sent report is final.
    for (const payload of [{ summary: "Changed" }, { title: "Changed" }, { status: "DRAFT" }]) {
      const refused = await patch(report.id, payload);
      expect(refused.statusCode, JSON.stringify(payload)).toBe(409);
    }
    expect((await reportOf(report.id)).summary).toBe("Our own words.");
  });

  it("marks sent only from ready, and refuses an empty body, an editor and an unknown report", async () => {
    const client = await barada();
    const report = await requested(client.id);
    await build(report.id);
    expect((await patch(report.id, { status: "SENT" })).statusCode).toBe(409);
    expect((await patch(report.id, {})).statusCode).toBe(400);
    expect((await patch(report.id, { summary: "No" }, "editor")).statusCode).toBe(403);
    expect((await patch("nope", { summary: "No" })).statusCode).toBe(404);
  });
});

describe("GET /v1/reports", () => {
  it("lists newest period first, filtered, for every role, and not an archived client's", async () => {
    const alpha = await createClient({ name: "Alpha", timezone: "UTC" });
    const beta = await createClient({ name: "Beta", timezone: "UTC" });
    const september = await requested(alpha.id, {
      periodStart: "2026-09-01",
      periodEnd: "2026-09-30",
    });
    const october = await requested(alpha.id);
    const other = await requested(beta.id);
    await patch(october.id, { summary: "Ok" });

    const list = async (query = "", as: keyof Team["cookies"] = "editor") => {
      const response = await send("GET", `/v1/reports${query}`, team.cookies[as]);
      expect(response.statusCode, response.body).toBe(200);
      return response.json<ReportListResponse>().items.map((item) => item.id);
    };
    expect(await list()).toEqual([october.id, other.id, september.id]);
    expect(await list(`?clientId=${alpha.id}`, "admin")).toEqual([october.id, september.id]);
    expect(await list("?status=SENT")).toEqual([]);

    await testDb().client.update({ where: { id: beta.id }, data: { archivedAt: NOW } });
    expect(await list()).toEqual([october.id, september.id]);
    expect((await send("GET", `/v1/reports/${other.id}`, team.cookies.editor)).statusCode).toBe(
      404,
    );
  });
});

describe("tick.reports", () => {
  const tick = () => tickReportsProcessor(job("tick.reports", {}), t.deps);

  it("builds last month's report for each active client that published in it, once", async () => {
    const published = await barada();
    // A client with nothing last month, one that published only this month, and an archived one.
    await createClient({ name: "Quiet", timezone: "UTC" });
    const thisMonth = await createClient({ name: "New", timezone: "UTC" });
    await seedPublished({
      createdBy: team.manager,
      client: thisMonth,
      ref: "p1",
      publishedAt: at("2026-11-02T09:00:00Z"),
    });
    const archived = await createClient({ name: "Gone", timezone: "UTC", archivedAt: NOW });
    await seedPublished({
      createdBy: team.manager,
      client: archived,
      ref: "p1",
      publishedAt: at("2026-10-12T09:00:00Z"),
    });

    expect(await tick()).toEqual({ created: 1 });
    const reports = await testDb().clientReport.findMany();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      clientId: published.id,
      title: "October 2026 report",
      status: "DRAFT",
      createdById: null,
    });
    expect(await queuedJobs(t.deps)).toEqual([
      { id: `report-${reports[0]!.id}`, name: "report.build", data: { reportId: reports[0]!.id } },
    ]);

    // Again, any day that month: nothing new, not even a second job.
    t.clock.advance(5 * 86_400_000);
    expect(await tick()).toEqual({ created: 0 });
    expect(await testDb().clientReport.count()).toBe(1);
    expect(await queuedJobs(t.deps)).toHaveLength(1);

    // Its build finishes the draft.
    t.clock.set(NOW);
    await build(reports[0]!.id);
    expect((await reportOf(reports[0]!.id)).data.state).toBe("BUILT");
  });

  it("leaves a period alone that already has a report, sent or not", async () => {
    const client = await barada();
    const existing = await requested(client.id);
    await obliterateQueues(t.deps);
    expect(await tick()).toEqual({ created: 0 });
    expect(await queuedJobs(t.deps)).toEqual([]);
    expect((await reportOf(existing.id)).data.state).toBe("QUEUED");
  });

  it("takes the month in each client's own time zone", async () => {
    // 2026-09-30T21:30Z is 1 October in Riyadh: October's for a Riyadh client, September's for UTC.
    const riyadh = await createClient({ name: "Riyadh", timezone: "Asia/Riyadh" });
    const utc = await createClient({ name: "Utc", timezone: "UTC" });
    for (const client of [riyadh, utc]) {
      await seedPublished({
        createdBy: team.manager,
        client,
        ref: "p1",
        publishedAt: at("2026-09-30T21:30:00Z"),
      });
    }
    // Early in November, last month is October for both.
    t.clock.set("2026-11-01T01:00:00Z");
    expect(await tick()).toEqual({ created: 1 });
    expect(await testDb().clientReport.findMany({ select: { clientId: true } })).toEqual([
      { clientId: riyadh.id },
    ]);
  });
});

describe("GET /v1/public/report/:token", () => {
  const publicGet = (token: string) =>
    t.app.inject({ method: "GET", url: `/v1/public/report/${token}`, headers: browserHeaders() });

  async function ready(): Promise<{
    client: Client;
    report: ReportDto;
    token: string;
    linkId: string;
  }> {
    const client = await barada();
    // Another client's report, which must never show up.
    const other = await createClient({ name: "Other Co", timezone: "UTC" });
    await build((await requested(other.id)).id);
    const report = await requested(client.id);
    await build(report.id);
    const made = await send("POST", "/v1/share-links", team.cookies.manager, {
      kind: "REPORT",
      reportId: report.id,
      label: "Ahmad at Barada",
    });
    expect(made.statusCode, made.body).toBe(201);
    const created = made.json<CreateShareLinkResponse>();
    return { client, report, token: created.token, linkId: created.link.id };
  }

  it("gives a draft the same answer as a link that never existed", async () => {
    const { token } = await ready();
    const draft = await publicGet(token);
    const unknown = await publicGet("x".repeat(43));
    expect(draft.statusCode).toBe(404);
    expect(draft.json()).toEqual(unknown.json());
  });

  it("shows the approved summary, the client's numbers and its top posts, and nothing internal", async () => {
    const { client, report, token, linkId } = await ready();
    await patch(report.id, { summary: "A steady month for Barada Pack.\n\nReels led." });
    await patch(report.id, { status: "READY" });

    const response = await publicGet(token);
    expect(response.statusCode, response.body).toBe(200);
    const page = response.json<PublicReportResponse>();
    expect(page.header).toMatchObject({ kind: "REPORT", clientName: client.name });
    expect(Object.keys(page.header).sort()).toEqual([
      "clientLogoUrl",
      "clientName",
      "expiresAt",
      "kind",
    ]);
    expect(Object.keys(page.report).sort()).toEqual([
      "byPlatform",
      "byType",
      "periodEnd",
      "periodStart",
      "summary",
      "timezone",
      "title",
      "topPosts",
      "totals",
    ]);
    expect(page.report).toMatchObject({
      title: "October 2026 report",
      ...OCTOBER,
      summary: "A steady month for Barada Pack.\n\nReels led.",
      timezone: "Asia/Riyadh",
      totals: { posts: 4, measured: 3, views: 7900 },
    });
    expect(page.report.topPosts[0]).toMatchObject({
      title: "The box that folds itself",
      platform: "INSTAGRAM",
      views: 5000,
    });
    expect(Object.keys(page.report.topPosts[0]!).sort()).toEqual([
      "engagementRate",
      "engagements",
      "liveUrl",
      "platform",
      "publishedAt",
      "reach",
      "title",
      "type",
      "views",
      "vsBaseline",
    ]);

    for (const secret of [
      team.manager.name,
      team.manager.email,
      team.admin.name,
      "Ahmad at Barada",
      "Other Co",
      "ANALYST",
      "agentRun",
      "costUsd",
      "prompt",
      "bannedWords",
      "createdBy",
      report.id,
      linkId,
      client.id,
    ]) {
      expect(response.body, secret).not.toContain(secret);
    }
    expect((await testDb().shareLink.findUniqueOrThrow({ where: { id: linkId } })).openCount).toBe(
      1,
    );
  });

  it("goes on showing it once sent, as it went out", async () => {
    const { client, report, token } = await ready();
    await patch(report.id, { summary: "Done." });
    await patch(report.id, { status: "READY" });
    await patch(report.id, { status: "SENT" });
    expect((await publicGet(token)).statusCode).toBe(200);

    // A sent report is not rebuilt, so it keeps showing as it went out.
    expect((await request(client.id)).statusCode).toBe(409);
    expect((await publicGet(token)).statusCode).toBe(200);
  });

  it("stops while a refreshed draft is rebuilt", async () => {
    const { client, report, token } = await ready();
    await patch(report.id, { summary: "Done." });
    await patch(report.id, { status: "READY" });
    expect((await publicGet(token)).statusCode).toBe(200);
    await requested(client.id);
    expect((await publicGet(token)).statusCode).toBe(404);
  });

  it("answers a revoked, expired, wrong-kind or archived-client link with the one 404", async () => {
    const { client, report, token, linkId } = await ready();
    await patch(report.id, { summary: "Done." });
    await patch(report.id, { status: "READY" });
    const unknown = (await publicGet("y".repeat(43))).json<unknown>();

    // A review link is not a report link.
    const campaignId = (await testDb().post.findFirstOrThrow({ where: { clientId: client.id } }))
      .campaignId;
    const review = await send("POST", "/v1/share-links", team.cookies.manager, {
      kind: "APPROVAL",
      campaignId,
      label: "Ahmad at Barada",
    });
    expect(review.statusCode, review.body).toBe(201);
    const wrongKind = await publicGet(review.json<CreateShareLinkResponse>().token);
    expect(wrongKind.statusCode).toBe(404);
    expect(wrongKind.json()).toEqual(unknown);

    // Expired.
    t.clock.advance(15 * 86_400_000);
    const expired = await publicGet(token);
    expect(expired.statusCode).toBe(404);
    expect(expired.json()).toEqual(unknown);
    t.clock.set(NOW);

    // Archived client.
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: NOW } });
    expect((await publicGet(token)).statusCode).toBe(404);
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: null } });
    expect((await publicGet(token)).statusCode).toBe(200);

    // Revoked.
    const revoked = await send("POST", `/v1/share-links/${linkId}/revoke`, team.cookies.manager);
    expect(revoked.statusCode).toBe(200);
    const gone = await publicGet(token);
    expect(gone.statusCode).toBe(404);
    expect(gone.json()).toEqual(unknown);
  });
});
