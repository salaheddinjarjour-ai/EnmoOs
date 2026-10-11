import type { AnalystReport, Client, LearningLog, Post, PublishJob, User } from "@enmo/db";
import {
  COPY_SHAPE_BY_POST_TYPE,
  CopywriterInput,
  CopywriterOutput,
  LearningMetric,
  STRATEGIST_LIMITS,
  StrategistInput,
  StrategistOutput,
  addIsoDays,
  canonicalGraph,
  captureAgesFor,
  estimatePlan,
  isStrategyLearningMetric,
  scoringAgesFor,
  type Brief,
  type GrowthDto,
  type LearningCreatedPayload,
  type ManagerPlanOutput,
  type Platform,
  type PostType,
} from "@enmo/shared";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PIPELINE_ACTIONS } from "../../src/config";
import { analysisWeekOf } from "../../src/learning/analyst";
import { AnalystReportStats } from "../../src/learning/analyst-report";
import { FakeClock, HOUR_MS } from "../../src/lib/clock";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import { startHarness, type Harness } from "../helpers/harness";
import { apiFor, eventsOfType } from "./phase4.fixtures";

/*
 * Phase 6 exit test "content visibly improves week over week" (DESIGN "Phase 6",
 * phase6.week-over-week), on the harness with MockLlm, MockProvider, dry-run publishers,
 * SyntheticMetrics (hooks under 1.2s earn about 3× the engagement rate) and a FakeClock, on the
 * default pipeline (strategy, then write → direct → adapt → qa per post). One client in Riyadh
 * runs a twelve-post campaign a week for three weeks on Instagram, Facebook and TikTok, each
 * published Monday to Thursday so that every variant has its 72h numbers by the next Monday's
 * 06:00 UTC Analyst tick:
 *   week 1  the Strategist has nothing to go on and spreads video hooks on both sides of 1.2s; the
 *           posts go out, tick.metrics takes the 24h (IG stories: 20h) checkpoints on Friday and the
 *           72h ones by Monday, scoring every variant against the account's baseline until every
 *           post is SCORED, and the Monday Analyst writes a hook-timing learning with lift > 1.5,
 *           announced (learning.created) and signed in the campaign thread;
 *   week 2  the Strategist runs before any Copywriter, is offered that learning, applies it (every
 *           video's hook at 1.0s, which the Copywriter honours), the learning becomes applied in
 *           this campaign, week 1 is re-scored from its 168h numbers, and the week's mean score
 *           rises to at least 1.2× week 1's;
 *   week 3  the learning is offered only as recently applied context, never again as unapplied,
 *           the hooks stay fast, and the Analyst doesn't repeat it;
 * and the growth API's weekly scores rise from week 1. This proves the loop closes on synthetic
 * data only; real improvement needs live accounts.
 */

/** Monday 1 March 2027, 06:00 UTC (09:00 in Riyadh): ANALYST_CRON's hour. */
const WEEK_1 = "2027-03-01";
const RIYADH = "Asia/Riyadh";
const PLATFORMS: readonly Platform[] = ["INSTAGRAM", "FACEBOOK", "TIKTOK"];
const FEEDS: readonly Platform[] = ["INSTAGRAM", "FACEBOOK"];
const FAST_HOOK_SEC = 1.2;

/**
 * Each post on every brief platform that takes its type (TikTok has no stories; a TikTok goes to
 * TikTok only): seven variants on Instagram and Facebook and eight on TikTok, which fits the slot
 * rules (two a day per platform, Monday to Thursday). With the default hook spread by ref, the
 * TikToks p2 and p5 land their hooks early and the other six videos late.
 */
