import type { Client } from "@enmo/db";
import type { AlertListResponse, ApproveAllResponse, PostDto, ResultsResponse } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createAsset, createClient } from "../helpers/factories";
import { seedBaseline, seedPublished } from "../helpers/results-fixtures";
import {
  createTeam,
  obliterateQueues,
  seedPipeline,
  sender,
  type Team,
} from "../helpers/route-fixtures";
import { rescoreClient } from "../../src/learning/scoring";
import { reportsTick } from "../../src/services/report-build";

/*
 * What the live server may claim. On a production server nothing a dry run "earned" reaches a
 * person (Config.SHOW_SIMULATED_RESULTS), and on a server that renders for real a stand-in visual
 * can't be signed off.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);
const NOW = new Date("2026-11-03T12:00:00Z");

beforeAll(async () => {
  t = await buildTestApp({
    env: {
      SHOW_SIMULATED_RESULTS: "false",
      VISUAL_PROVIDER: "higgsfield",
      HIGGSFIELD_CREDENTIALS: "key:secret",
      HIGGSFIELD_IMAGE_MODEL: "test/image",
      PIPELINE_ACTIONS: "write,qa",
    },
  });
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  t.clock.set(NOW);
  team = await createTeam();
});

describe("results on a production server", () => {
  it("hides a simulated account's baseline until something really went out", async () => {
    const client = await createClient({ name: "Test Cafe", timezone: "UTC" });
    await seedBaseline(client, "INSTAGRAM", 0.039);
    const seeded = await seedPublished({
      createdBy: team.manager,
      client,
      ref: "p1",
      publishedAt: new Date(NOW.getTime() - 2 * 86_400_000),
      captures: [{ ageHours: 24, rate: 0.2 }],
    });
    const read = async () => {
      const growth = await send(
        "GET",
        `/v1/dashboard/growth?clientId=${client.id}`,
        team.cookies.manager,
      );
      const results = await send("GET", `/v1/results?clientId=${client.id}`, team.cookies.manager);
      return {
        growth: growth.json<{ baselines: unknown[] }>().baselines,
        results: results.json<ResultsResponse>().baselines,
      };
    };
    expect(await read()).toEqual({ growth: [], results: [] });

    await testDb().publishJob.update({
      where: { variantId: seeded.variant.id },
      data: { dryRun: false },
    });
    // The stored row predates that post, so it is still the simulated account's.
    expect(await read()).toEqual({ growth: [], results: [] });

    await seedBaseline(client, "INSTAGRAM", 0.05, NOW);
    const real = await read();
    expect(real.growth).toHaveLength(1);
    expect(real.results).toHaveLength(1);
  });

  async function outperformer(client: Client, ref: string) {
    return seedPublished({
      createdBy: team.manager,
      client,
      ref,
      publishedAt: new Date(NOW.getTime() - 2 * 86_400_000),
      captures: [{ ageHours: 24, rate: 0.2 }],
    });
  }

  it("keeps a dry run out of alerts and Results, and a real post in them", async () => {
    const client = await createClient({ name: "Barada Pack", timezone: "UTC" });
    // As scoring leaves it: refreshed after the post went out.
    await seedBaseline(client, "INSTAGRAM", 0.04, NOW);
    const dry = await outperformer(client, "p1");
    const real = await outperformer(client, "p2");
    await testDb().publishJob.update({
      where: { variantId: real.variant.id },
      data: { dryRun: false },
    });
    expect(
      (await testDb().publishJob.findUnique({ where: { variantId: dry.variant.id } }))?.dryRun,
    ).toBe(true);

    const alerts = await send("GET", "/v1/dashboard/alerts", team.cookies.editor);
    const ids = alerts
      .json<AlertListResponse>()
      .items.filter((alert) => alert.id.startsWith("performance:"))
      .map((alert) => alert.entityId);
    expect(ids).toEqual([real.variant.id]);

    const results = await send(
      "GET",
      `/v1/results?clientId=${client.id}&from=2026-10-25&to=2026-11-03`,
      team.cookies.editor,
    );
    expect(results.statusCode, results.body).toBe(200);
    expect(results.json<ResultsResponse>().posts.map((post) => post.ref)).toEqual(["p2"]);
  });
});

describe("what a dry run must not feed on a production server", () => {
  it("drafts no monthly report, scores nothing and sets no baseline from it", async () => {
    const client = await createClient({ name: "Dry Co", timezone: "UTC" });
    await seedBaseline(client, "INSTAGRAM", 0.04);
    const dry = await seedPublished({
      createdBy: team.manager,
      client,
      ref: "p1",
      publishedAt: new Date("2026-10-10T10:00:00Z"),
      captures: [{ ageHours: 24, rate: 0.2 }],
    });

    await reportsTick(t.deps);
    expect(await testDb().clientReport.count({ where: { clientId: client.id } })).toBe(0);

    expect(await rescoreClient(t.deps, client.id)).toBe(0);
    const variant = await testDb().postVariant.findUniqueOrThrow({ where: { id: dry.variant.id } });
    expect(variant.score).toBeNull();
    expect(await testDb().slotScore.count({ where: { clientId: client.id } })).toBe(0);
  });
});

describe("placeholder visuals on a server that renders for real", () => {
  async function pendingWithStandIn() {
    const client = await createClient({ name: "Qahwa Co" });
    const seeded = await seedPipeline({ createdBy: team.manager, client, postCount: 1 });
    const post = seeded.posts[0]!;
    const asset = await createAsset({ client, campaignId: seeded.campaign.id, postId: post.id });
    return { post, asset, requestId: seeded.requests[0]!.id };
  }

  it("refuses the decision until the shot is a real render", async () => {
    const { post, asset, requestId } = await pendingWithStandIn();
    const url = `/v1/approvals/${requestId}/decision`;

    const shown = await send("GET", `/v1/posts/${post.id}`, team.cookies.manager);
    expect(shown.json<PostDto>().placeholderVisuals).toBe(true);

    const refused = await send("POST", url, team.cookies.manager, { decision: "APPROVE" });
    expect(refused.statusCode, refused.body).toBe(409);
    expect(refused.body).toContain("placeholder visuals");
    expect(await testDb().approvalDecision.count({ where: { requestId } })).toBe(0);

    await testDb().asset.update({ where: { id: asset.id }, data: { provider: "higgsfield" } });
    const approved = await send("POST", url, team.cookies.manager, { decision: "APPROVE" });
    expect(approved.statusCode, approved.body).toBe(200);
  });

  it("skips the post in approve-all and says why", async () => {
    const { requestId } = await pendingWithStandIn();
    const response = await send("POST", "/v1/approvals/approve-all", team.cookies.manager, {
      requestIds: [requestId],
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<ApproveAllResponse>().results[0]).toMatchObject({
      outcome: "skipped",
      reason: "PLACEHOLDER_VISUALS",
    });
  });
});
