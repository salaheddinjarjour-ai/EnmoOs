import type { Client, PostVariant } from "@enmo/db";
import {
  MetricsError,
  SyntheticMetrics,
  dryRunExternalId,
  syntheticCapture,
  syntheticOrganicRate,
  type AccountHistory,
  type MetricsProvider,
  type MetricsRequest,
} from "@enmo/providers";
import {
  DEFAULT_BENCHMARK_ER,
  META_OAUTH_SCOPES,
  TIKTOK_SCOPES,
  blendSlotScore,
  bestTimePrior,
  engagementRate,
  localSlotOf,
  type Platform,
  type PostType,
} from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { JOB, JOB_QUEUE, jobIds } from "../../src/jobs/queues";
import { currentBaseline, refreshBaseline, refreshBaselines } from "../../src/learning/baseline";
import {
  CAPTURE_RETRY_TOKENS,
  captureDueMetrics,
  metricsTick,
  pullMetrics,
} from "../../src/learning/metrics";
import { rescoreClient, scoreVariant } from "../../src/learning/scoring";
import { DAY_MS, FakeClock, HOUR_MS } from "../../src/lib/clock";
import { candidates } from "../../src/publishing/slot-optimizer";
import { toServiceUser } from "../../src/services/actor";
import { listAlerts } from "../../src/services/dashboard/alerts";
import { cancel, schedule } from "../../src/services/publishing";
import { FAKE_META_PAGES, startFakeGraph, type FakeGraph } from "../fakes/meta-graph";
import { FAKE_TIKTOK_USER, startFakeTikTok, type FakeTikTok } from "../fakes/tiktok";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createUser, type TestUser } from "../helpers/factories";
import { startHarness, type Harness, type HarnessOptions } from "../helpers/harness";
import { RIYADH, seedPublishPost } from "../helpers/publish-fixtures";
import { testCopy } from "../helpers/route-fixtures";

/*
 * The metrics pull, baselines, scoring and slot learning (DESIGN §F "Metrics", "Scoring") on the
 * harness with a FakeClock and SyntheticMetrics: tick.metrics queues each checkpoint once it is
 * due and metrics.pull stores it once; a variant is scored at 72h against the account's baseline
 * and re-scored at 168h, its post SCORED once every variant that went out is; its slot's
 * SlotScore keeps a running mean the slot optimizer blends in; baselines prefer the platform's
 * history, then ENMO's own scored variants in the window, then the benchmark; a capture that
 * fails for good is queued again a few times, then left to the Analyst's inline capture.
 */

/** Tuesday 2 March 2027, 12:00 in Riyadh (UTC+3). */
const PUBLISHED = new Date("2027-03-02T09:00:00Z");
const RUN: { isLast: boolean } = { isLast: false };

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

/**
 * SyntheticMetrics, with knobs: `history` replaces what accountHistory reports (null: a
 * platform without one), `fail` makes every capture fail with it.
 */
interface ProviderKnobs {
  history: AccountHistory | null | undefined;
  fail: MetricsError | null;
  fetched: MetricsRequest[];
}

async function start(options: HarnessOptions = {}) {
  const clock = new FakeClock(PUBLISHED);
  const knobs: ProviderKnobs = { history: undefined, fail: null, fetched: [] };
  const synthetic = new SyntheticMetrics();
  const provider: MetricsProvider = {
    source: "synthetic",
    fetch(request) {
      knobs.fetched.push(request);
      return knobs.fail ? Promise.reject(knobs.fail) : synthetic.fetch(request);
    },
    accountHistory(request) {
      return knobs.history === undefined
        ? synthetic.accountHistory(request)
        : Promise.resolve(knobs.history);
    },
  };
  const h = (harness = await startHarness({
    clock,
    metricsProviders: { for: () => provider },
    ...options,
  }));
  const admin = await createUser({ role: "ADMIN" });
  const client = await createClient({ name: "Qahwa Co", timezone: RIYADH });
  return { h, clock, knobs, admin, client };
}

interface LiveInput {
  admin: TestUser;
  client: Client;
  ref?: string;
  type?: PostType;
  platforms?: readonly Platform[];
  publishedAt?: Date;
  /** script.hookTimestampSec; a script is only written when given. */
  hookSec?: number;
}

/** A LIVE post whose variants went out (dry runs) at `publishedAt`. */
async function seedLive(input: LiveInput) {
  const platforms = input.platforms ?? ["INSTAGRAM", "FACEBOOK"];
  const publishedAt = input.publishedAt ?? PUBLISHED;
  const seeded = await seedPublishPost({
    createdBy: input.admin,
    client: input.client,
    ref: input.ref ?? "p1",
    type: input.type ?? "REEL",
    platforms,
    status: "LIVE",
    jobs: platforms.map((platform) => ({
      platform,
      status: "PUBLISHED" as const,
      scheduledFor: publishedAt,
      publishedAt,
      liveUrl: `https://dryrun.enmo.marketing/${platform.toLowerCase()}/x`,
    })),
  });
  if (input.hookSec !== undefined) {
    await testDb().post.update({
      where: { id: seeded.post.id },
      data: {
        copy: {
          ...testCopy(),
          onScreenText: null,
          script: {
            totalDurationSec: 12,
            hookTimestampSec: input.hookSec,
            hookText: "Wait for the pour",
            scenes: [
              {
                index: 0,
                startSec: 0,
                durationSec: 12,
                voiceover: "",
                overlayText: "",
                visualNote: "The pour",
              },
            ],
          },
        },
      },
    });
  }
  return { ...seeded, publishedAt };
}

/** What SyntheticMetrics reports for the variant at `ageHours`. */
function expectedCapture(
  variant: PostVariant,
  client: Client,
  postType: PostType,
  publishedAt: Date,
  ageHours: number,
  hookSec: number | null,
) {
  return syntheticCapture({
    variantId: variant.id,
    clientId: client.id,
    platform: variant.platform,
    postType,
    externalId: dryRunExternalId(variant.id),
    publishedAt,
    ageHours,
    timezone: client.timezone,
    hookSec,
  });
}

async function variantOf(id: string) {
  return testDb().postVariant.findUniqueOrThrow({ where: { id } });
}

async function slotScoreOf(client: Client, platform: Platform, publishedAt: Date) {
  const slot = localSlotOf(publishedAt, client.timezone);
  return testDb().slotScore.findUnique({
    where: {
      clientId_platform_dayOfWeek_hourBucket: {
        clientId: client.id,
        platform,
        dayOfWeek: slot.dayOfWeek,
        hourBucket: slot.hourBucket,
      },
    },
  });
}