const POSTS: readonly { type: PostType; platforms: readonly Platform[]; day: number }[] = [
  { type: "REEL", platforms: PLATFORMS, day: 0 },
  { type: "TIKTOK", platforms: ["TIKTOK"], day: 0 },
  { type: "STORY", platforms: FEEDS, day: 0 },
  { type: "REEL", platforms: PLATFORMS, day: 1 },
  { type: "TIKTOK", platforms: ["TIKTOK"], day: 1 },
  { type: "REEL", platforms: PLATFORMS, day: 1 },
  { type: "STORY", platforms: FEEDS, day: 2 },
  { type: "TIKTOK", platforms: ["TIKTOK"], day: 2 },
  { type: "TIKTOK", platforms: ["TIKTOK"], day: 2 },
  { type: "STORY", platforms: FEEDS, day: 3 },
  { type: "TIKTOK", platforms: ["TIKTOK"], day: 3 },
  { type: "STORY", platforms: FEEDS, day: 3 },
];
const PUBLISHING_DAYS = 4;
const VARIANTS_PER_WEEK = POSTS.reduce((sum, post) => sum + post.platforms.length, 0);
const VIDEO_COUNT = POSTS.filter((post) => COPY_SHAPE_BY_POST_TYPE[post.type] === "script").length;
const FAST_WEEK_1 = ["p2", "p5"];

const isVideo = (type: PostType) => COPY_SHAPE_BY_POST_TYPE[type] === "script";
const mondayAt0600Utc = (monday: string) => `${monday}T06:00:00.000Z`;
const weekDate = (weekOf: string) => new Date(`${weekOf}T00:00:00.000Z`);

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

interface Loop {
  h: Harness;
  admin: User;
  client: Client;
  cookie: string;
}

interface CampaignWeek {
  weekOf: string;
  campaignId: string;
  threadId: string;
  graphId: string;
  posts: Post[];
  jobs: PublishJob[];
}

/** The week's campaign: brief locked, plan v1 (strategy first) waiting for approval. */
async function seedCampaign(loop: Loop, weekOf: string): Promise<CampaignWeek> {
  const db = testDb();
  const types = POSTS.map((post) => post.type);
  const brief: Brief = {
    clientId: loop.client.id,
    title: `Iced Line, week of ${weekOf}`,
    objective: "Drive trial of the iced line after iftar.",
    productFocus: "iced line",
    audience: "Young professionals in Riyadh",
    keyMessages: ["Cold brew, done properly."],
    platforms: [...PLATFORMS],
    postCount: POSTS.length,
    postMix: [...new Set(types)].map((type) => ({
      type,
      count: types.filter((other) => other === type).length,
    })),
    window: { start: weekOf, end: addIsoDays(weekOf, PUBLISHING_DAYS - 1) },
    cadenceNotes: null,
    constraints: [],
    assumptions: [],
  };
  const posts = POSTS.map((spec, i) => ({
    ref: `p${i + 1}`,
    type: spec.type,
    platforms: [...spec.platforms],
    targetDate: addIsoDays(weekOf, spec.day),
    angle: `Golden hour ${i + 1}: the iced line after iftar`,
    pillarHint: null,
  }));
  const plan: ManagerPlanOutput = {
    summary: `${posts.length} posts for Instagram, Facebook and TikTok, Monday to Thursday.`,
    posts,
    nodes: canonicalGraph(posts, loop.h.deps.config.PIPELINE_ACTIONS),
  };
  const campaign = await db.campaign.create({
    data: {
      clientId: loop.client.id,
      name: brief.title,
      status: "PLANNING",
      brief,
      briefLockedAt: loop.h.clock.now(),
      createdById: loop.admin.id,
      thread: { create: {} },
    },
    include: { thread: true },
  });
  const graph = await db.taskGraph.create({
    data: {
      campaignId: campaign.id,
      version: 1,
      summary: plan.summary,
      graph: plan,
      estimate: estimatePlan(plan),
    },
  });
  return {
    weekOf,
    campaignId: campaign.id,
    threadId: campaign.thread!.id,
    graphId: graph.id,
    posts: [],
    jobs: [],
  };
}

function waitForPosts(loop: Loop, week: CampaignWeek, status: Post["status"]): Promise<Post[]> {
  return loop.h.waitFor(async () => {
    const posts = await testDb().post.findMany({
      where: { campaignId: week.campaignId },
      orderBy: { createdAt: "asc" },
    });
    return posts.length === POSTS.length && posts.every((post) => post.status === status)
      ? posts.sort((a, b) => Number(a.ref.slice(1)) - Number(b.ref.slice(1)))
      : null;
  }, 150_000);
}

/**
 * Plan approved, every post through the pipeline and approved, then each slot in turn: the clock
 * moves to it and tick.publish sends what came due, each published at its own slot.
 */
