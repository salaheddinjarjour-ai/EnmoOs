import type { AccountBaseline, Client } from "@enmo/db";
import {
  AnalystInput,
  COPY_SHAPE_BY_POST_TYPE,
  CopywriterOutput,
  DEFAULT_BENCHMARK_ER,
  LearningAppliesTo,
  computeLift,
  variantFormat,
  type LearningCreatedPayload,
  type Platform,
  type PostType,
} from "@enmo/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  analysisWeekOf,
  analystTick,
  analyzeClient,
  analyzeWeek,
  runAnalyst,
} from "../../src/learning/analyst";
import { AnalystReportStats } from "../../src/learning/analyst-report";
import { buildFeatureTable } from "../../src/learning/features";
import { jobIds } from "../../src/jobs/queues";
import { FakeClock, HOUR_MS } from "../../src/lib/clock";
import { toServiceUser } from "../../src/services/actor";
import { browserHeaders } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import { startHarness, type Harness, type HarnessOptions } from "../helpers/harness";

/*
 * The weekly Analyst (learning/analyst.ts, features.ts, analyst-report.ts) against the database,
 * with MockLlm: the feature table of a client-local week, the report and learnings it writes (each
 * lift recomputed from its evidence), re-runs, the skip, escalation and budget paths, the Monday
 * tick and the run-now service. The weeks here are seeded as already scored, so the metrics side
 * (captureDueMetrics, baselines, scoring) is left to its own suites and the phase 6 e2e.
 */

/** Monday 8 March 2027, 09:00 in Riyadh: the tick's hour, the week after WEEK_OF. */
const NOW = "2027-03-08T06:00:00.000Z";
const WEEK_OF = "2027-03-01";
const RIYADH = "Asia/Riyadh";
const RIYADH_OFFSET_MS = 3 * HOUR_MS;
const ALL: readonly Platform[] = ["INSTAGRAM", "FACEBOOK", "TIKTOK"];

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

async function start(options: HarnessOptions = {}): Promise<Harness> {
  harness = await startHarness({ clock: new FakeClock(NOW), workers: false, ...options });
  return harness;
}

interface PostSpec {
  type: PostType;
  /** When the hook lands (videos only). */
  hookSec?: number;
  platforms?: readonly Platform[];
  /** Client-local "YYYY-MM-DDTHH:mm" it went out; defaults to one post a day at 19:00. */
  at?: string;
  /** Leave the variants unscored. */
  unscored?: boolean;
}

/** The week the Step A notes describe: two fast-hook videos (a reel and a TikTok) among six posts. */
const WEEK: readonly PostSpec[] = [
  { type: "REEL", hookSec: 1.6 },
  { type: "REEL", hookSec: 0.8 },
  { type: "CAROUSEL" },
  { type: "TIKTOK", hookSec: 1.4, platforms: ["TIKTOK"] },
  { type: "TIKTOK", hookSec: 1.0, platforms: ["TIKTOK"] },
  { type: "STATIC" },
];

const isVideo = (type: PostType) => COPY_SHAPE_BY_POST_TYPE[type] === "script";

function copyFor(spec: PostSpec, platforms: readonly Platform[], ref: string): CopywriterOutput {
  const shape = COPY_SHAPE_BY_POST_TYPE[spec.type];
  const hook = spec.hookSec ?? 1;
  return CopywriterOutput.parse({
    caption: `The iced line, ${ref}.\n\nOrder ahead in the app.`,
    hashtags: ["#QahwaCo", "#IcedLine", "#MadeWithIntent"],
    cta: "Order ahead in the app",
    altText: "An iced latte at golden hour.",
    platformCaptions: platforms.map((platform) => ({ platform, caption: `Caption ${ref}` })),
    script:
      shape === "script"
        ? {
            totalDurationSec: 12,
            hookTimestampSec: hook,
            hookText: "Stop scrolling.",
            scenes: [
              {
                index: 0,
                startSec: 0,
                durationSec: 4,
                voiceover: "Hook",
                overlayText: "Hook",
                visualNote: "Open",
              },
              {
                index: 1,
                startSec: 4,
                durationSec: 4,
                voiceover: "Body",
                overlayText: "Body",
                visualNote: "Pour",
              },
              {
                index: 2,
                startSec: 8,
                durationSec: 4,
                voiceover: "CTA",
                overlayText: "CTA",
                visualNote: "End",
              },
            ],
          }
        : null,
    slides:
      shape === "slides"
        ? [0, 1, 2].map((index) => ({ index, headline: `Slide ${index}`, body: "Body" }))
        : null,
    onScreenText: shape === "onScreenText" ? "Iced line. Made with intent." : null,
  });
}

