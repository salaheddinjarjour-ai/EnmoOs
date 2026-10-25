import type { Client } from "@enmo/db";
import { score, type AlertListResponse, type ResultsResponse } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { seedBaseline, seedPublished } from "../helpers/results-fixtures";
import { createTeam, obliterateQueues, sender, type Team } from "../helpers/route-fixtures";

/*
 * Results and the monitor's alerts (Phase 2, unit E): GET /v1/results reads each variant's latest
 * capture and its account's newest baseline, in the client's own days, and
 * GET /v1/dashboard/alerts raises underperforming / outperforming for posts live in the last 14
 * days. Every number is checked against the database's own aggregate.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);

/** 5 November 2026, midday in Riyadh (UTC+3 all year). */
const NOW = new Date("2026-11-05T09:00:00Z");

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  t.clock.set(NOW);
  team = await createTeam();
});

async function results(
  query: string,
  as: keyof Team["cookies"] = "editor",
): Promise<ResultsResponse> {
  const response = await send("GET", `/v1/results?${query}`, team.cookies[as]);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ResultsResponse>();
}

const at = (iso: string) => new Date(iso);

describe("GET /v1/results", () => {
  /**
   * A Riyadh client with an October of posts. Two are within minutes of the month's edges in
   * Riyadh and a day off in UTC; one is Nov 1 00:00 in Riyadh, so outside October.
   */
  async function october(): Promise<{ client: Client; ids: Record<string, string> }> {
    const client = await createClient({ name: "Barada Pack", timezone: "Asia/Riyadh" });
    await seedBaseline(client, "INSTAGRAM", 0.04);
    await seedBaseline(client, "TIKTOK", 0.05);
    const make = async (
      ref: string,
      publishedAt: string,
      extra: Partial<Parameters<typeof seedPublished>[0]> = {},
    ) =>
      seedPublished({
        createdBy: team.manager,
        client,
        ref,
        publishedAt: at(publishedAt),
        ...extra,
      });
    const first = await make("p1", "2026-09-30T21:30:00Z", {
      hook: "The box that folds itself",
      captures: [
        {
          ageHours: 24,
          rate: 0.03,
          views: 400,
          reach: 300,
          likes: 10,
          comments: 1,
          shares: 1,
          saves: 0,
        },
        {
          ageHours: 72,
          rate: 0.06,
          views: 1200,
          reach: 900,
          likes: 50,
          comments: 4,
          shares: 2,
          saves: 1,
        },
      ],
    });
    const mid = await make("p2", "2026-10-10T09:00:00Z", {
      type: "TIKTOK",
      platform: "TIKTOK",
      captures: [
        {
          ageHours: 24,
          rate: 0.12,
          views: 5000,
          reach: 4000,
          likes: 300,
          comments: 20,
          shares: 30,
          saves: 10,
        },
      ],
    });
    const last = await make("p3", "2026-10-31T20:59:00Z", {
      type: "CAROUSEL",
      captures: [
        {
          ageHours: 72,
          rate: 0.02,
          views: 700,
          reach: 500,
          likes: 8,
          comments: 1,
          shares: 0,
          saves: 1,
        },
        {
          ageHours: 168,
          rate: 0.01,
          views: 900,
          reach: 650,
          likes: 9,
          comments: 1,
          shares: 0,
          saves: 1,
        },
      ],
    });
    const noCapture = await make("p4", "2026-10-15T09:00:00Z");
    // Not in October (Nov 1 00:00 in Riyadh), not published, and another client's.
    await make("p5", "2026-10-31T21:00:00Z", { captures: [{ ageHours: 72, rate: 0.5 }] });
    await make("p6", "2026-10-12T09:00:00Z", { status: "SCHEDULED" });
    const other = await createClient({ name: "Someone else", timezone: "Asia/Riyadh" });
    await seedPublished({
      createdBy: team.manager,
      client: other,
      ref: "p1",
      publishedAt: at("2026-10-12T09:00:00Z"),
      captures: [{ ageHours: 72, rate: 0.9 }],
    });
    return {
      client,
      ids: {
        first: first.variant.id,
        mid: mid.variant.id,
        last: last.variant.id,
        noCapture: noCapture.variant.id,
      },
    };
  }

  it("equals the database's own aggregate, over the client's days", async () => {
    const { client, ids } = await october();
    const body = await results(`clientId=${client.id}&from=2026-10-01&to=2026-10-31`);

    expect(body).toMatchObject({
      client: { id: client.id, name: "Barada Pack" },
      timezone: "Asia/Riyadh",
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(body.posts.map((post) => post.variantId).sort()).toEqual(Object.values(ids).sort());

    // The latest capture of each variant in range, straight from the table.
    const latest = await testDb().performanceMetric.findMany({
      where: {
        variantId: { in: Object.values(ids) },
        OR: [
          { variantId: ids.first!, ageHours: 72 },
          { variantId: ids.mid!, ageHours: 24 },
          { variantId: ids.last!, ageHours: 168 },
        ],
      },
    });
    expect(latest).toHaveLength(3);
    const sum = (pick: (row: (typeof latest)[number]) => number | null) =>
      latest.reduce((total, row) => total + (pick(row) ?? 0), 0);
    expect(body.totals).toMatchObject({
      posts: 4,
      variants: 4,
      measured: 3,
      views: sum((row) => row.views),
      reach: sum((row) => row.reach),
      likes: sum((row) => row.likes),
      comments: sum((row) => row.comments),
      shares: sum((row) => row.shares),
      saves: sum((row) => row.saves),
      engagements: sum((row) => row.engagements),
    });
    expect(body.totals.views).toBe(1200 + 5000 + 900);

    const baseline = (platform: string) => (platform === "TIKTOK" ? 0.05 : 0.04);
    const rate = latest.reduce((total, row) => total + (row.engagementRate ?? 0), 0) / 3;
    const ratio =
      latest.reduce(
        (total, row) => total + (score(row.engagementRate, baseline(row.platform)) ?? 0),
        0,
      ) / 3;
    expect(body.totals.engagementRate).toBeCloseTo(rate, 12);
    expect(body.totals.vsBaseline).toBeCloseTo(ratio, 12);

    // Per platform, per type.
    expect(
      body.byPlatform.map((row) => [row.platform, row.variants, row.measured, row.baselineRate]),
    ).toEqual([
      ["INSTAGRAM", 3, 2, 0.04],
      ["TIKTOK", 1, 1, 0.05],
    ]);
    expect(body.byPlatform[1]).toMatchObject({ views: 5000, engagementRate: 0.12 });
    expect(body.byPlatform[1]!.vsBaseline).toBeCloseTo(2.4, 12);
    expect(body.byType.map((row) => [row.type, row.variants])).toEqual([
      ["REEL", 2],
      ["TIKTOK", 1],
      ["CAROUSEL", 1],
    ]);
    expect(body.baselines.map((row) => [row.platform, row.engagementRate])).toEqual([
      ["INSTAGRAM", 0.04],
      ["TIKTOK", 0.05],
    ]);
  });

  it("uses each variant's latest capture, ranks best and worst, and flags the extremes", async () => {
    const { client, ids } = await october();
    const body = await results(`clientId=${client.id}&from=2026-10-01&to=2026-10-31`);
    const byId = new Map(body.posts.map((post) => [post.variantId, post]));

    expect(byId.get(ids.first!)).toMatchObject({
      title: "The box that folds itself",
      ageHours: 72,
      views: 1200,
      engagementRate: 0.06,
      baselineRate: 0.04,
      signal: null,
      liveUrl: "https://dryrun.enmo.test/p1",
    });
    expect(byId.get(ids.first!)!.vsBaseline).toBeCloseTo(1.5, 12);
    expect(byId.get(ids.mid!)).toMatchObject({ ageHours: 24, signal: "outperforming" });
    expect(byId.get(ids.last!)).toMatchObject({
      ageHours: 168,
      views: 900,
      signal: "underperforming",
    });
    expect(byId.get(ids.noCapture!)).toMatchObject({
      capturedAt: null,
      views: null,
      vsBaseline: null,
      signal: null,
    });

    expect(body.best.map((post) => post.variantId)).toEqual([ids.mid, ids.first]);
    expect(body.worst.map((post) => post.variantId)).toEqual([ids.last]);
    // Newest first.
    expect(body.posts.map((post) => post.ref)).toEqual(["p3", "p4", "p2", "p1"]);
  });

  it("covers the last 30 days, today included, when no range is given", async () => {
    const { client } = await october();
    // 5 Nov in Riyadh: the window is 7 Oct to 5 Nov, which holds p2, p3 and p4 but not p1.
    const body = await results(`clientId=${client.id}`);
    expect([body.from, body.to]).toEqual(["2026-10-07", "2026-11-05"]);
    expect(body.posts.map((post) => post.ref).sort()).toEqual(["p2", "p3", "p4", "p5"]);
  });

  it("is empty, not an error, for a range with no posts", async () => {
    const client = await createClient({ name: "Quiet", timezone: "UTC" });
    const body = await results(`clientId=${client.id}&from=2026-10-01&to=2026-10-31`);
    expect(body.totals).toMatchObject({ posts: 0, variants: 0, measured: 0, engagementRate: null });
    expect([body.byPlatform, body.byType, body.best, body.worst, body.posts]).toEqual([
      [],
      [],
      [],
      [],
      [],
    ]);
  });

  it("is open to every role and refuses a bad range, an unknown client and an archived one", async () => {
    const client = await createClient({ timezone: "UTC" });
    for (const role of ["admin", "manager", "editor"] as const) {
      await results(`clientId=${client.id}`, role);
    }
    const anonymous = await send("GET", `/v1/results?clientId=${client.id}`);
    expect(anonymous.statusCode).toBe(401);

    for (const query of [
      `clientId=${client.id}&from=2026-10-01`,
      `clientId=${client.id}&from=2026-10-31&to=2026-10-01`,
      `clientId=${client.id}&from=2025-01-01&to=2026-10-31`,
      "from=2026-10-01&to=2026-10-31",
    ]) {
      const response = await send("GET", `/v1/results?${query}`, team.cookies.editor);
      expect(response.statusCode, query).toBe(400);
    }
    const missing = await send("GET", "/v1/results?clientId=nope", team.cookies.editor);
    expect(missing.statusCode).toBe(404);

    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: NOW } });
    const archived = await send("GET", `/v1/results?clientId=${client.id}`, team.cookies.editor);
    expect(archived.statusCode).toBe(404);
  });
});