async function produceAndPublish(loop: Loop, week: CampaignWeek): Promise<void> {
  const { h } = loop;
  const api = apiFor(h, loop.cookie);
  await api("POST", `/v1/task-graphs/${week.graphId}/approve`, {});
  const inApproval = await waitForPosts(loop, week, "PENDING_APPROVAL");
  const rounds = await testDb().approvalRequest.findMany({
    where: { postId: { in: inApproval.map((post) => post.id) }, status: "PENDING" },
  });
  expect(rounds).toHaveLength(POSTS.length);
  await api("POST", "/v1/approvals/approve-all", { requestIds: rounds.map((round) => round.id) });
  await waitForPosts(loop, week, "SCHEDULED");

  const jobs = await testDb().publishJob.findMany({
    where: { variant: { post: { campaignId: week.campaignId } } },
    orderBy: { scheduledFor: "asc" },
  });
  expect(jobs).toHaveLength(VARIANTS_PER_WEEK);
  const slots = [...new Set(jobs.map((job) => job.scheduledFor.toISOString()))];
  for (const slot of slots) {
    h.clock.set(slot);
    await h.runTick("tick.publish");
    await h.waitFor(async () => {
      const due = await testDb().publishJob.findMany({
        where: { id: { in: jobs.map((job) => job.id) }, scheduledFor: new Date(slot) },
      });
      return due.every((job) => job.status === "PUBLISHED");
    }, 30_000);
  }
  week.posts = await waitForPosts(loop, week, "LIVE");
  week.jobs = await testDb().publishJob.findMany({
    where: { id: { in: jobs.map((job) => job.id) } },
    orderBy: { publishedAt: "asc" },
  });
  // Every variant went out in the week it is analysed for, Monday to Thursday.
  for (const job of week.jobs) {
    expect(job.dryRun).toBe(true);
    expect(job.publishedAt!.toISOString()).toBe(job.scheduledFor.toISOString());
    expect(job.publishedAt!.getTime()).toBeLessThan(
      Date.parse(`${addIsoDays(week.weekOf, PUBLISHING_DAYS)}T00:00:00+03:00`),
    );
  }
}

/** Each variant of the week with its type, publication and the capture ages it has. */
async function capturesOf(week: CampaignWeek) {
  const variants = await testDb().postVariant.findMany({
    where: { post: { campaignId: week.campaignId } },
    include: {
      post: { select: { type: true } },
      publishJob: { select: { publishedAt: true } },
      metrics: { orderBy: { ageHours: "asc" } },
    },
  });
  return variants.map((variant) => ({
    variant,
    publishedAt: variant.publishJob!.publishedAt!,
    ages: variant.metrics.map((metric) => metric.ageHours),
    metricAt: (age: number) => variant.metrics.find((metric) => metric.ageHours === age)!,
    captureAges: captureAgesFor(variant.platform, variant.post.type),
    scoringAge: scoringAgesFor(variant.platform, variant.post.type)[0]!,
  }));
}

/** The ages of `capture.captureAges` due by `now`. */
const dueBy = (capture: { publishedAt: Date; captureAges: readonly number[] }, now: Date) =>
  capture.captureAges.filter(
    (age) => capture.publishedAt.getTime() + age * HOUR_MS <= now.getTime(),
  );

/**
 * The Friday after the week's last post went out: tick.metrics takes every variant's first
 * checkpoint (24h, an Instagram story's 20h) and the 72h ones already due, and scores exactly
 * the variants whose scoring capture is in.
 */