/** A client-local "YYYY-MM-DDTHH:mm" in Riyadh as an instant. */
function riyadh(local: string): Date {
  return new Date(Date.parse(`${local}:00.000Z`) - RIYADH_OFFSET_MS);
}

/** Scores the way SyntheticMetrics would: fast hooks earn 3×, with a small per-row wobble. */
function scoreFor(spec: PostSpec, index: number, platform: Platform): number {
  const wobble = 1 + (((index * 3 + ALL.indexOf(platform)) * 37) % 11) / 100 - 0.05;
  return (spec.hookSec !== undefined && spec.hookSec < 1.2 ? 3 : 1) * wobble;
}

interface SeededWeek {
  client: Client;
  campaignId: string;
  threadId: string;
  posts: { id: string; ref: string; spec: PostSpec }[];
  baselines: AccountBaseline[];
}

/** A campaign of `specs`, each variant published in the week of `weekOf` and scored. */
async function seedScoredWeek(
  specs: readonly PostSpec[] = WEEK,
  options: { client?: Client; weekOf?: string } = {},
): Promise<SeededWeek> {
  const db = testDb();
  const weekOf = options.weekOf ?? WEEK_OF;
  const admin = await createUser({ role: "ADMIN" });
  const client =
    options.client ??
    (await createClient({ name: "Qahwa Co", timezone: RIYADH, enabledPlatforms: [...ALL] }));
  const campaign = await db.campaign.create({
    data: {
      clientId: client.id,
      name: `Iced Line ${weekOf}`,
      status: "ACTIVE",
      createdById: admin.id,
      thread: { create: {} },
    },
    include: { thread: true },
  });
  const posts: SeededWeek["posts"] = [];
  for (const [index, spec] of specs.entries()) {
    const ref = `p${index + 1}`;
    const platforms = [...(spec.platforms ?? ALL)];
    const at = riyadh(
      spec.at ??
        `${new Date(Date.parse(`${weekOf}T00:00:00Z`) + (index % 7) * 86_400_000).toISOString().slice(0, 10)}T19:00`,
    );
    const post = await db.post.create({
      data: {
        campaignId: campaign.id,
        clientId: client.id,
        ref,
        type: spec.type,
        platforms,
        status: "SCORED",
        pillar: ["Product hero", "Ritual & moments"][index % 2]!,
        angle: `Angle ${ref}`,
        hook: "Stop scrolling.",
        hookType: isVideo(spec.type) ? "question" : "sensory",
        targetHookSec: spec.hookSec ?? null,
        copy: copyFor(spec, platforms, ref),
        liveAt: at,
      },
    });
    for (const platform of platforms) {
      const format = variantFormat(spec.type, platform);
      if (!format) continue;
      const score = spec.unscored ? null : scoreFor(spec, index, platform);
      await db.postVariant.create({
        data: {
          postId: post.id,
          platform,
          format,
          caption: `Caption ${ref} for ${platform.toLowerCase()}`,
          hashtags: ["#QahwaCo"],
          score,
          engagementRate: score === null ? null : score * DEFAULT_BENCHMARK_ER[platform],
          baselineRate: DEFAULT_BENCHMARK_ER[platform],
          scoredAt: score === null ? null : new Date(at.getTime() + 72 * HOUR_MS),
          publishJob: {
            create: {
              platform,
              status: "PUBLISHED",
              scheduledFor: at,
              publishedAt: at,
              slotSource: "optimizer",
              dryRun: true,
              liveUrl: `https://dryrun.enmo.marketing/${platform.toLowerCase()}/${ref}`,
            },
          },
        },
      });
    }
    posts.push({ id: post.id, ref, spec });
  }
  const baselines = await Promise.all(
    ALL.map((platform) =>
      db.accountBaseline.create({
        data: {
          clientId: client.id,
          platform,
          engagementRate: DEFAULT_BENCHMARK_ER[platform],
          sampleSize: 30,
          source: "platform_history",
        },
      }),
    ),
  );
  return { client, campaignId: campaign.id, threadId: campaign.thread!.id, posts, baselines };
}