describe("tick.metrics and metrics.pull", () => {
  it("queues each checkpoint once it is due, stores it once, and scores from 72h", async () => {
    const { h, clock, client, admin, knobs } = await start();
    const db = testDb();
    const { post, variants, publishedAt } = await seedLive({ admin, client, hookSec: 1.6 });

    clock.set(publishedAt.getTime() + 23 * HOUR_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });

    clock.set(publishedAt.getTime() + 25 * HOUR_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 2, requeued: 0 });
    // Queued already: a second pass before the pulls ran adds nothing.
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });
    await h.waitFor(async () => (await db.performanceMetric.count()) === 2);
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });

    for (const variant of Object.values(variants)) {
      const row = await db.performanceMetric.findUniqueOrThrow({
        where: { variantId_ageHours: { variantId: variant.id, ageHours: 24 } },
      });
      const expected = expectedCapture(variant, client, "REEL", publishedAt, 24, 1.6);
      expect(row).toMatchObject({
        platform: variant.platform,
        source: "synthetic",
        views: expected.views,
        reach: expected.reach,
        likes: expected.likes,
        comments: expected.comments,
        shares: expected.shares,
        saves: expected.saves,
        engagements:
          expected.likes! + expected.comments! + expected.shares! + (expected.saves ?? 0),
        capturedAt: clock.now(),
      });
      expect(row.engagementRate).toBeCloseTo(engagementRate(expected)!, 12);
      expect(row.raw).toMatchObject({ synthetic: true, ageHours: 24 });
      // Nothing is scored from a 24h capture.
      expect((await variantOf(variant.id)).score).toBeNull();
    }
    // The request carried the client's time zone and the script's hook timing.
    expect(knobs.fetched[0]).toMatchObject({ timezone: RIYADH, hookSec: 1.6, ageHours: 24 });

    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 2, requeued: 0 });
    await h.waitFor(
      async () => (await db.post.findUniqueOrThrow({ where: { id: post.id } })).status === "SCORED",
    );
    for (const variant of Object.values(variants)) {
      const scored = await variantOf(variant.id);
      const baseline = syntheticOrganicRate(client.id, variant.platform);
      const rate = engagementRate(expectedCapture(variant, client, "REEL", publishedAt, 72, 1.6))!;
      expect(scored.engagementRate).toBeCloseTo(rate, 12);
      expect(scored.baselineRate).toBeCloseTo(baseline, 12);
      expect(scored.score).toBeCloseTo(rate / baseline, 12);
      expect(scored.scoredAt).toEqual(clock.now());
    }
    const events = await db.realtimeEvent.findMany({
      where: { type: "post.updated" },
      orderBy: { id: "asc" },
    });
    expect(events.at(-1)!.payload).toMatchObject({ postId: post.id, status: "SCORED" });
  });

  it("captures an Instagram story once, at 20h, and scores it from that capture", async () => {
    const { h, clock, client, admin } = await start();
    const db = testDb();
    const { post, variants, publishedAt } = await seedLive({
      admin,
      client,
      type: "STORY",
      platforms: ["INSTAGRAM"],
    });
    clock.set(publishedAt.getTime() + 21 * HOUR_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 1, requeued: 0 });
    await h.waitFor(
      async () => (await db.post.findUniqueOrThrow({ where: { id: post.id } })).status === "SCORED",
    );
    const captures = await db.performanceMetric.findMany({ select: { ageHours: true } });
    expect(captures).toEqual([{ ageHours: 20 }]);
    expect((await variantOf(variants.INSTAGRAM!.id)).score).not.toBeNull();

    // Its only checkpoint is taken: a week on, there is nothing more to capture.
    clock.set(publishedAt.getTime() + 8 * DAY_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });
  });
});