async function midweekCheckpoints(loop: Loop, week: CampaignWeek): Promise<void> {
  const { h } = loop;
  const lastOut = week.jobs.at(-1)!.publishedAt!.getTime();
  h.clock.set(lastOut + 24 * HOUR_MS);
  const now = h.clock.now();
  await h.runTick("tick.metrics");
  // Each checkpoint due is stored, and scored (a job stores its capture, then scores it) when it
  // is the variant's scoring one.
  const captures = await h.waitFor(async () => {
    const all = await capturesOf(week);
    return all.every(
      (capture) =>
        capture.ages.join() === dueBy(capture, now).join() &&
        (capture.variant.score !== null || !capture.ages.includes(capture.scoringAge)),
    )
      ? all
      : null;
  }, 60_000);
  let early = 0;
  for (const capture of captures) {
    const due = dueBy(capture, now);
    expect(due[0]).toBe(capture.captureAges[0]);
    expect(capture.metricAt(due[0]!).source).toBe("synthetic");
    const scored = due.includes(capture.scoringAge);
    expect(capture.variant.score !== null, `${capture.variant.id}`).toBe(scored);
    if (!scored) early += 1;
  }
  // Some variants are still waiting for their 72h numbers.
  expect(early).toBeGreaterThan(0);
}

/**
 * The next Monday at 06:00 UTC: tick.metrics captures and scores every variant (72h is due for
 * all of them by then, and 168h for the week before), then tick.analyst reads the week.
 */