const subjectOf = (client: Client) => ({
  id: client.id,
  name: client.name,
  timezone: client.timezone,
});

async function learningEvents(): Promise<LearningCreatedPayload[]> {
  const rows = await testDb().realtimeEvent.findMany({
    where: { type: "learning.created" },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => row.payload as LearningCreatedPayload);
}

describe("buildFeatureTable", () => {
  it("has one row per scored variant published in the client-local week, with its features", async () => {
    const h = await start();
    const seeded = await seedScoredWeek([
      ...WEEK,
      // Monday 00:30 in Riyadh is still Sunday in UTC: in the week.
      { type: "STATIC", at: "2027-03-01T00:30" },
      // Sunday 23:30 of the week before, and the next Monday 00:30: outside it.
      { type: "STATIC", at: "2027-02-28T23:30" },
      { type: "STATIC", at: "2027-03-08T00:30" },
      // Published in the week but not scored yet.
      { type: "REEL", hookSec: 0.8, unscored: true },
    ]);
    // Another client's week never shows.
    await seedScoredWeek([{ type: "STATIC" }]);

    const rows = await buildFeatureTable(h.deps, seeded.client, WEEK_OF);
    const refs = [...new Set(rows.map((row) => row.ref))];
    expect(refs).toEqual(["p7", "p1", "p2", "p3", "p4", "p5", "p6"]);
    expect(rows).toHaveLength(3 + 3 + 3 + 1 + 1 + 3 + 3);
    AnalystInput.shape.posts.parse(rows);

    const byRef = (ref: string) => rows.filter((row) => row.ref === ref);
    const [reel] = byRef("p2");
    const post = seeded.posts.find((candidate) => candidate.ref === "p2")!;
    expect(reel).toMatchObject({
      postId: post.id,
      type: "REEL",
      platform: "INSTAGRAM",
      publishedAt: riyadh("2027-03-02T19:00").toISOString(),
      // Tuesday 19:00 local: bucket 6 (18:00–20:59).
      dayOfWeek: 2,
      hourBucket: 6,
      hookSec: 0.8,
      hookType: "question",
      pillar: "Ritual & moments",
      sceneCount: 3,
      captionLength: "Caption p2 for instagram".length,
      hashtagCount: 3,
    });
    expect(reel!.score).toBeCloseTo(scoreFor(post.spec, 1, "INSTAGRAM"), 10);
    expect(byRef("p3")[0]).toMatchObject({ hookSec: null, sceneCount: null, hookType: "sensory" });
    expect(byRef("p7")[0]).toMatchObject({ dayOfWeek: 1, hourBucket: 0 });
    expect(byRef("p4").map((row) => row.platform)).toEqual(["TIKTOK"]);
  });
});

describe("analyzeWeek", () => {
  it("stores the report and the hook-timing learning with the lift its evidence shows", async () => {
    const h = await start();
    const seeded = await seedScoredWeek();
    const result = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    expect(result).toMatchObject({
      clientId: seeded.client.id,
      weekOf: WEEK_OF,
      status: "analyzed",
    });

    const db = testDb();
    const report = await db.analystReport.findUniqueOrThrow({ where: { id: result.reportId! } });
    expect(report.weekOf.toISOString().slice(0, 10)).toBe(WEEK_OF);
    expect(report.summary).toContain("6 posts");
    expect(report.createdAt.toISOString()).toBe(NOW);
    const stats = AnalystReportStats.parse(report.stats);
    expect(stats).toMatchObject({ scoredPosts: 6, scoredVariants: 14, learningsDropped: 0 });
    expect(stats.baselines.map((baseline) => baseline.platform)).toEqual(ALL);
    const run = await db.agentRun.findUniqueOrThrow({ where: { id: report.agentRunId! } });
    expect(run).toMatchObject({ agent: "ANALYST", action: "weekly", outcome: "OK" });
    expect(run.clientId).toBe(seeded.client.id);

    const learnings = await db.learningLog.findMany({
      where: { reportId: report.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    expect(learnings.map((learning) => learning.id)).toEqual(result.learningIds);
    const [hook] = learnings;
    const fast = seeded.posts
      .filter((post) => (post.spec.hookSec ?? 9) < 1.2)
      .map((post) => post.id);
    expect(hook).toMatchObject({
      clientId: seeded.client.id,
      metric: "hook_sec",
      direction: "lower",
      threshold: 1.2,
      applied: false,
      appliedAt: null,
      appliesTo: { platforms: ALL, postTypes: ["REEL", "TIKTOK"] },
    });
    expect([...hook!.evidencePostIds].sort()).toEqual([...fast].sort());
    const table = await buildFeatureTable(h.deps, seeded.client, WEEK_OF);
    const claim = {
      metric: "hook_sec",
      direction: "lower",
      threshold: hook!.threshold,
      appliesTo: LearningAppliesTo.parse(hook!.appliesTo),
      evidencePostIds: hook!.evidencePostIds,
    } as const;
    expect(hook!.computedLift).toBeCloseTo(computeLift(table, claim)!, 10);
    expect(hook!.computedLift).toBeGreaterThan(1.5);
    expect(hook!.createdAt.toISOString()).toBe(NOW);

    // Announced: one learning.created per learning, and the Analyst's note in the thread.
    expect(await learningEvents()).toEqual(
      learnings.map((learning) => ({
        learningId: learning.id,
        clientId: seeded.client.id,
        takeaway: learning.takeaway,
      })),
    );
    const notes = await db.chatMessage.findMany({
      where: { threadId: seeded.threadId, agent: "ANALYST" },
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.content).toContain(
      `week of ${WEEK_OF}: 6 posts scored (14 platform variants)`,
    );
    expect(notes[0]!.content).toContain(hook!.takeaway.replace(/\.$/, ""));
  });

  it("re-reads a week: its unapplied learnings are replaced, applied ones kept and not repeated", async () => {
    const h = await start();
    const seeded = await seedScoredWeek();
    const first = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    const db = testDb();
    const [hookId, ...others] = first.learningIds;
    expect(others.length).toBeGreaterThan(0);

    // A second read of the same numbers finds the same learnings again, as new rows.
    const again = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    expect(again.reportId).toBe(first.reportId);
    expect(again.learningIds).toHaveLength(first.learningIds.length);
    expect(again.learningIds.some((id) => first.learningIds.includes(id))).toBe(false);
    expect(await db.learningLog.count()).toBe(first.learningIds.length);

    // Once a Strategist applies the hook learning, a re-run keeps it and doesn't say it again.
    const applied = again.learningIds[0]!;
    expect(applied).not.toBe(hookId);
    await db.learningLog.update({
      where: { id: applied },
      data: { applied: true, appliedAt: h.clock.now() },
    });
    const third = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    expect(third.learningIds).not.toContain(applied);
    const rows = await db.learningLog.findMany({ where: { reportId: third.reportId! } });
    expect(rows.map((row) => row.id).sort()).toEqual([applied, ...third.learningIds].sort());
    expect(
      rows.filter((row) => row.metric === "hook_sec" && row.direction === "lower"),
    ).toHaveLength(1);
    expect(await db.analystReport.count()).toBe(1);
  });

  it("skips a week with fewer scored posts than the Analyst needs", async () => {
    const h = await start();
    const seeded = await seedScoredWeek([
      { type: "REEL", hookSec: 0.8 },
      { type: "REEL", hookSec: 1.6 },
      { type: "STATIC" },
      { type: "STATIC", unscored: true },
    ]);
    const result = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    expect(result).toMatchObject({ status: "skipped", reportId: null, learningIds: [] });
    expect(result.reason).toContain("Only 3 posts were scored");
    expect(await testDb().analystReport.count()).toBe(0);
    expect(await testDb().agentRun.count()).toBe(0);
  });

  it("an Analyst that can't meet its contract alerts the team and writes nothing", async () => {
    const h = await start({ env: { MOCK_LLM_FAULTS: "ANALYST.weekly:invalid*3" } });
    const seeded = await seedScoredWeek();
    const result = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    expect(result).toMatchObject({ status: "skipped", reportId: null });
    expect(result.reason).toContain("couldn't write a valid report");
    expect(await testDb().analystReport.count()).toBe(0);
    const alerts = await testDb().realtimeEvent.findMany({ where: { type: "alert" } });
    expect(alerts.map((row) => row.payload)).toEqual([
      expect.objectContaining({
        kind: "escalated",
        entityType: "Client",
        entityId: seeded.client.id,
      }),
    ]);
  });

  it("defers to after UTC midnight when the daily token budget is spent", async () => {
    const h = await start({ env: { DAILY_TOKEN_CAP: "0" } });
    const seeded = await seedScoredWeek();
    const result = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    expect(result).toMatchObject({ status: "queued", reportId: null });
    const job = await h.deps.queues
      .queue("agents")
      .getJob(
        jobIds.analystClient({ clientId: seeded.client.id, weekOf: WEEK_OF }, "budget-2027-03-09"),
      );
    expect(job?.data).toEqual({ clientId: seeded.client.id, weekOf: WEEK_OF });
    expect(await job!.isDelayed()).toBe(true);
    const alerts = await testDb().realtimeEvent.findMany({ where: { type: "alert" } });
    expect(alerts.map((row) => (row.payload as { kind: string }).kind)).toEqual(["budget"]);
  });
});

describe("runAnalyst", () => {
  it("skips an archived client and a week with too few live posts before any work", async () => {
    const h = await start();
    const attempt = { isLast: true };
    const archived = await createClient({ timezone: RIYADH, archivedAt: new Date(NOW) });
    expect(
      await runAnalyst(h.deps, { clientId: archived.id, weekOf: WEEK_OF }, attempt),
    ).toMatchObject({
      status: "skipped",
      reason: "The client is archived or no longer exists.",
    });
    const quiet = await seedScoredWeek([{ type: "STATIC" }, { type: "CAROUSEL" }]);
    const result = await runAnalyst(
      h.deps,
      { clientId: quiet.client.id, weekOf: WEEK_OF },
      attempt,
    );
    expect(result).toMatchObject({ status: "skipped" });
    expect(result.reason).toContain("Only 2 posts went live in the week of 2027-03-01");
  });

  it("completes the week before with the posts that went out late in it, once", async () => {
    const h = await start();
    const attempt = { isLast: true };
    const db = testDb();
    const BEFORE = "2027-02-22";
    // Its Friday and Saturday posts had no 72h score yet when the Monday tick read the week.
    const late = WEEK.map((spec, index) => (index >= 4 ? { ...spec, unscored: true } : spec));
    const before = await seedScoredWeek(late, { weekOf: BEFORE });
    const { client } = before;
    const first = await analyzeWeek(h.deps, subjectOf(client), BEFORE, before.baselines);
    expect(first.status).toBe("analyzed");
    const statsOf = async (weekOf: string) =>
      AnalystReportStats.parse(
        (
          await db.analystReport.findUniqueOrThrow({
            where: {
              clientId_weekOf: {
                clientId: client.id,
                weekOf: new Date(`${weekOf}T00:00:00.000Z`),
              },
            },
          })
        ).stats,
      );
    expect(await statsOf(BEFORE)).toMatchObject({ scoredPosts: 4, scoredVariants: 10 });
    // tick.metrics scored them during the week after.
    await db.postVariant.updateMany({
      where: { post: { clientId: client.id }, score: null },
      data: { score: 1, engagementRate: 0.04, baselineRate: 0.04, scoredAt: h.clock.now() },
    });
    await seedScoredWeek(WEEK, { client });
    const analystReads = () => db.agentRun.count({ where: { agent: "ANALYST" } });

    const result = await runAnalyst(h.deps, { clientId: client.id, weekOf: WEEK_OF }, attempt);
    expect(result).toMatchObject({ weekOf: WEEK_OF, status: "analyzed" });
    expect(await statsOf(BEFORE)).toMatchObject({ scoredPosts: 6, scoredVariants: 14 });
    expect(await statsOf(WEEK_OF)).toMatchObject({ scoredPosts: 6, scoredVariants: 14 });
    expect(await analystReads()).toBe(3);

    // The week before is complete now: running this week again reads only this week.
    await runAnalyst(h.deps, { clientId: client.id, weekOf: WEEK_OF }, attempt);
    expect(await analystReads()).toBe(4);
    // Nor does a week a manager names complete the one before it.
    await runAnalyst(h.deps, { clientId: client.id, weekOf: BEFORE }, attempt);
    expect(await analystReads()).toBe(5);
  });
});

describe("the Monday tick and the run-now service", () => {
  it("tick.analyst queues each active client's last full local week", async () => {
    // Monday 02:00 UTC: already Monday in Riyadh, still Sunday in Los Angeles.
    const h = await start({ clock: new FakeClock("2027-03-08T02:00:00.000Z") });
    const riyadhClient = await createClient({ timezone: RIYADH });
    const laClient = await createClient({ timezone: "America/Los_Angeles" });
    await createClient({ archivedAt: new Date(NOW) });
    expect(await analystTick(h.deps)).toEqual({ queued: 2 });
    const queue = h.deps.queues.queue("agents");
    const jobs = (await queue.getJobs(["waiting", "delayed", "prioritized"])).map((job) => ({
      id: job.id,
      name: job.name,
      data: job.data as unknown,
    }));
    expect(jobs).toEqual(
      expect.arrayContaining([
        {
          id: jobIds.analystClient({ clientId: riyadhClient.id, weekOf: "2027-03-01" }),
          name: "analyst.client",
          data: { clientId: riyadhClient.id, weekOf: "2027-03-01" },
        },
        {
          id: jobIds.analystClient({ clientId: laClient.id, weekOf: "2027-02-22" }),
          name: "analyst.client",
          data: { clientId: laClient.id, weekOf: "2027-02-22" },
        },
      ]),
    );
    expect(jobs).toHaveLength(2);
    expect(analysisWeekOf(h.clock.now(), "America/Los_Angeles")).toBe("2027-02-22");
  });

  it("POST /clients/:id/analyze queues the week a manager names, from its Monday", async () => {
    const h = await start();
    const seeded = await seedScoredWeek();
    const manager = await createUser({ role: "MANAGER" });
    const cookie = await sessionCookieFor(manager, { now: h.clock.now() });
    const response = await h.app.inject({
      method: "POST",
      url: `/v1/clients/${seeded.client.id}/analyze`,
      headers: browserHeaders(cookie),
      payload: { weekOf: "2027-03-04" },
    });
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json()).toEqual({
      clientId: seeded.client.id,
      weekOf: WEEK_OF,
      status: "queued",
      reportId: null,
      learningIds: [],
      reason: null,
    });
    const job = await h.deps.queues
      .queue("agents")
      .getJob(
        jobIds.analystClient(
          { clientId: seeded.client.id, weekOf: WEEK_OF },
          `run-${Date.parse(NOW)}`,
        ),
      );
    expect(job?.name).toBe("analyst.client");
    const audit = await testDb().auditLog.findFirstOrThrow({ where: { action: "analyst.run" } });
    expect(audit).toMatchObject({
      actorId: manager.id,
      entityType: "Client",
      entityId: seeded.client.id,
    });
  });

  it("answers at once when there is nothing to analyse, and 404s an unknown client", async () => {
    const h = await start();
    const seeded = await seedScoredWeek([{ type: "STATIC" }]);
    const manager = toServiceUser(await createUser({ role: "MANAGER" }), null);
    // No body: the week before this one.
    const quiet = await analyzeClient(h.deps, manager, seeded.client.id, {});
    expect(quiet).toMatchObject({ weekOf: WEEK_OF, status: "skipped" });
    expect(quiet.reason).toContain("Only 1 post went live");
    expect(
      await analyzeClient(h.deps, manager, seeded.client.id, { weekOf: "2027-03-16" }),
    ).toMatchObject({
      weekOf: "2027-03-15",
      status: "skipped",
      reason: "The week of 2027-03-15 hasn't started yet.",
    });
    await expect(analyzeClient(h.deps, manager, "c_missing_client", {})).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await h.deps.queues.queue("agents").count()).toBe(0);
  });
});