describe("scoring", () => {
  it("re-scores at 168h, keeps the post SCORED since its first score, and counts once per slot", async () => {
    const { h, clock, client, admin } = await start();
    const db = testDb();
    const { post, variants, publishedAt } = await seedLive({ admin, client, hookSec: 0.8 });
    const instagram = variants.INSTAGRAM!;
    const facebook = variants.FACEBOOK!;

    clock.set(publishedAt.getTime() + 72 * HOUR_MS);
    await pullMetrics(h.deps, { variantId: instagram.id, ageHours: 72 }, RUN);
    // One variant scored: the post waits for the other.
    expect(await db.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "LIVE",
      scoredAt: null,
    });
    const first = (await variantOf(instagram.id)).score!;
    expect(await slotScoreOf(client, "INSTAGRAM", publishedAt)).toMatchObject({
      meanScore: first,
      samples: 1,
    });

    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    await pullMetrics(h.deps, { variantId: facebook.id, ageHours: 72 }, RUN);
    const scoredAt = clock.now();
    expect(await db.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "SCORED",
      scoredAt,
    });

    // A second run of the same checkpoint changes nothing.
    await pullMetrics(h.deps, { variantId: instagram.id, ageHours: 72 }, RUN);
    expect(await db.performanceMetric.count({ where: { variantId: instagram.id } })).toBe(1);
    expect(await slotScoreOf(client, "INSTAGRAM", publishedAt)).toMatchObject({ samples: 1 });
    expect((await slotScoreOf(client, "INSTAGRAM", publishedAt))!.meanScore).toBeCloseTo(first, 12);

    clock.set(publishedAt.getTime() + 169 * HOUR_MS);
    await pullMetrics(h.deps, { variantId: instagram.id, ageHours: 168 }, RUN);
    const rescored = await variantOf(instagram.id);
    const baseline = syntheticOrganicRate(client.id, "INSTAGRAM");
    const rate168 = engagementRate(
      expectedCapture(instagram, client, "REEL", publishedAt, 168, 0.8),
    )!;
    expect(rescored.score).toBeCloseTo(rate168 / baseline, 12);
    expect(rescored.score).not.toBeCloseTo(first, 6);
    // The slot swapped the old score for the new one; the post keeps its first scoredAt.
    const slot = await slotScoreOf(client, "INSTAGRAM", publishedAt);
    expect(slot!.samples).toBe(1);
    expect(slot!.meanScore).toBeCloseTo(rescored.score!, 12);
    expect(await db.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "SCORED",
      scoredAt,
    });

    // A late 72h scoring never undoes the 168h re-score.
    expect(await scoreVariant(h.deps, instagram.id, 72)).toBeCloseTo(rescored.score!, 12);
    expect((await variantOf(instagram.id)).score).toBeCloseTo(rescored.score!, 12);
    // A capture age nothing is scored from scores nothing.
    expect(await scoreVariant(h.deps, instagram.id, 24)).toBeNull();
  });

  it("keeps a running mean per slot, which the slot optimizer blends into its ranking", async () => {
    const { h, clock, client, admin } = await start();
    const first = await seedLive({
      admin,
      client,
      ref: "p1",
      platforms: ["INSTAGRAM"],
      hookSec: 1,
    });
    // A week later, same weekday and 3-hour bucket (13:00 in Riyadh).
    const second = await seedLive({
      admin,
      client,
      ref: "p2",
      platforms: ["INSTAGRAM"],
      hookSec: 2,
      publishedAt: new Date(PUBLISHED.getTime() + 7 * DAY_MS + HOUR_MS),
    });
    clock.set(second.publishedAt.getTime() + 73 * HOUR_MS);
    await pullMetrics(h.deps, { variantId: first.variants.INSTAGRAM!.id, ageHours: 72 }, RUN);
    await pullMetrics(h.deps, { variantId: second.variants.INSTAGRAM!.id, ageHours: 72 }, RUN);

    const scores = [
      (await variantOf(first.variants.INSTAGRAM!.id)).score!,
      (await variantOf(second.variants.INSTAGRAM!.id)).score!,
    ];
    // The fast hook earns about 3× the slow one.
    expect(scores[0]! / scores[1]!).toBeGreaterThan(2.4);
    const slot = await slotScoreOf(client, "INSTAGRAM", PUBLISHED);
    expect(slot!.samples).toBe(2);
    expect(slot!.meanScore).toBeCloseTo((scores[0]! + scores[1]!) / 2, 12);
    expect(await testDb().slotScore.count()).toBe(1);

    // The next Tuesday's noon slot ranks with what the client's own posts there scored.
    const ranked = await candidates(testDb(), {
      clientId: client.id,
      platform: "INSTAGRAM",
      timezone: RIYADH,
      now: clock.now(),
      window: { start: "2027-03-16", end: "2027-03-16" },
      targetDate: null,
      limit: 24,
    });
    const noon = ranked.find((candidate) => candidate.slotStart === "2027-03-16T09:00:00.000Z");
    expect(noon).toBeDefined();
    const blended = blendSlotScore(bestTimePrior("INSTAGRAM", 2, 12), slot!.meanScore, 2);
    expect(noon!.score).toBeCloseTo(blended, 3);
    expect(noon!.reasons.join(" ")).toContain(
      `2 past posts on Tue 12:00–14:59 scored ${slot!.meanScore.toFixed(2)} on average`,
    );
  });

  it("moves a variant to its new slot when the client's time zone changed, counting it once", async () => {
    const { h, clock, client, admin } = await start();
    const db = testDb();
    const first = await seedLive({
      admin,
      client,
      ref: "p1",
      platforms: ["INSTAGRAM"],
      hookSec: 1,
    });
    const second = await seedLive({
      admin,
      client,
      ref: "p2",
      platforms: ["INSTAGRAM"],
      hookSec: 2,
      publishedAt: new Date(PUBLISHED.getTime() + 7 * DAY_MS + HOUR_MS),
    });
    const ids = [first.variants.INSTAGRAM!.id, second.variants.INSTAGRAM!.id];
    clock.set(second.publishedAt.getTime() + 73 * HOUR_MS);
    for (const variantId of ids) await pullMetrics(h.deps, { variantId, ageHours: 72 }, RUN);
    // Tuesday 12:00–14:59 in Riyadh.
    expect(await slotScoreOf(client, "INSTAGRAM", PUBLISHED)).toMatchObject({ samples: 2 });
    expect(await variantOf(ids[0]!)).toMatchObject({ slotDayOfWeek: 2, slotHourBucket: 4 });

    const moved = await db.client.update({
      where: { id: client.id },
      data: { timezone: "America/New_York" },
    });
    expect(await rescoreClient(h.deps, client.id)).toBe(2);
    // Tuesday 03:00–05:59 in New York now: both left the Riyadh slot and joined this one.
    expect(await slotScoreOf(client, "INSTAGRAM", PUBLISHED)).toMatchObject({
      samples: 0,
      meanScore: 0,
    });
    const scores = await Promise.all(ids.map(async (id) => (await variantOf(id)).score!));
    const slot = await slotScoreOf(moved, "INSTAGRAM", PUBLISHED);
    expect(slot!.samples).toBe(2);
    expect(slot!.meanScore).toBeCloseTo((scores[0]! + scores[1]!) / 2, 12);
    expect(await variantOf(ids[1]!)).toMatchObject({ slotDayOfWeek: 2, slotHourBucket: 1 });

    // Another re-score finds them where they are.
    expect(await rescoreClient(h.deps, client.id)).toBe(2);
    const rows = await db.slotScore.findMany({ where: { clientId: client.id } });
    expect(rows.reduce((sum, row) => sum + row.samples, 0)).toBe(2);
    expect((await slotScoreOf(moved, "INSTAGRAM", PUBLISHED))!.samples).toBe(2);
  });

  it("waits for a platform nothing was scheduled on, which can still be put on a day or dropped", async () => {
    const { h, clock, client, admin } = await start();
    const db = testDb();
    // The Publisher found no slot for Facebook; Instagram went out.
    const seeded = await seedPublishPost({
      createdBy: admin,
      client,
      ref: "p1",
      platforms: ["INSTAGRAM", "FACEBOOK"],
      status: "LIVE",
      jobs: [
        {
          platform: "INSTAGRAM",
          status: "PUBLISHED",
          scheduledFor: PUBLISHED,
          publishedAt: PUBLISHED,
          liveUrl: "https://dryrun.enmo.marketing/instagram/x",
        },
      ],
    });
    await createAsset({ client, campaignId: seeded.campaignId, postId: seeded.post.id });
    const postId = seeded.post.id;
    const status = async () => db.post.findUniqueOrThrow({ where: { id: postId } });

    clock.set(PUBLISHED.getTime() + 73 * HOUR_MS);
    await pullMetrics(h.deps, { variantId: seeded.variants.INSTAGRAM!.id, ageHours: 72 }, RUN);
    expect((await variantOf(seeded.variants.INSTAGRAM!.id)).score).not.toBeNull();
    // Not every variant is scored: Facebook never went out.
    expect(await status()).toMatchObject({ status: "LIVE", scoredAt: null });

    // So a teammate can still put Facebook on a day…
    const user = toServiceUser(admin, null);
    const job = await schedule(h.deps, user, {
      postId,
      platform: "FACEBOOK",
      date: "2027-03-10",
    });
    expect(job.status).toBe("SCHEDULED");
    expect((await status()).status).toBe("PUBLISHING");
    // …or drop it: then every variant that counts is scored, and so is the post.
    await cancel(h.deps, user, job.id);
    expect(await status()).toMatchObject({ status: "SCORED", scoredAt: clock.now() });
  });

  it("re-scores the window's variants against a refreshed baseline", async () => {
    const { h, clock, client, admin, knobs } = await start();
    const { variants, publishedAt } = await seedLive({ admin, client, hookSec: 1.6 });
    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    expect(await captureDueMetrics(h.deps, client.id)).toBe(4);
    const before = await variantOf(variants.INSTAGRAM!.id);

    knobs.history = { engagementRate: 0.08, sampleSize: 40, windowDays: 90 };
    const rows = await refreshBaselines(h.deps, client.id);
    expect(rows.map((row) => [row.platform, row.source, row.engagementRate])).toEqual([
      ["INSTAGRAM", "platform_history", 0.08],
      ["FACEBOOK", "platform_history", 0.08],
    ]);
    expect(await rescoreClient(h.deps, client.id)).toBe(2);
    const after = await variantOf(variants.INSTAGRAM!.id);
    expect(after.baselineRate).toBe(0.08);
    expect(after.score).toBeCloseTo(before.engagementRate! / 0.08, 12);
    const slot = await slotScoreOf(client, "INSTAGRAM", publishedAt);
    expect(slot).toMatchObject({ samples: 1 });
    expect(slot!.meanScore).toBeCloseTo(after.score!, 12);
  });
});