async function analyse(
  loop: Loop,
  week: CampaignWeek,
): Promise<{ report: AnalystReport; learnings: LearningLog[]; stats: AnalystReportStats }> {
  const { h } = loop;
  h.clock.set(mondayAt0600Utc(addIsoDays(week.weekOf, 7)));
  expect(analysisWeekOf(h.clock.now(), RIYADH)).toBe(week.weekOf);
  await h.runTick("tick.metrics");
  await h.waitFor(
    async () =>
      (await testDb().postVariant.count({
        where: { post: { campaignId: week.campaignId }, score: { not: null } },
      })) === VARIANTS_PER_WEEK,
    60_000,
  );
  week.posts = await waitForPosts(loop, week, "SCORED");
  await expectScoredFrom(loop, week, (capture) => capture.scoringAge);

  await h.runTick("tick.analyst");
  const report = await h.waitFor(
    () =>
      testDb().analystReport.findUnique({
        where: {
          clientId_weekOf: { clientId: loop.client.id, weekOf: weekDate(week.weekOf) },
        },
      }),
    60_000,
  );
  const learnings = await testDb().learningLog.findMany({
    where: { reportId: report.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return { report, learnings, stats: AnalystReportStats.parse(report.stats) };
}

/**
 * Every variant of the week scored from its capture at `ageOf(capture)`: score = that capture's
 * engagement rate ÷ the client's platform baseline (here the simulated account's own history).
 */
async function expectScoredFrom(
  loop: Loop,
  week: CampaignWeek,
  ageOf: (capture: Awaited<ReturnType<typeof capturesOf>>[number]) => number,
): Promise<void> {
  const db = testDb();
  // A capture is stored before its job scores it: wait for the scores to have caught up.
  const captures = await loop.h.waitFor(async () => {
    const all = await capturesOf(week);
    return all.every(
      (capture) =>
        capture.ages.includes(ageOf(capture)) &&
        capture.variant.engagementRate === capture.metricAt(ageOf(capture)).engagementRate,
    )
      ? all
      : null;
  }, 60_000);
  for (const capture of captures) {
    const { variant } = capture;
    const metric = capture.metricAt(ageOf(capture));
    const baseline = await db.accountBaseline.findFirstOrThrow({
      where: { clientId: loop.client.id, platform: variant.platform },
      orderBy: [{ computedAt: "desc" }, { id: "desc" }],
    });
    expect(baseline.source).toBe("platform_history");
    expect(variant.baselineRate).toBeCloseTo(baseline.engagementRate, 12);
    expect(variant.engagementRate).toBeCloseTo(metric.engagementRate!, 12);
    expect(variant.score).toBeCloseTo(metric.engagementRate! / baseline.engagementRate, 12);
  }
}

/**
 * The week's strategy task, checked to have run before every Copywriter: each write waits on it,
 * the Strategist's LLM calls all came before the first Copywriter's (AgentRun rows are stamped by
 * the database, not the FakeClock), and each Copywriter was handed its post's angle and timing.
 */
async function strategyOf(week: CampaignWeek) {
  const db = testDb();
  const task = await db.agentTask.findFirstOrThrow({
    where: { graphId: week.graphId, action: "strategy" },
  });
  expect(task.status).toBe("SUCCEEDED");
  const strategy = {
    input: StrategistInput.parse(task.input),
    output: StrategistOutput.parse(task.output),
  };
  const writes = await db.agentTask.findMany({
    where: { graphId: week.graphId, action: "write" },
    include: { post: { select: { ref: true } } },
  });
  expect(new Set(writes.map((write) => write.postId)).size).toBe(POSTS.length);
  for (const write of writes) {
    // A revision's rewrite (n3.r1) follows its QA instead; the planned ones wait on the strategy.
    if (!write.nodeKey.includes(".")) expect(write.dependsOn).toContain(task.id);
    const angle = strategy.output.angles.find((a) => a.postRef === write.post!.ref)!;
    const { post } = CopywriterInput.parse(write.input);
    expect(post, write.post!.ref).toMatchObject({
      angle: angle.angle,
      hook: angle.hook,
      pillar: angle.pillar,
      targetHookSec: angle.targetHookSec,
    });
  }
  const runs = await db.agentRun.findMany({
    where: { task: { graphId: week.graphId }, agent: { in: ["STRATEGIST", "COPYWRITER"] } },
    select: { agent: true, createdAt: true },
  });
  const lastStrategist = Math.max(
    ...runs.filter((run) => run.agent === "STRATEGIST").map((run) => run.createdAt.getTime()),
  );
  const firstCopywriter = Math.min(
    ...runs.filter((run) => run.agent === "COPYWRITER").map((run) => run.createdAt.getTime()),
  );
  expect(lastStrategist).toBeLessThanOrEqual(firstCopywriter);
  return strategy;
}

/** Each video's hook timing as written, by ref. */
function hookTimings(posts: readonly Post[]): Record<string, number> {
  return Object.fromEntries(
    posts
      .filter((post) => isVideo(post.type))
      .map((post) => [post.ref, CopywriterOutput.parse(post.copy).script!.hookTimestampSec]),
  );
}

const isHookLearning = (learning: Pick<LearningLog, "metric" | "direction">) =>
  learning.metric === "hook_sec" && learning.direction === "lower";

describe("phase6.week-over-week", () => {
  it("learns from week 1, applies it in week 2, and never offers it again", async () => {
    const h = (harness = await startHarness({ clock: new FakeClock(mondayAt0600Utc(WEEK_1)) }));
    expect(h.deps.config.PIPELINE_ACTIONS).toEqual(DEFAULT_PIPELINE_ACTIONS);
    const admin = await createUser({ role: "ADMIN", name: "Salah" });
    const client = await createClient({
      name: "Qahwa Co",
      timezone: RIYADH,
      enabledPlatforms: [...PLATFORMS],
    });
    const loop: Loop = {
      h,
      admin,
      client,
      cookie: await sessionCookieFor(admin, { now: h.clock.now() }),
    };
    const db = testDb();

    /* ─── week 1: nothing learned yet ─────────────────────────────────────────────────────── */
    const week1 = await seedCampaign(loop, WEEK_1);
    await produceAndPublish(loop, week1);
    const strategy1 = await strategyOf(week1);
    expect(strategy1.input.learnings).toEqual({ unapplied: [], recentlyApplied: [] });
    expect(strategy1.input.analystBrief).toBeNull();
    const hooks1 = hookTimings(week1.posts);
    expect(Object.keys(hooks1)).toHaveLength(VIDEO_COUNT);
    const fast1 = Object.keys(hooks1).filter((ref) => hooks1[ref]! < FAST_HOOK_SEC);
    // The Copywriter wrote the hooks the Strategist timed, on both sides of 1.2s.
    expect(fast1).toEqual(FAST_WEEK_1);
    expect(Object.values(hooks1).some((sec) => sec >= FAST_HOOK_SEC)).toBe(true);
    for (const post of week1.posts.filter((candidate) => isVideo(candidate.type))) {
      expect(post.targetHookSec, post.ref).toBe(hooks1[post.ref]);
    }

    await midweekCheckpoints(loop, week1);
    const analysis1 = await analyse(loop, week1);
    expect(analysis1.stats).toMatchObject({
      scoredPosts: POSTS.length,
      scoredVariants: VARIANTS_PER_WEEK,
    });
    for (const capture of await capturesOf(week1)) {
      // 24h and 72h in (an IG story's one 20h capture), 168h not yet due.
      expect(capture.ages).toEqual(
        capture.captureAges.length === 1 ? capture.captureAges : [24, 72],
      );
    }
    const hookLearning = analysis1.learnings.find(isHookLearning)!;
    expect(hookLearning).toMatchObject({
      clientId: client.id,
      threshold: FAST_HOOK_SEC,
      applied: false,
      appliedAt: null,
      appliesTo: { platforms: PLATFORMS, postTypes: ["REEL", "TIKTOK"] },
    });
    expect(hookLearning.computedLift).toBeGreaterThan(1.5);
    expect(hookLearning.evidencePostIds.length).toBeGreaterThanOrEqual(2);
    expect([...hookLearning.evidencePostIds].sort()).toEqual(
      week1.posts
        .filter((post) => fast1.includes(post.ref))
        .map((post) => post.id)
        .sort(),
    );
    // The Analyst announces its learnings and signs its note once the report row is committed, so
    // they can trail the row the wait above ended on: wait for the event instead of reading once.
    const created = await h.waitFor(async () => {
      const events = await eventsOfType<LearningCreatedPayload>("learning.created");
      return events.some((event) => event.learningId === hookLearning.id) ? events : null;
    }, 60_000);
    expect(created).toContainEqual({
      learningId: hookLearning.id,
      clientId: client.id,
      takeaway: hookLearning.takeaway,
    });
    const note1 = await db.chatMessage.findFirst({
      where: { threadId: week1.threadId, agent: "ANALYST" },
    });
    expect(note1?.content).toContain(`week of ${WEEK_1}: ${POSTS.length} posts scored`);

    /* ─── week 2: the Strategist applies it ───────────────────────────────────────────────── */
    const week2 = await seedCampaign(loop, addIsoDays(WEEK_1, 7));
    const strategisedAt = h.clock.now();
    await produceAndPublish(loop, week2);
    const strategy2 = await strategyOf(week2);
    const offered = strategy2.input.learnings.unapplied.find(
      (learning) => learning.id === hookLearning.id,
    );
    expect(offered).toMatchObject({ metric: "hook_sec", direction: "lower", threshold: 1.2 });
    expect(strategy2.input.analystBrief).toBe(analysis1.report.strategistBrief);
    expect(strategy2.output.appliedLearningIds).toContain(hookLearning.id);
    const videoAngles = strategy2.output.angles.filter(
      (angle) => week2.posts.find((post) => post.ref === angle.postRef)!.type !== "STORY",
    );
    expect(videoAngles).toHaveLength(VIDEO_COUNT);
    for (const angle of videoAngles) {
      // Strictly under the threshold: SyntheticMetrics counts a 1.2s hook as a slow one.
      expect(angle.targetHookSec!, angle.postRef).toBeLessThan(FAST_HOOK_SEC);
      expect(angle.learningIds, angle.postRef).toContain(hookLearning.id);
    }
    const applied = await db.learningLog.findUniqueOrThrow({ where: { id: hookLearning.id } });
    expect(applied).toMatchObject({
      applied: true,
      appliedAt: strategisedAt,
      appliedInCampaignId: week2.campaignId,
    });
    // Only what a strategy sets is offered, and every learning applied changed the posts citing it;
    // week 1's other findings (a post type, a time of day) stay the team's, never used up.
    const offeredIds = strategy2.input.learnings.unapplied.map((learning) => learning.id);
    for (const learning of analysis1.learnings) {
      const actionable = isStrategyLearningMetric(LearningMetric.parse(learning.metric));
      expect(offeredIds.includes(learning.id), learning.takeaway).toBe(actionable);
      const row = await db.learningLog.findUniqueOrThrow({ where: { id: learning.id } });
      expect(row.applied, learning.takeaway).toBe(
        strategy2.output.appliedLearningIds.includes(learning.id),
      );
      if (!actionable) expect(row.appliedInCampaignId).toBeNull();
    }
    for (const angle of strategy2.output.angles) {
      for (const id of angle.learningIds) {
        const learning = strategy2.input.learnings.unapplied.find((entry) => entry.id === id)!;
        if (learning.metric === "hook_type") expect(angle.hookType).toBe(learning.category);
        if (learning.metric === "pillar") expect(angle.pillar).toBe(learning.category);
      }
    }
    for (const post of week2.posts.filter((candidate) => isVideo(candidate.type))) {
      expect(post.targetHookSec, post.ref).toBe(1);
    }
    // The Copywriter's scripts honour it.
    expect(Object.values(hookTimings(week2.posts))).toEqual(Array(VIDEO_COUNT).fill(1));
    const note2 = await db.chatMessage.findFirst({
      where: { threadId: week2.threadId, agent: "STRATEGIST", content: { startsWith: "Strategy" } },
    });
    expect(note2?.content).toContain(hookLearning.takeaway.replace(/\.$/, ""));

    const analysis2 = await analyse(loop, week2);
    // Week 1 is re-scored from its 168h numbers (an IG story keeps its 20h score).
    await expectScoredFrom(loop, week1, (capture) =>
      capture.captureAges.length === 1 ? capture.scoringAge : 168,
    );
    expect(analysis2.stats.meanScore!).toBeGreaterThanOrEqual(1.2 * analysis1.stats.meanScore!);
    // Hook timing no longer splits anything, and it was said: the Analyst doesn't repeat it.
    expect(analysis2.learnings.filter(isHookLearning)).toEqual([]);

    /* ─── week 3: context only ────────────────────────────────────────────────────────────── */
    const week3 = await seedCampaign(loop, addIsoDays(WEEK_1, 14));
    await produceAndPublish(loop, week3);
    const strategy3 = await strategyOf(week3);
    expect(strategy3.input.learnings.unapplied.map((learning) => learning.id)).not.toContain(
      hookLearning.id,
    );
    expect(strategy3.input.learnings.recentlyApplied.length).toBeLessThanOrEqual(
      STRATEGIST_LIMITS.recentlyAppliedMax,
    );
    expect(STRATEGIST_LIMITS.recentlyAppliedMax).toBe(3);
    expect(strategy3.input.learnings.recentlyApplied.map((learning) => learning.id)).toContain(
      hookLearning.id,
    );
    expect(strategy3.output.appliedLearningIds).not.toContain(hookLearning.id);
    expect(Object.values(hookTimings(week3.posts))).toEqual(Array(VIDEO_COUNT).fill(1));
    const still = await db.learningLog.findUniqueOrThrow({ where: { id: hookLearning.id } });
    expect(still).toMatchObject({
      appliedAt: strategisedAt,
      appliedInCampaignId: week2.campaignId,
    });

    const analysis3 = await analyse(loop, week3);
    expect(analysis3.learnings.filter(isHookLearning)).toEqual([]);
    expect(analysis3.stats.meanScore!).toBeGreaterThanOrEqual(1.2 * analysis1.stats.meanScore!);
    // Every learning written since week 1 was applied at most once, in the campaign after it.
    const unappliedHook = await db.learningLog.count({
      where: { clientId: client.id, metric: "hook_sec", direction: "lower", applied: false },
    });
    expect(unappliedHook).toBe(0);

    /* ─── the growth API ──────────────────────────────────────────────────────────────────── */
    const growth = await apiFor(h, loop.cookie)<GrowthDto>(
      "GET",
      `/v1/dashboard/growth?clientId=${client.id}`,
    );
    const weeks = [week1, week2, week3].map((week) => week.weekOf);
    const series = weeks.map(
      (weekOf) => growth.weeklyScores.find((point) => point.weekOf === weekOf)?.meanScore ?? null,
    );
    expect(series.every((score) => score !== null)).toBe(true);
    const [first, second, third] = series as number[];
    expect(second!).toBeGreaterThanOrEqual(1.2 * first!);
    expect(third!).toBeGreaterThanOrEqual(1.2 * first!);
    expect(
      growth.weeklyScores.filter((point) => weeks.includes(point.weekOf)).map((p) => p.posts),
    ).toEqual([POSTS.length, POSTS.length, POSTS.length]);
    expect(growth.weeklyScores.map((point) => point.weekOf)).toEqual(
      [...growth.weeklyScores.map((point) => point.weekOf)].sort(),
    );
  }, 480_000);
});