describe("monitor alerts", () => {
  async function alerts(query = ""): Promise<AlertListResponse["items"]> {
    const response = await send("GET", `/v1/dashboard/alerts${query}`, team.cookies.editor);
    expect(response.statusCode, response.body).toBe(200);
    return response
      .json<AlertListResponse>()
      .items.filter((alert) => alert.id.startsWith("performance:"));
  }

  async function client(name = "Barada Pack"): Promise<Client> {
    const created = await createClient({ name, timezone: "Asia/Riyadh" });
    await seedBaseline(created, "INSTAGRAM", 0.04);
    return created;
  }

  const live = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

  it("opens underperforming and outperforming alerts that link to Results", async () => {
    const barada = await client();
    const low = await seedPublished({
      createdBy: team.manager,
      client: barada,
      ref: "p1",
      publishedAt: live(2),
      captures: [{ ageHours: 24, rate: 0.01 }],
    });
    const high = await seedPublished({
      createdBy: team.manager,
      client: barada,
      ref: "p2",
      publishedAt: live(3),
      captures: [
        { ageHours: 24, rate: 0.05 },
        { ageHours: 72, rate: 0.12 },
      ],
    });
    await seedPublished({
      createdBy: team.manager,
      client: barada,
      ref: "p3",
      publishedAt: live(3),
      captures: [{ ageHours: 72, rate: 0.04 }],
    });

    const items = await alerts();
    expect(items.map((alert) => [alert.kind, alert.entityId]).sort()).toEqual(
      [
        ["underperforming", low.variant.id],
        ["outperforming", high.variant.id],
      ].sort(),
    );
    const under = items.find((alert) => alert.kind === "underperforming")!;
    expect(under).toMatchObject({
      id: `performance:${low.variant.id}`,
      entityType: "PostVariant",
      clientId: barada.id,
      campaignId: low.campaignId,
      postId: low.postId,
      href: `/results?client=${barada.id}`,
      action: null,
      message:
        "Instagram post p1 is at 0.3 times the account's usual engagement (1.0% against 4.0%).",
    });
    expect(items.find((alert) => alert.kind === "outperforming")!.message).toContain(
      "at 3.0 times",
    );
  });

  it("waits for a 24-hour capture, a baseline and the 14-day window, and closes with its cause", async () => {
    const barada = await client();
    const early = await seedPublished({
      createdBy: team.manager,
      client: barada,
      ref: "p1",
      publishedAt: live(2),
      captures: [{ ageHours: 20, rate: 0.001 }],
    });
    await seedPublished({
      createdBy: team.manager,
      client: barada,
      ref: "p2",
      publishedAt: live(15),
      captures: [{ ageHours: 168, rate: 0.001 }],
    });
    const noBaseline = await createClient({ timezone: "Asia/Riyadh" });
    await seedPublished({
      createdBy: team.manager,
      client: noBaseline,
      ref: "p1",
      publishedAt: live(2),
      captures: [{ ageHours: 72, rate: 0.001 }],
    });
    expect(await alerts()).toEqual([]);

    // The 24-hour capture lands and the post is far below its baseline.
    await testDb().performanceMetric.create({
      data: {
        variantId: early.variant.id,
        platform: "INSTAGRAM",
        ageHours: 24,
        capturedAt: live(1),
        engagements: 1,
        engagementRate: 0.001,
        source: "synthetic",
      },
    });
    expect(await alerts()).toHaveLength(1);

    // It recovers with the 72-hour capture: the alert goes with its cause.
    await testDb().performanceMetric.create({
      data: {
        variantId: early.variant.id,
        platform: "INSTAGRAM",
        ageHours: 72,
        engagements: 30,
        engagementRate: 0.04,
        source: "synthetic",
      },
    });
    expect(await alerts()).toEqual([]);
  });

  it("follows the client filter and leaves out archived clients", async () => {
    const alpha = await client("Alpha");
    const beta = await client("Beta");
    for (const [owner, ref] of [
      [alpha, "p1"],
      [beta, "p1"],
    ] as const) {
      await seedPublished({
        createdBy: team.manager,
        client: owner,
        ref,
        publishedAt: live(2),
        captures: [{ ageHours: 72, rate: 0.005 }],
      });
    }
    expect((await alerts()).map((alert) => alert.clientId).sort()).toEqual(
      [alpha.id, beta.id].sort(),
    );
    expect((await alerts(`?clientId=${beta.id}`)).map((alert) => alert.clientId)).toEqual([
      beta.id,
    ]);

    await testDb().client.update({ where: { id: beta.id }, data: { archivedAt: NOW } });
    expect((await alerts()).map((alert) => alert.clientId)).toEqual([alpha.id]);
  });
});