describe("scoring events", () => {
  const eventsOf = async (type: string) =>
    (await testDb().realtimeEvent.findMany({ where: { type }, orderBy: { id: "asc" } })).map(
      (row) => row.payload,
    );

  it("announces what changed: a post SCORED, a score that moved, and nothing else", async () => {
    const { h, clock, client, admin, knobs } = await start();
    const { post, publishedAt } = await seedLive({ admin, client, hookSec: 1.6 });
    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    expect(await captureDueMetrics(h.deps, client.id)).toBe(4);
    // The first variant's score moved on its own; the second made the post SCORED.
    expect(await eventsOf("scores.updated")).toEqual([{ clientId: client.id, variants: 1 }]);
    expect(await eventsOf("post.updated")).toEqual([
      expect.objectContaining({ postId: post.id, status: "SCORED" }),
    ]);

    // The weekly re-score finds every score where it was: it announces nothing.
    expect(await rescoreClient(h.deps, client.id)).toBe(2);
    expect(
      await scoreVariant(h.deps, (await testDb().postVariant.findFirstOrThrow()).id, 72),
    ).not.toBeNull();
    expect(await eventsOf("scores.updated")).toHaveLength(1);
    expect(await eventsOf("post.updated")).toHaveLength(1);

    // Against a refreshed baseline every score moves: one event for the whole pass.
    knobs.history = { engagementRate: 0.08, sampleSize: 40, windowDays: 90 };
    await refreshBaselines(h.deps, client.id);
    expect(await rescoreClient(h.deps, client.id)).toBe(2);
    expect(await eventsOf("scores.updated")).toEqual([
      { clientId: client.id, variants: 1 },
      { clientId: client.id, variants: 2 },
    ]);
    expect(await eventsOf("post.updated")).toHaveLength(1);
  });

  it("makes a post SCORED from the weekly re-score with one post.updated", async () => {
    const { h, clock, client, admin } = await start();
    const { post, variants, publishedAt } = await seedLive({ admin, client, hookSec: 0.8 });
    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    // The captures are in, but the job that scores them stopped before it did.
    for (const variant of Object.values(variants)) {
      const capture = expectedCapture(variant, client, "REEL", publishedAt, 72, 0.8);
      await testDb().performanceMetric.create({
        data: {
          variantId: variant.id,
          platform: variant.platform,
          ageHours: 72,
          capturedAt: clock.now(),
          views: capture.views,
          reach: capture.reach,
          likes: capture.likes,
          comments: capture.comments,
          shares: capture.shares,
          saves: capture.saves,
          engagements: capture.likes! + capture.comments! + capture.shares! + (capture.saves ?? 0),
          engagementRate: engagementRate(capture),
          source: "synthetic",
        },
      });
    }
    expect(await rescoreClient(h.deps, client.id)).toBe(2);
    expect(await eventsOf("post.updated")).toEqual([
      expect.objectContaining({ postId: post.id, status: "SCORED" }),
    ]);
    expect(await eventsOf("scores.updated")).toEqual([{ clientId: client.id, variants: 1 }]);
  });
});

