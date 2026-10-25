import { costUsdMicros, pricingFor, type ProviderUsageDto } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "../../src/lib/clock";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createUser } from "../helpers/factories";

/*
 * GET /v1/provider-usage (Phase 2, unit I): each figure is the aggregate of the rows it is counted
 * from, inside the asked period only.
 */

let t: TestApp;
let cookie: string;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.UTC(2027, 2, 31, 12));
  const editor = await createUser({ role: "EDITOR" });
  cookie = await sessionCookieFor(editor, { now: t.clock.now(), ttlDays: 365 });
});

const ago = (days: number) => new Date(t.clock.now().getTime() - days * DAY_MS);

async function usage(query = ""): Promise<ProviderUsageDto> {
  const response = await t.app.inject({
    method: "GET",
    url: `/v1/provider-usage${query}`,
    headers: browserHeaders(cookie),
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ProviderUsageDto>();
}

function run(model: string, createdAt: Date, tokens: [number, number, number, number]) {
  const [inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens] = tokens;
  return testDb().agentRun.create({
    data: {
      agent: "COPYWRITER",
      action: "write",
      attempt: 1,
      model,
      promptVersion: "test.v1",
      outcome: "OK",
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      createdAt,
    },
  });
}

describe("GET /v1/provider-usage", () => {
  it("is empty when nothing happened in the period", async () => {
    const body = await usage();
    expect(body).toMatchObject({ days: 30, lines: [] });
    expect(new Date(body.to).getTime() - new Date(body.from).getTime()).toBe(30 * DAY_MS);
  });

  it("counts agent runs per model and prices them at list prices", async () => {
    await run("claude-sonnet-5-5", ago(1), [1_000, 500, 200, 100]);
    await run("claude-sonnet-5-5", ago(2), [3_000, 1_500, 0, 0]);
    await run("claude-sonnet-5-5", ago(45), [9_999, 9_999, 0, 0]);

    const [line, ...rest] = (await usage()).lines;
    expect(rest).toEqual([]);
    const tokens = {
      inputTokens: 4_000,
      outputTokens: 2_000,
      cacheReadTokens: 200,
      cacheWriteTokens: 100,
    };
    expect(line).toEqual({
      area: "agents",
      provider: "claude-sonnet-5-5",
      // The test app runs the mock agents, so the runs were stand-ins.
      simulated: true,
      counts: [
        { label: "runs", value: 2 },
        { label: "input tokens", value: 4_000 },
        { label: "output tokens", value: 2_000 },
        { label: "cached tokens read", value: 200 },
      ],
      estimatedUsd: costUsdMicros(tokens, pricingFor("claude-sonnet-5-5")) / 1_000_000,
    });

    // A longer period takes the older run in.
    const wide = (await usage("?days=60")).lines[0];
    expect(wide?.counts[0]).toEqual({ label: "runs", value: 3 });
  });

  it("counts ready takes per provider, platform frames left out, and has no price for them", async () => {
    const client = await createClient();
    await createAsset({ client, createdAt: ago(1) });
    await createAsset({ client, createdAt: ago(2) });
    await createAsset({ client, kind: "VIDEO", createdAt: ago(3) });
    await createAsset({ client, status: "FAILED", createdAt: ago(1) });
    await createAsset({ client, role: "VARIANT_FRAME", createdAt: ago(1) });
    await createAsset({ client, createdAt: ago(40) });
    const video = await testDb().asset.findFirstOrThrow({ where: { kind: "VIDEO" } });
    await testDb().asset.update({ where: { id: video.id }, data: { durationSec: 6.4 } });

    expect((await usage()).lines).toEqual([
      {
        area: "visuals",
        provider: "mock",
        simulated: true,
        counts: [
          { label: "images", value: 2 },
          { label: "videos", value: 1 },
          { label: "seconds of video", value: 6 },
        ],
        estimatedUsd: null,
      },
    ]);
  });

  it("counts transcripts with their minutes, and rendered clips", async () => {
    const client = await createClient();
    const upload = await testDb().upload.create({
      data: {
        clientId: client.id,
        kind: "FOOTAGE",
        status: "READY",
        fileName: "shoot.mp4",
        mimeType: "video/mp4",
        durationSec: 600,
        transcript: { create: { status: "READY", provider: "whisper", updatedAt: ago(2) } },
      },
    });
    await testDb().clipCandidate.create({
      data: {
        uploadId: upload.id,
        clientId: client.id,
        rank: 1,
        startMs: 0,
        endMs: 30_000,
        title: "Opening",
        hook: "Why it matters",
        reason: "A clear claim in the first line",
        score: 8,
        status: "READY",
        durationSec: 30,
        updatedAt: ago(1),
      },
    });

    expect((await usage()).lines).toEqual([
      {
        area: "transcripts",
        provider: "whisper",
        simulated: false,
        counts: [
          { label: "transcripts", value: 1 },
          { label: "minutes of audio", value: 10 },
        ],
        estimatedUsd: null,
      },
      {
        area: "clips",
        provider: "this server",
        simulated: false,
        counts: [
          { label: "clips rendered", value: 1 },
          { label: "seconds of video", value: 30 },
        ],
        estimatedUsd: null,
      },
    ]);
  });

  it("refuses a period it can't serve, and anyone not signed in", async () => {
    for (const query of ["?days=0", "?days=91", "?days=soon"]) {
      const response = await t.app.inject({
        method: "GET",
        url: `/v1/provider-usage${query}`,
        headers: browserHeaders(cookie),
      });
      expect(response.statusCode).toBe(400);
    }
    const anonymous = await t.app.inject({ method: "GET", url: "/v1/provider-usage" });
    expect(anonymous.statusCode).toBe(401);
  });
});
