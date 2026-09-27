import type { AnalystReport, Client, LearningLog, Post, User } from "@enmo/db";
import {
  COPY_SHAPE_BY_POST_TYPE,
  CopywriterOutput,
  StrategistInput,
  StrategistOutput,
  addIsoDays,
  canonicalGraph,
  estimatePlan,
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
import { FakeClock } from "../../src/lib/clock";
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
 * runs a six-post campaign a week for three weeks, each published Monday to Thursday so that every
 * variant has its 72h numbers by the next Monday's 06:00 UTC Analyst tick:
 *   week 1  the Strategist spreads video hooks on both sides of 1.2s; the posts go out, tick.metrics
 *           scores them, and the Monday Analyst writes a hook-timing learning with lift > 1.5,
 *           announced (learning.created) and signed in the campaign thread;
 *   week 2  the Strategist is offered that learning, applies it (every video's hook at 1.0s, which
 *           the Copywriter honours), the learning becomes applied in this campaign, and the week's
 *           mean score rises to at least 1.2× week 1's;
 *   week 3  the learning is offered only as recently applied context, never again as unapplied,
 *           the hooks stay fast, and the Analyst doesn't repeat it;
 * and the growth API's weekly scores rise from week 1. This proves the loop closes on synthetic
 * data only; real improvement needs live accounts.
 */

/** Monday 1 March 2027, 06:00 UTC (09:00 in Riyadh): ANALYST_CRON's hour. */
const WEEK_1 = "2027-03-01";
const RIYADH = "Asia/Riyadh";
const PLATFORMS: readonly Platform[] = ["INSTAGRAM", "FACEBOOK", "TIKTOK"];
const FAST_HOOK_SEC = 1.2;

/**
 * A reel-heavy week (the TikTok is posted to TikTok only). With the default hook spread by ref,
 * the reels p2 and p5 land their hooks early and the other videos late; the carousel has none.
 */
const POSTS: readonly { type: PostType; platforms: readonly Platform[]; day: number }[] = [
  { type: "REEL", platforms: PLATFORMS, day: 0 },
  { type: "REEL", platforms: PLATFORMS, day: 0 },
  { type: "TIKTOK", platforms: ["TIKTOK"], day: 1 },
  { type: "REEL", platforms: PLATFORMS, day: 2 },
  { type: "REEL", platforms: PLATFORMS, day: 2 },
  { type: "CAROUSEL", platforms: PLATFORMS, day: 3 },
];
const PUBLISHING_DAYS = 4;
const VARIANTS_PER_WEEK = 16;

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
  };
}

function waitForPosts(loop: Loop, week: CampaignWeek, status: Post["status"]): Promise<Post[]> {
  return loop.h.waitFor(async () => {
    const posts = await testDb().post.findMany({
      where: { campaignId: week.campaignId },
      orderBy: { ref: "asc" },
    });
    return posts.length === POSTS.length && posts.every((post) => post.status === status)
      ? posts
      : null;
  }, 90_000);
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
  const published = await testDb().publishJob.findMany({
    where: { id: { in: jobs.map((job) => job.id) } },
  });
  // Every variant went out in the week it is analysed for, Monday to Thursday.
  for (const job of published) {
    expect(job.publishedAt!.toISOString()).toBe(job.scheduledFor.toISOString());
    expect(job.publishedAt!.getTime()).toBeLessThan(
      Date.parse(`${addIsoDays(week.weekOf, PUBLISHING_DAYS)}T00:00:00+03:00`),
    );
  }
}

/**
 * The next Monday at 06:00 UTC: tick.metrics captures and scores every variant (72h is due for
 * all of them by then), then tick.analyst reads the week.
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

async function strategyOf(week: CampaignWeek) {
  const task = await testDb().agentTask.findFirstOrThrow({
    where: { graphId: week.graphId, action: "strategy" },
  });
  expect(task.status).toBe("SUCCEEDED");
  return { input: StrategistInput.parse(task.input), output: StrategistOutput.parse(task.output) };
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
    const hooks1 = hookTimings(week1.posts);
    const fast1 = Object.keys(hooks1).filter((ref) => hooks1[ref]! < FAST_HOOK_SEC);
    expect(fast1).toEqual(["p2", "p5"]);

    const analysis1 = await analyse(loop, week1);
    expect(analysis1.stats).toMatchObject({ scoredPosts: 6, scoredVariants: VARIANTS_PER_WEEK });
    const hookLearning = analysis1.learnings.find(isHookLearning)!;
    expect(hookLearning).toMatchObject({
      clientId: client.id,
      threshold: FAST_HOOK_SEC,
      applied: false,
      appliesTo: { platforms: PLATFORMS, postTypes: ["REEL", "TIKTOK"] },
    });
    expect(hookLearning.computedLift).toBeGreaterThan(1.5);
    expect([...hookLearning.evidencePostIds].sort()).toEqual(
      week1.posts
        .filter((post) => fast1.includes(post.ref))
        .map((post) => post.id)
        .sort(),
    );
    const created = await eventsOfType<LearningCreatedPayload>("learning.created");
    expect(created).toContainEqual({
      learningId: hookLearning.id,
      clientId: client.id,
      takeaway: hookLearning.takeaway,
    });
    const note1 = await db.chatMessage.findFirst({
      where: { threadId: week1.threadId, agent: "ANALYST" },
    });
    expect(note1?.content).toContain(`week of ${WEEK_1}: 6 posts scored`);

    /* ─── week 2: the Strategist applies it ───────────────────────────────────────────────── */
    const week2 = await seedCampaign(loop, addIsoDays(WEEK_1, 7));
    await produceAndPublish(loop, week2);
    const strategy2 = await strategyOf(week2);
    expect(strategy2.input.learnings.unapplied.map((learning) => learning.id)).toContain(
      hookLearning.id,
    );
    expect(strategy2.input.analystBrief).toBe(analysis1.report.strategistBrief);
    expect(strategy2.output.appliedLearningIds).toContain(hookLearning.id);
    const applied = await db.learningLog.findUniqueOrThrow({ where: { id: hookLearning.id } });
    expect(applied).toMatchObject({ applied: true, appliedInCampaignId: week2.campaignId });
    for (const post of week2.posts.filter((candidate) => isVideo(candidate.type))) {
      expect(post.targetHookSec, post.ref).toBe(1);
    }
    expect(Object.values(hookTimings(week2.posts))).toEqual([1, 1, 1, 1, 1]);
    const note2 = await db.chatMessage.findFirst({
      where: { threadId: week2.threadId, agent: "STRATEGIST", content: { startsWith: "Strategy" } },
    });
    expect(note2?.content).toContain(hookLearning.takeaway.replace(/\.$/, ""));

    const analysis2 = await analyse(loop, week2);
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
    expect(strategy3.input.learnings.recentlyApplied.map((learning) => learning.id)).toContain(
      hookLearning.id,
    );
    expect(strategy3.output.appliedLearningIds).not.toContain(hookLearning.id);
    expect(Object.values(hookTimings(week3.posts))).toEqual([1, 1, 1, 1, 1]);
    const still = await db.learningLog.findUniqueOrThrow({ where: { id: hookLearning.id } });
    expect(still.appliedInCampaignId).toBe(week2.campaignId);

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
    expect(growth.weeklyScores.map((point) => point.weekOf)).toEqual(
      [...growth.weeklyScores.map((point) => point.weekOf)].sort(),
    );
  }, 240_000);
});