describe("scoring under concurrency", () => {
  /**
   * The Monday tick fires tick.metrics and tick.analyst together: each variant's 72h and 168h
   * scorings, a late 72h one and the Analyst's re-score of the whole window can all run at once,
   * for several variants of one slot. Each round uses a fresh slot, so its SlotScore row is also
   * created under the race.
   */
  it("counts each variant once in its slot, with the score of its latest capture", async () => {
    const { h, clock, client, admin } = await start();
    const db = testDb();
    const rounds = 4;
    const hooks = [0.8, 1, 1.6, 2];
    const seeded: { publishedAt: Date; variants: { variant: PostVariant; hookSec: number }[] }[] =
      [];
    for (let round = 0; round < rounds; round++) {
      // Tuesdays at 00:00, 03:00, … in Riyadh: a 3-hour bucket of its own each round.
      const publishedAt = new Date(Date.parse("2027-03-01T21:00:00Z") + round * 3 * HOUR_MS);
      const variants = [];
      for (const [index, hookSec] of hooks.entries()) {
        const live = await seedLive({
          admin,
          client,
          ref: `p${round * hooks.length + index + 1}`,
          platforms: ["INSTAGRAM"],
          hookSec,
          publishedAt,
        });
        variants.push({ variant: live.variants.INSTAGRAM!, hookSec });
      }
      seeded.push({ publishedAt, variants });
    }
    clock.set(seeded.at(-1)!.publishedAt.getTime() + 169 * HOUR_MS);
    // Both checkpoints stored, none scored yet: every scoring below races for the same rows.
    for (const { publishedAt, variants } of seeded) {
      for (const { variant, hookSec } of variants) {
        for (const ageHours of [72, 168]) {
          const capture = expectedCapture(variant, client, "REEL", publishedAt, ageHours, hookSec);
          await db.performanceMetric.create({
            data: {
              variantId: variant.id,
              platform: variant.platform,
              ageHours,
              capturedAt: clock.now(),
              views: capture.views,
              reach: capture.reach,
              likes: capture.likes,
              comments: capture.comments,
              shares: capture.shares,
              saves: capture.saves,
              engagements:
                capture.likes! + capture.comments! + capture.shares! + (capture.saves ?? 0),
              engagementRate: engagementRate(capture),
              source: "synthetic",
            },
          });
        }
      }
    }

    await Promise.all([
      ...seeded.flatMap(({ variants }) =>
        variants.flatMap(({ variant }) => [
          scoreVariant(h.deps, variant.id, 72),
          pullMetrics(h.deps, { variantId: variant.id, ageHours: 168 }, RUN),
          scoreVariant(h.deps, variant.id, 72),
          pullMetrics(h.deps, { variantId: variant.id, ageHours: 72 }, RUN),
        ]),
      ),
      rescoreClient(h.deps, client.id),
      rescoreClient(h.deps, client.id),
    ]);

    const baseline = syntheticOrganicRate(client.id, "INSTAGRAM");
    for (const { publishedAt, variants } of seeded) {
      const finals = variants.map(
        ({ variant, hookSec }) =>
          engagementRate(expectedCapture(variant, client, "REEL", publishedAt, 168, hookSec))! /
          baseline,
      );
      for (const [index, { variant }] of variants.entries()) {
        expect((await variantOf(variant.id)).score).toBeCloseTo(finals[index]!, 12);
        expect(await db.performanceMetric.count({ where: { variantId: variant.id } })).toBe(2);
      }
      const slot = await slotScoreOf(client, "INSTAGRAM", publishedAt);
      expect(slot!.samples, publishedAt.toISOString()).toBe(hooks.length);
      const mean = finals.reduce((sum, score) => sum + score, 0) / finals.length;
      expect(slot!.meanScore, publishedAt.toISOString()).toBeCloseTo(mean, 9);
    }
    const slots = await db.slotScore.findMany({ where: { clientId: client.id } });
    expect(slots).toHaveLength(rounds);
    expect(slots.reduce((sum, row) => sum + row.samples, 0)).toBe(rounds * hooks.length);
  });
});

describe("baselines", () => {
  /** A variant already scored with `rate`, published `daysAgo` before the clock. */
  async function seedScored(
    input: { admin: TestUser; client: Client; clock: FakeClock },
    ref: string,
    rate: number,
    daysAgo: number,
  ) {
    const publishedAt = new Date(input.clock.now().getTime() - daysAgo * DAY_MS);
    const { variants } = await seedLive({
      admin: input.admin,
      client: input.client,
      ref,
      type: "STATIC",
      platforms: ["INSTAGRAM"],
      publishedAt,
    });
    await testDb().postVariant.update({
      where: { id: variants.INSTAGRAM!.id },
      data: { engagementRate: rate, baselineRate: 0.04, score: rate / 0.04, scoredAt: publishedAt },
    });
  }

  it("prefers the platform's history, then ENMO's scored variants from 5, then the benchmark", async () => {
    const { h, clock, client, admin, knobs } = await start();
    clock.set(PUBLISHED.getTime() + 120 * DAY_MS);
    const seeded = { admin, client, clock };
    // A platform that reports no history of its own.
    knobs.history = null;
    for (const [n, rate] of [0.02, 0.03, 0.04, 0.05].entries()) {
      await seedScored(seeded, `p${n + 1}`, rate, 10 + n);
    }
    // Outside the 90-day window: never counted.
    await seedScored(seeded, "p-old", 0.5, 95);

    const benchmark = await refreshBaseline(h.deps, client.id, "INSTAGRAM");
    expect(benchmark).toMatchObject({
      source: "default_benchmark",
      engagementRate: DEFAULT_BENCHMARK_ER.INSTAGRAM,
      sampleSize: 0,
      windowDays: 90,
      computedAt: clock.now(),
    });

    await seedScored(seeded, "p5", 0.06, 20);
    const enmo = await refreshBaseline(h.deps, client.id, "INSTAGRAM");
    expect(enmo).toMatchObject({ source: "enmo_history", sampleSize: 5 });
    expect(enmo.engagementRate).toBeCloseTo((0.02 + 0.03 + 0.04 + 0.05 + 0.06) / 5, 12);

    knobs.history = undefined;
    const history = await refreshBaseline(h.deps, client.id, "INSTAGRAM");
    expect(history).toMatchObject({
      source: "platform_history",
      engagementRate: syntheticOrganicRate(client.id, "INSTAGRAM"),
      sampleSize: 30,
    });
    // Every refresh is kept, so each score can be traced to its baseline.
    expect(await testDb().accountBaseline.count({ where: { clientId: client.id } })).toBe(3);
  });

  it("reuses the newest baseline for a day, then refreshes it", async () => {
    const { h, clock, client } = await start();
    const first = await currentBaseline(h.deps, client.id, "TIKTOK");
    expect(first).toMatchObject({
      source: "platform_history",
      engagementRate: syntheticOrganicRate(client.id, "TIKTOK"),
    });
    clock.advance(23 * HOUR_MS);
    expect((await currentBaseline(h.deps, client.id, "TIKTOK")).id).toBe(first.id);
    clock.advance(2 * HOUR_MS);
    const next = await currentBaseline(h.deps, client.id, "TIKTOK");
    expect(next.id).not.toBe(first.id);
    expect(next.computedAt).toEqual(clock.now());
  });

  it("refreshes only the platforms the client has published on", async () => {
    const { h, client, admin } = await start();
    expect(await refreshBaselines(h.deps, client.id)).toEqual([]);
    await seedLive({ admin, client, type: "TIKTOK", platforms: ["TIKTOK"] });
    const rows = await refreshBaselines(h.deps, client.id);
    expect(rows.map((row) => row.platform)).toEqual(["TIKTOK"]);
  });
});

describe("capture failures", () => {
  it("a refusal fails the pull for good, an outage is left to BullMQ's retries", async () => {
    const { h, clock, client, admin, knobs } = await start();
    const { variants, publishedAt } = await seedLive({ admin, client, platforms: ["INSTAGRAM"] });
    clock.set(publishedAt.getTime() + 25 * HOUR_MS);
    const job = { variantId: variants.INSTAGRAM!.id, ageHours: 24 };

    knobs.fail = new MetricsError("UNAVAILABLE", "Meta is down");
    await expect(pullMetrics(h.deps, job, RUN)).rejects.toBe(knobs.fail);
    knobs.fail = new MetricsError("NOT_FOUND", "the media is gone");
    await expect(pullMetrics(h.deps, job, RUN)).rejects.toBeInstanceOf(UnrecoverableError);
    expect(await testDb().performanceMetric.count()).toBe(0);
  });

  it("keeps a read that failed for good on the variant, with an alert, until one is stored", async () => {
    const { h, clock, client, admin, knobs } = await start();
    const db = testDb();
    const { post, variants, publishedAt } = await seedLive({
      admin,
      client,
      platforms: ["INSTAGRAM"],
    });
    const variantId = variants.INSTAGRAM!.id;
    const job = { variantId, ageHours: 72 };
    const user = toServiceUser(admin, null);
    const alerts = async () => (await listAlerts(h.deps, user, { clientId: client.id })).items;
    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    const failedAt = clock.now();

    // An outage BullMQ retries keeps nothing, until its last attempt.
    knobs.fail = new MetricsError("UNAVAILABLE", "Meta is down");
    await expect(pullMetrics(h.deps, job, RUN)).rejects.toBe(knobs.fail);
    expect(await variantOf(variantId)).toMatchObject({ metricsError: null, metricsErrorAt: null });
    await expect(pullMetrics(h.deps, job, { isLast: true })).rejects.toBe(knobs.fail);
    expect(await variantOf(variantId)).toMatchObject({
      metricsError: "Instagram kept failing (Meta is down); ENMO tries again",
      metricsErrorAt: failedAt,
    });

    // A refusal no retry gets past: the latest reason, the first time.
    clock.set(failedAt.getTime() + HOUR_MS);
    knobs.fail = new MetricsError("NOT_FOUND", "the media is gone");
    await expect(pullMetrics(h.deps, job, RUN)).rejects.toBeInstanceOf(UnrecoverableError);
    const reason = "Instagram no longer has the post; it may have been deleted there";
    expect(await variantOf(variantId)).toMatchObject({
      metricsError: reason,
      metricsErrorAt: failedAt,
    });
    expect(await alerts()).toEqual([
      {
        id: `metrics:${variantId}`,
        kind: "failed",
        entityType: "PostVariant",
        entityId: variantId,
        message: `Metrics for p1 on Instagram can't be read, so the post can't be scored: ${reason}.`,
        clientId: client.id,
        campaignId: post.campaignId,
        postId: post.id,
        href: `/calendar?month=2027-03&client=${client.id}`,
        action: null,
        createdAt: failedAt.toISOString(),
      },
    ]);
    // Raised live once, when it opened.
    const raised = await db.realtimeEvent.findMany({ where: { type: "alert" } });
    expect(raised.map((event) => event.payload)).toEqual([
      {
        kind: "failed",
        entityType: "PostVariant",
        entityId: variantId,
        message:
          "Metrics for p1 on Instagram can't be read, so the post can't be scored: Instagram kept failing (Meta is down); ENMO tries again.",
        clientId: client.id,
        campaignId: post.campaignId,
      },
    ]);
    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe("LIVE");

    // Read at last: stored, scored, and nothing is left to alert on.
    knobs.fail = null;
    await pullMetrics(h.deps, job, RUN);
    expect(await variantOf(variantId)).toMatchObject({ metricsError: null, metricsErrorAt: null });
    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe("SCORED");
    expect(await alerts()).toEqual([]);
    // Open pages are told, so the live alert raised above doesn't linger or come back.
    const resolved = await db.realtimeEvent.findMany({ where: { type: "alert.resolved" } });
    expect(resolved.map((event) => event.payload)).toEqual([
      { entityType: "PostVariant", entityId: variantId, clientId: client.id },
    ]);
    // Another capture of a variant that can be read resolves nothing more.
    clock.set(publishedAt.getTime() + 169 * HOUR_MS);
    await pullMetrics(h.deps, { variantId, ageHours: 168 }, RUN);
    expect(await db.realtimeEvent.count({ where: { type: "alert.resolved" } })).toBe(1);
  });

  it("queues a checkpoint that failed for good again, a few times, then leaves it to the Analyst", async () => {
    const { h, clock, client, admin, knobs } = await start();
    const { variants, publishedAt } = await seedLive({ admin, client, platforms: ["INSTAGRAM"] });
    const data = { variantId: variants.INSTAGRAM!.id, ageHours: 24 };
    const queue = h.deps.queues.queue(JOB_QUEUE[JOB.metricsPull]);
    const failed = (requeue: string | null) =>
      h.waitFor(
        async () =>
          (await (await queue.getJob(jobIds.metricsPull(data, requeue)))?.getState()) === "failed",
      );
    knobs.fail = new MetricsError("REJECTED", "Meta refused the read");
    clock.set(publishedAt.getTime() + 25 * HOUR_MS);

    expect(await metricsTick(h.deps)).toEqual({ queued: 1, requeued: 0 });
    await failed(null);
    for (const token of CAPTURE_RETRY_TOKENS) {
      expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 1 });
      await failed(token);
    }
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });

    knobs.fail = null;
    expect(await captureDueMetrics(h.deps, client.id)).toBe(1);
    expect(await testDb().performanceMetric.count()).toBe(1);
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });
  });

  it("stops looking a week after the last checkpoint came due, and skips archived clients", async () => {
    const { h, clock, client, admin } = await start();
    const { publishedAt } = await seedLive({ admin, client, platforms: ["INSTAGRAM"] });
    clock.set(publishedAt.getTime() + 168 * HOUR_MS + 7 * DAY_MS + HOUR_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });
    expect(await captureDueMetrics(h.deps, client.id)).toBe(0);

    clock.set(publishedAt.getTime() + 25 * HOUR_MS);
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: clock.now() } });
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });
  });
});

describe("live accounts", () => {
  let graph: FakeGraph;
  let tiktok: FakeTikTok;

  beforeAll(async () => {
    graph = await startFakeGraph();
    tiktok = await startFakeTikTok();
  });

  afterAll(async () => {
    await graph.close();
    await tiktok.close();
  });

  beforeEach(() => {
    graph.reset();
    tiktok.reset();
  });

  async function startLive() {
    const clock = new FakeClock(PUBLISHED);
    const h = (harness = await startHarness({
      clock,
      publishMode: "live",
      metaBaseUrl: graph.url,
      tiktokBaseUrl: tiktok.url,
    }));
    const admin = await createUser({ role: "ADMIN" });
    const client = await createClient({ name: "Qahwa Co", timezone: RIYADH });
    return { h, clock, admin, client };
  }

  /** Makes the variant's job a live one, published through `accountId` as `externalId`. */
  async function goLive(variantId: string, accountId: string, externalId: string) {
    await testDb().publishJob.update({
      where: { variantId },
      data: { dryRun: false, socialAccountId: accountId, externalId },
    });
  }

  it("reads a live post through its account; a refused token expires it, with an alert", async () => {
    const { h, clock, admin, client } = await startLive();
    const db = testDb();
    const page = FAKE_META_PAGES[0]!;
    const igUser = page.instagram!.id;
    const media = "17900000000000001";
    const account = await db.socialAccount.create({
      data: {
        clientId: client.id,
        platform: "INSTAGRAM",
        externalId: igUser,
        handle: "qahwa.co",
        accessTokenEnc: h.deps.tokenCipher.encrypt(page.accessToken),
        scopes: [...META_OAUTH_SCOPES],
        status: "ACTIVE",
        isPrimary: true,
        meta: { pageId: page.id, igUserId: igUser, username: "qahwa.co", source: "oauth" },
      },
    });
    const { post, variants, publishedAt } = await seedLive({
      admin,
      client,
      platforms: ["INSTAGRAM"],
      hookSec: 1,
    });
    const variantId = variants.INSTAGRAM!.id;
    await goLive(variantId, account.id, media);
    graph.state.media.set(media, {
      id: media,
      igUserId: igUser,
      containerId: "c1",
      mediaType: "REELS",
      caption: null,
      permalink: "https://www.instagram.com/reel/x/",
    });
    // Dated in the test's time, not the machine's: it went out "now", 73 hours on, too new for the
    // account's history. The fake's own "now" put it inside the window once the real date came
    // within 90 days of PUBLISHED.
    graph.state.mediaTimes.set(media, new Date(publishedAt.getTime() + 73 * HOUR_MS).toISOString());
    graph.state.insights.set(media, {
      views: 9000,
      reach: 4000,
      likes: 300,
      comments: 20,
      shares: 40,
      saved: 40,
    });

    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 2, requeued: 0 });
    await h.waitFor(
      async () => (await db.post.findUniqueOrThrow({ where: { id: post.id } })).status === "SCORED",
    );
    const row = await db.performanceMetric.findUniqueOrThrow({
      where: { variantId_ageHours: { variantId, ageHours: 72 } },
    });
    expect(row).toMatchObject({
      source: "meta",
      views: 9000,
      reach: 4000,
      likes: 300,
      comments: 20,
      shares: 40,
      saves: 40,
      engagements: 400,
    });
    expect(row.engagementRate).toBeCloseTo(0.1, 12);
    expect(graph.sequence()).toContain(`GET /v26.0/${media}/insights`);
    // The account's history has nothing in the window and ENMO has too few scores: the benchmark.
    expect(graph.sequence()).toContain(`GET /v26.0/${igUser}/media`);
    expect(await db.accountBaseline.findFirst()).toMatchObject({ source: "default_benchmark" });
    expect((await variantOf(variantId)).score).toBeCloseTo(
      0.1 / DEFAULT_BENCHMARK_ER.INSTAGRAM,
      12,
    );

    graph.state.invalidTokens.add(page.accessToken);
    clock.set(publishedAt.getTime() + 169 * HOUR_MS);
    await expect(pullMetrics(h.deps, { variantId, ageHours: 168 }, RUN)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    expect(await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })).toMatchObject({
      status: "EXPIRED",
      lastCheckedAt: clock.now(),
    });
    const alert = await db.realtimeEvent.findFirst({
      where: { type: "alert" },
      orderBy: { id: "desc" },
    });
    expect(alert!.payload).toMatchObject({
      kind: "token_expiring",
      entityType: "SocialAccount",
      entityId: account.id,
      clientId: client.id,
    });
    expect((alert!.payload as { message: string }).message).toContain(
      "Instagram account qahwa.co is expired",
    );
    // Nothing is read through it until someone reconnects it; then the checkpoint is taken.
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });
    expect(await captureDueMetrics(h.deps, client.id)).toBe(0);
    graph.state.invalidTokens.clear();
    await db.socialAccount.update({ where: { id: account.id }, data: { status: "ACTIVE" } });
    expect(await metricsTick(h.deps)).toEqual({ queued: 1, requeued: 0 });
    await h.waitFor(async () => (await db.performanceMetric.count({ where: { variantId } })) === 3);
  });

  it("renews a TikTok token TikTok refuses, then reads with the new one", async () => {
    const { h, clock, admin, client } = await startLive();
    const db = testDb();
    const video = "7300000000000000042";
    const account = await db.socialAccount.create({
      data: {
        clientId: client.id,
        platform: "TIKTOK",
        externalId: FAKE_TIKTOK_USER.openId,
        handle: FAKE_TIKTOK_USER.username,
        accessTokenEnc: h.deps.tokenCipher.encrypt("act.connected-creator"),
        refreshTokenEnc: h.deps.tokenCipher.encrypt("rft.connected-creator"),
        tokenExpiresAt: new Date(clock.now().getTime() + 14 * DAY_MS),
        refreshExpiresAt: new Date(clock.now().getTime() + 300 * DAY_MS),
        scopes: [...TIKTOK_SCOPES],
        status: "ACTIVE",
        isPrimary: true,
        meta: { openId: FAKE_TIKTOK_USER.openId, username: FAKE_TIKTOK_USER.username },
      },
    });
    const { variants, publishedAt } = await seedLive({
      admin,
      client,
      type: "TIKTOK",
      platforms: ["TIKTOK"],
      hookSec: 1,
    });
    const variantId = variants.TIKTOK!.id;
    await goLive(variantId, account.id, video);
    tiktok.state.videoStats.set(video, {
      view_count: 5000,
      like_count: 400,
      comment_count: 30,
      share_count: 70,
    });
    tiktok.state.revoked.add("act.connected-creator");
    clock.set(publishedAt.getTime() + 25 * HOUR_MS);

    const refused: unknown = await pullMetrics(h.deps, { variantId, ageHours: 24 }, RUN).then(
      () => null,
      (error: unknown) => error,
    );
    // Renewed: an ordinary failure BullMQ retries, with the account left ACTIVE.
    expect(refused).toBeInstanceOf(MetricsError);
    expect(refused).toMatchObject({ code: "UNAVAILABLE", retryable: true });
    const renewed = await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } });
    expect(renewed.status).toBe("ACTIVE");
    expect(h.deps.tokenCipher.decrypt(renewed.accessTokenEnc)).not.toBe("act.connected-creator");

    await pullMetrics(h.deps, { variantId, ageHours: 24 }, RUN);
    expect(tiktok.sequence()).toEqual([
      "POST /v2/video/query/",
      "POST /v2/oauth/token/",
      "POST /v2/video/query/",
    ]);
    const row = await db.performanceMetric.findUniqueOrThrow({
      where: { variantId_ageHours: { variantId, ageHours: 24 } },
    });
    expect(row).toMatchObject({
      source: "tiktok",
      views: 5000,
      reach: null,
      likes: 400,
      comments: 30,
      shares: 70,
      saves: null,
      engagements: 500,
    });
    expect(row.engagementRate).toBeCloseTo(0.1, 12);
  });

  it("alerts on a TikTok account without video.list, whose reads are refused, until it is reconnected", async () => {
    const { h, clock, admin, client } = await startLive();
    const db = testDb();
    const video = "7300000000000000077";
    // Connected before the metrics pull asked for video.list: it publishes, but can't be read.
    const granted = ["user.info.basic", "video.publish", "video.upload"];
    const account = await db.socialAccount.create({
      data: {
        clientId: client.id,
        platform: "TIKTOK",
        externalId: FAKE_TIKTOK_USER.openId,
        handle: FAKE_TIKTOK_USER.username,
        accessTokenEnc: h.deps.tokenCipher.encrypt("act.before-metrics"),
        refreshTokenEnc: h.deps.tokenCipher.encrypt("rft.before-metrics"),
        tokenExpiresAt: new Date(clock.now().getTime() + 14 * DAY_MS),
        refreshExpiresAt: new Date(clock.now().getTime() + 300 * DAY_MS),
        scopes: granted,
        status: "ACTIVE",
        isPrimary: true,
        meta: { openId: FAKE_TIKTOK_USER.openId, username: FAKE_TIKTOK_USER.username },
      },
    });
    tiktok.state.accessTokens.set("act.before-metrics", {
      openId: FAKE_TIKTOK_USER.openId,
      scopes: granted,
      expiresAt: Date.now() + DAY_MS,
    });
    const { post, variants, publishedAt } = await seedLive({
      admin,
      client,
      type: "TIKTOK",
      platforms: ["TIKTOK"],
      hookSec: 1,
    });
    const variantId = variants.TIKTOK!.id;
    await goLive(variantId, account.id, video);
    tiktok.state.videoStats.set(video, {
      view_count: 5000,
      like_count: 400,
      comment_count: 30,
      share_count: 70,
    });
    const user = toServiceUser(admin, null);
    const alerts = async () => (await listAlerts(h.deps, user, { clientId: client.id })).items;
    const accountAlert = {
      id: `social-account:${account.id}`,
      kind: "token_expiring",
      message: `TikTok account ${FAKE_TIKTOK_USER.username}: its token lacks video.list, so its posts' metrics can't be read or scored; reconnect it and grant it.`,
      href: `/clients/${client.id}?tab=accounts`,
    };
    // The Command Center says so before any read fails.
    expect(await alerts()).toEqual([expect.objectContaining(accountAlert)]);

    clock.set(publishedAt.getTime() + 73 * HOUR_MS);
    await expect(pullMetrics(h.deps, { variantId, ageHours: 72 }, RUN)).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
    expect(tiktok.sequence()).toContain("POST /v2/video/query/");
    // Publishing is unaffected: the account stays ACTIVE.
    expect((await db.socialAccount.findUniqueOrThrow({ where: { id: account.id } })).status).toBe(
      "ACTIVE",
    );
    const reason =
      "TikTok refused the read: the account's token lacks video.list; reconnect the account and grant it";
    expect((await variantOf(variantId)).metricsError).toBe(reason);
    expect(await alerts()).toEqual(
      expect.arrayContaining([
        expect.objectContaining(accountAlert),
        expect.objectContaining({
          id: `metrics:${variantId}`,
          kind: "failed",
          message: `Metrics for p1 on TikTok can't be read, so the post can't be scored: ${reason}.`,
          postId: post.id,
          href: `/clients/${client.id}?tab=accounts`,
        }),
      ]),
    );
    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe("LIVE");

    // Reconnected with video.list: the Analyst's inline capture reads it, and the post is scored.
    tiktok.state.accessTokens.set("act.before-metrics", {
      openId: FAKE_TIKTOK_USER.openId,
      scopes: [...TIKTOK_SCOPES],
      expiresAt: Date.now() + DAY_MS,
    });
    await db.socialAccount.update({
      where: { id: account.id },
      data: { scopes: [...TIKTOK_SCOPES] },
    });
    expect(await captureDueMetrics(h.deps, client.id)).toBe(2);
    expect((await variantOf(variantId)).metricsError).toBeNull();
    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe("SCORED");
    expect(await alerts()).toEqual([]);
  });

  it("never simulates a live post whose account was removed", async () => {
    const { h, clock, admin, client } = await startLive();
    const db = testDb();
    const page = FAKE_META_PAGES[0]!;
    const account = await db.socialAccount.create({
      data: {
        clientId: client.id,
        platform: "FACEBOOK",
        externalId: page.id,
        handle: page.name,
        accessTokenEnc: h.deps.tokenCipher.encrypt(page.accessToken),
        scopes: [...META_OAUTH_SCOPES],
        status: "ACTIVE",
        isPrimary: true,
        meta: { pageId: page.id, source: "oauth" },
      },
    });
    const { post, variants, publishedAt } = await seedLive({
      admin,
      client,
      platforms: ["FACEBOOK"],
      hookSec: 1,
    });
    const variantId = variants.FACEBOOK!.id;
    await goLive(variantId, account.id, `${page.id}_900`);
    // Removing the account nulls the job's socialAccountId; the post itself really went out.
    await db.socialAccount.delete({ where: { id: account.id } });
    expect(await db.publishJob.findUniqueOrThrow({ where: { variantId } })).toMatchObject({
      dryRun: false,
      socialAccountId: null,
    });

    clock.set(publishedAt.getTime() + 169 * HOUR_MS);
    expect(await metricsTick(h.deps)).toEqual({ queued: 0, requeued: 0 });
    expect(await captureDueMetrics(h.deps, client.id)).toBe(0);
    await pullMetrics(h.deps, { variantId, ageHours: 72 }, RUN);
    expect(await db.performanceMetric.count({ where: { variantId } })).toBe(0);
    expect(await db.post.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "LIVE",
      scoredAt: null,
    });
    // Nor does its simulated account stand in for the platform's history.
    expect(await refreshBaseline(h.deps, client.id, "FACEBOOK")).toMatchObject({
      source: "default_benchmark",
    });
    expect(graph.sequence()).toEqual([]);
  });
});
