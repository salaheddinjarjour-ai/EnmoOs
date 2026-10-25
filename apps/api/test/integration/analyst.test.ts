import { MockLlm, type LlmClient, type LlmRequest, type LlmResponse } from "@enmo/agents";
import type { AccountBaseline, Client } from "@enmo/db";
import {
  AnalystInput,
  AnalystOutput,
  COPY_SHAPE_BY_POST_TYPE,
  CopywriterOutput,
  DEFAULT_BENCHMARK_ER,
  LEARNING_MIN_LIFT,
  LearningAppliesTo,
  computeLift,
  variantFormat,
  type AnalystLearning,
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
import { JOB, jobIds, parseJobData } from "../../src/jobs/queues";
import { FakeClock, HOUR_MS } from "../../src/lib/clock";
import { strategistLearnings } from "../../src/orchestrator/strategy";
import { toServiceUser } from "../../src/services/actor";
import { listAlerts } from "../../src/services/dashboard/alerts";
import { browserHeaders } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import { startHarness, type Harness, type HarnessOptions } from "../helpers/harness";

/*
 * The weekly Analyst (learning/analyst.ts, features.ts, analyst-report.ts, analyst-failures.ts)
 * against the database, with MockLlm: the feature table of a client-local week, the report and
 * learnings it writes (each lift recomputed from its evidence, and a claim the scores don't back
 * left out), re-runs, the skip, escalation, transport-failure and budget paths with the alerts they
 * leave, the Monday tick and the run-now service. Most weeks here are seeded as already scored; the
 * "catches up" cases seed them published but unmeasured, so the Analyst's own metrics pull,
 * baseline refresh and re-score (SyntheticMetrics) have to do the work.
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
  /** Published but not measured yet: the post LIVE, its variants with no captures and no score. */
  live?: boolean;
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
    (await createClient({
      name: "Qahwa Co",
      timezone: RIYADH,
      enabledPlatforms: [...ALL],
      bannedWords: ["cheap", "instant"],
    }));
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
        status: spec.live ? "LIVE" : "SCORED",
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
      const score = spec.unscored || spec.live ? null : scoreFor(spec, index, platform);
      await db.postVariant.create({
        data: {
          postId: post.id,
          platform,
          format,
          caption: `Caption ${ref} for ${platform.toLowerCase()}`,
          hashtags: ["#QahwaCo"],
          score,
          engagementRate: score === null ? null : score * DEFAULT_BENCHMARK_ER[platform],
          baselineRate: score === null ? null : DEFAULT_BENCHMARK_ER[platform],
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
  bannedWords: client.bannedWords,
});

async function learningEvents(): Promise<LearningCreatedPayload[]> {
  const rows = await testDb().realtimeEvent.findMany({
    where: { type: "learning.created" },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => row.payload as LearningCreatedPayload);
}

async function resolvedEvents(): Promise<unknown[]> {
  const rows = await testDb().realtimeEvent.findMany({
    where: { type: "alert.resolved" },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => row.payload);
}

async function alertEvents(): Promise<{ kind: string; entityType: string; entityId: string }[]> {
  const rows = await testDb().realtimeEvent.findMany({
    where: { type: "alert" },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => row.payload as { kind: string; entityType: string; entityId: string });
}

/**
 * GET /dashboard/alerts for the client, as a manager sees it, without the monitor's alerts about
 * how its posts did (underperforming, outperforming): this suite's synthetic metrics raise those.
 */
async function openAlerts(h: Harness, clientId: string) {
  const user = toServiceUser(await createUser({ role: "MANAGER" }), null);
  return (await listAlerts(h.deps, user, { clientId })).items.filter(
    (alert) => alert.kind !== "underperforming" && alert.kind !== "outperforming",
  );
}

/**
 * The week spread over Monday to Wednesday (10:00 and 19:00 in Riyadh), so every post's 72h
 * checkpoint, and none of its 168h ones, has come due by NOW.
 */
function earlyInTheWeek(specs: readonly PostSpec[]): PostSpec[] {
  return specs.map((spec, index) => ({
    ...spec,
    at: `2027-03-0${1 + Math.floor(index / 2)}T${index % 2 === 0 ? "10:00" : "19:00"}`,
  }));
}

/**
 * MockLlm, except that the Analyst also claims that hooks landing at or after 1.2s won: valid
 * evidence (every slow-hook post), but the week's scores show those posts scored about a third of
 * the fast ones.
 */
class ContradictedClaimLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly #mock = new MockLlm();
  readonly model = this.#mock.model;

  async complete(request: LlmRequest): Promise<LlmResponse> {
    const response = await this.#mock.complete(request);
    if (request.meta.agent !== "ANALYST") return response;
    const input = request.meta.input as AnalystInput;
    const output = AnalystOutput.parse(JSON.parse(response.text));
    const slow = input.posts.filter((row) => row.hookSec !== null && row.hookSec >= 1.2);
    const contradicted: AnalystLearning = {
      takeaway: "Hooks landing at or after 1.2s scored 1.6× the rest.",
      metric: "hook_sec",
      direction: "higher",
      threshold: 1.2,
      claimedLift: 1.6,
      evidencePostIds: [...new Set(slow.map((row) => row.postId))],
      appliesTo: { platforms: [...ALL], postTypes: ["REEL", "TIKTOK"] },
      recommendation: "Land every video's hook at 1.2s or later.",
      confidence: "HIGH",
    };
    const learnings = [contradicted, ...output.learnings];
    return { ...response, text: JSON.stringify({ ...output, learnings }) };
  }
}

/** MockLlm, except that the Analyst forgets what earlier reports said, and says it again. */
class ForgetfulAnalystLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly #mock = new MockLlm();
  readonly model = this.#mock.model;

  complete(request: LlmRequest): Promise<LlmResponse> {
    if (request.meta.agent !== "ANALYST") return this.#mock.complete(request);
    const input = request.meta.input as AnalystInput;
    return this.#mock.complete({
      ...request,
      meta: { ...request.meta, input: { ...input, priorLearnings: [] } },
    });
  }
}

/** MockLlm, except that Analyst calls fail as transport errors while `down`. */
class AnalystDownLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly #mock = new MockLlm();
  readonly model = this.#mock.model;
  down = true;

  complete(request: LlmRequest): Promise<LlmResponse> {
    if (this.down && request.meta.agent === "ANALYST") {
      return Promise.reject(new Error("socket hang up"));
    }
    return this.#mock.complete(request);
  }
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
    // Its notes reach the threads and the Strategist: it is held to the client's banned words.
    expect(AnalystInput.parse(run.inputSnapshot).client.bannedWords).toEqual(["cheap", "instant"]);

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

    // What the scores backed is added to the client's skill file too (Phase 2, unit D).
    const skill = await db.clientSkill.findMany({ where: { clientId: seeded.client.id } });
    expect(skill).toHaveLength(1);
    expect(skill[0]).toMatchObject({
      version: 1,
      source: "ANALYST",
      createdById: null,
      note: `Learnings from the week of ${WEEK_OF}`,
    });
    expect(skill[0]!.content).toContain(`### Week of ${WEEK_OF}`);
    expect(skill[0]!.content).toContain(hook!.takeaway);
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

  it("never offers an applied learning again as new, however the Analyst restates it", async () => {
    const h = await start({ llm: new ForgetfulAnalystLlm() });
    const seeded = await seedScoredWeek();
    const db = testDb();
    const first = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    const hook = await db.learningLog.findFirstOrThrow({
      where: { id: { in: first.learningIds }, metric: "hook_sec", direction: "lower" },
    });
    await db.learningLog.update({
      where: { id: hook.id },
      data: { applied: true, appliedAt: h.clock.now() },
    });

    // The next week's table shows the same pattern, and the Analyst says it again.
    const next = await seedScoredWeek(WEEK, { client: seeded.client, weekOf: "2027-03-08" });
    h.clock.set("2027-03-15T06:00:00.000Z");
    const second = await analyzeWeek(
      h.deps,
      subjectOf(seeded.client),
      "2027-03-08",
      next.baselines,
    );
    expect(second.status).toBe("analyzed");
    const report = await db.analystReport.findUniqueOrThrow({ where: { id: second.reportId! } });
    const stats = AnalystReportStats.parse(report.stats);
    expect(stats.learningsDropped).toBeGreaterThanOrEqual(1);
    expect(
      await db.learningLog.count({
        where: { clientId: seeded.client.id, metric: "hook_sec", direction: "lower" },
      }),
    ).toBe(1);
    const offered = await strategistLearnings(db, seeded.client.id);
    expect(offered.unapplied.map((row) => row.metric)).not.toContain("hook_sec");
    expect(offered.recentlyApplied.map((row) => row.id)).toEqual([hook.id]);
  });

  it("leaves out a learning the recomputed lift contradicts, so no Strategist is offered it", async () => {
    const h = await start({ llm: new ContradictedClaimLlm() });
    const seeded = await seedScoredWeek();
    const result = await analyzeWeek(h.deps, subjectOf(seeded.client), WEEK_OF, seeded.baselines);
    expect(result.status).toBe("analyzed");
    expect(result.learningIds.length).toBeGreaterThan(0);

    const db = testDb();
    const report = await db.analystReport.findUniqueOrThrow({ where: { id: result.reportId! } });
    expect(AnalystReportStats.parse(report.stats)).toMatchObject({
      learningsReported: result.learningIds.length + 1,
      learningsDropped: 1,
    });
    const stored = await db.learningLog.findMany({ where: { clientId: seeded.client.id } });
    expect(stored.map((row) => row.id).sort()).toEqual([...result.learningIds].sort());
    expect(stored.filter((row) => row.direction === "higher" && row.metric === "hook_sec")).toEqual(
      [],
    );
    for (const row of stored) {
      expect(row.computedLift).toBeGreaterThanOrEqual(LEARNING_MIN_LIFT);
    }
    // The table does show the opposite: the mock's own fast-hook learning is stored.
    expect(stored).toContainEqual(
      expect.objectContaining({ metric: "hook_sec", direction: "lower", threshold: 1.2 }),
    );

    const offered = await strategistLearnings(db, seeded.client.id, {
      platforms: [...ALL],
      postTypes: ["REEL", "TIKTOK"],
    });
    expect(offered.unapplied.length).toBeGreaterThan(0);
    expect(
      offered.unapplied.filter((row) => row.metric === "hook_sec" && row.direction === "higher"),
    ).toEqual([]);
    const note = await db.chatMessage.findFirstOrThrow({
      where: { threadId: seeded.threadId, agent: "ANALYST" },
    });
    expect(note.content).not.toContain("at or after 1.2s");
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
    const { client } = seeded;
    const result = await analyzeWeek(h.deps, subjectOf(client), WEEK_OF, seeded.baselines);
    expect(result).toMatchObject({ status: "skipped", reportId: null });
    expect(result.reason).toContain("couldn't write a valid report");
    expect(await testDb().analystReport.count()).toBe(0);
    expect(await alertEvents()).toEqual([
      expect.objectContaining({ kind: "escalated", entityType: "Client", entityId: client.id }),
    ]);

    // Nobody may be watching at 06:00 on a Monday: the Command Center lists it until it's resolved.
    const open = {
      id: `analyst:${client.id}:${WEEK_OF}`,
      kind: "escalated",
      entityType: "Client",
      entityId: client.id,
      message: result.reason,
      clientId: client.id,
      campaignId: null,
      postId: null,
      href: null,
      // Run analysis now reads only the latest weeks: the alert runs its own week again.
      action: { kind: "analyze", clientId: client.id, weekOf: WEEK_OF },
      createdAt: NOW,
    };
    expect(await openAlerts(h, client.id)).toEqual([open]);
    // Still open while the week has no report.
    h.clock.advance(HOUR_MS);
    expect(await openAlerts(h, client.id)).toEqual([open]);

    expect(await resolvedEvents()).toEqual([]);

    // A manager asks again and the Analyst gets it right this time: the alert is gone, and open
    // pages are told so.
    const again = await analyzeWeek(h.deps, subjectOf(client), WEEK_OF, seeded.baselines);
    expect(again.status).toBe("analyzed");
    expect(await openAlerts(h, client.id)).toEqual([]);
    expect(await testDb().analystFailure.count()).toBe(0);
    const resolved = { entityType: "Client", entityId: client.id, clientId: client.id };
    expect(await resolvedEvents()).toEqual([resolved]);
    // A later run of a week that never failed resolves nothing.
    await analyzeWeek(h.deps, subjectOf(client), WEEK_OF, seeded.baselines);
    expect(await resolvedEvents()).toEqual([resolved]);
  });

  it("an older week that failed again on the next Monday is retried from its alert", async () => {
    const llm = new AnalystDownLlm();
    const h = await start({ llm });
    const seeded = await seedScoredWeek();
    const { client } = seeded;
    const failed = { clientId: client.id, weekOf: WEEK_OF };
    await expect(runAnalyst(h.deps, failed, { isLast: true })).rejects.toThrow("socket hang up");
    // The next Monday re-reads it (weekToComplete) and fails again.
    h.clock.set("2027-03-15T06:00:00.000Z");
    const monday = { clientId: client.id, weekOf: "2027-03-08" };
    await expect(runAnalyst(h.deps, monday, { isLast: true })).rejects.toThrow("socket hang up");
    // Kept against the week that failed, not the quiet one the job was for.
    const failures = await testDb().analystFailure.findMany();
    expect(failures.map((row) => row.weekOf)).toEqual([new Date(`${WEEK_OF}T00:00:00.000Z`)]);
    expect(failures[0]!.reason).toContain(`The weekly analysis of the week of ${WEEK_OF} failed`);

    // From the third Monday, Run analysis now reads later weeks only; the alert names its own.
    h.clock.set("2027-03-22T06:00:00.000Z");
    llm.down = false;
    const manager = await createUser({ role: "MANAGER" });
    const runNow = await analyzeClient(h.deps, toServiceUser(manager, null), client.id, {});
    expect(runNow.weekOf).toBe("2027-03-15");
    const [alert] = await openAlerts(h, client.id);
    expect(alert).toMatchObject({
      id: `analyst:${client.id}:${WEEK_OF}`,
      action: { kind: "analyze", clientId: client.id, weekOf: WEEK_OF },
    });

    // Retry analysis posts the alert's action as it is.
    const cookie = await sessionCookieFor(manager, { now: h.clock.now() });
    const response = await h.app.inject({
      method: "POST",
      url: `/v1/clients/${alert!.action!.clientId}/analyze`,
      headers: browserHeaders(cookie),
      payload: { weekOf: alert!.action!.weekOf },
    });
    expect(response.statusCode, response.body).toBe(202);
    expect(response.json()).toMatchObject({ weekOf: WEEK_OF, status: "queued" });
    const queued = (await h.deps.queues.queue("agents").getJobs(["delayed", "waiting"]))
      .filter((job) => job.name === JOB.analystClient)
      .map((job) => parseJobData(JOB.analystClient, job.data))
      .filter((data) => data.weekOf === WEEK_OF);
    expect(queued).toEqual([{ clientId: client.id, weekOf: WEEK_OF }]);
    // What the worker does with it.
    expect(await runAnalyst(h.deps, queued[0]!, { isLast: false })).toMatchObject({
      status: "analyzed",
      weekOf: WEEK_OF,
    });
    expect(await openAlerts(h, client.id)).toEqual([]);
    expect(await resolvedEvents()).toEqual([
      { entityType: "Client", entityId: client.id, clientId: client.id },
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
  it("skips an archived client, and a week with too few live posts once its metrics are caught up", async () => {
    const h = await start();
    const attempt = { isLast: true };
    const archived = await createClient({ timezone: RIYADH, archivedAt: new Date(NOW) });
    expect(
      await runAnalyst(h.deps, { clientId: archived.id, weekOf: WEEK_OF }, attempt),
    ).toMatchObject({
      status: "skipped",
      reason: "The client is archived or no longer exists.",
    });
    // Posted too little to analyse, and tick.metrics gave up on their checkpoints: the Analyst's
    // pull is the fallback metrics.ts leaves them to, whatever the week holds.
    const quiet = await seedScoredWeek(
      earlyInTheWeek([
        { type: "STATIC", live: true },
        { type: "CAROUSEL", live: true },
      ]),
    );
    const result = await runAnalyst(
      h.deps,
      { clientId: quiet.client.id, weekOf: WEEK_OF },
      attempt,
    );
    expect(result).toMatchObject({ status: "skipped" });
    expect(result.reason).toContain("Only 2 posts went live in the week of 2027-03-01");
    const db = testDb();
    const variants = await db.postVariant.findMany({
      where: { post: { clientId: quiet.client.id } },
      include: { metrics: true },
    });
    expect(variants.length).toBeGreaterThan(0);
    for (const variant of variants) {
      expect(variant.metrics.map((metric) => metric.ageHours).sort((a, b) => a - b)).toEqual([
        24, 72,
      ]);
      expect(variant.score).not.toBeNull();
    }
    expect(await db.post.count({ where: { clientId: quiet.client.id, status: "SCORED" } })).toBe(2);
    expect(await db.agentRun.count()).toBe(0);
  });

  it("pulls the week's overdue metrics, refreshes the baselines and re-scores before it reads the table", async () => {
    const h = await start();
    const attempt = { isLast: true };
    const db = testDb();
    // Published, never measured: tick.metrics was down all week.
    const seeded = await seedScoredWeek(
      earlyInTheWeek(WEEK.map((spec) => ({ ...spec, live: true }))),
    );
    const { client } = seeded;
    // Baselines from half a day ago, still fresh enough for scoring to use as they are, and far
    // off what the account earns: only a refresh before the re-score puts the scores right.
    const stale = new Date(Date.parse(NOW) - 12 * HOUR_MS);
    await db.accountBaseline.updateMany({
      where: { clientId: client.id },
      data: { computedAt: stale, engagementRate: 0.5, source: "default_benchmark" },
    });
    expect(await db.performanceMetric.count()).toBe(0);

    const result = await runAnalyst(h.deps, { clientId: client.id, weekOf: WEEK_OF }, attempt);
    expect(result).toMatchObject({ weekOf: WEEK_OF, status: "analyzed" });

    // 1. Every variant's due checkpoints were captured (SyntheticMetrics), 168h not yet.
    const variants = await db.postVariant.findMany({
      where: { post: { clientId: client.id } },
      include: { metrics: true },
    });
    expect(variants).toHaveLength(14);
    for (const variant of variants) {
      expect(variant.metrics.map((metric) => metric.ageHours).sort((a, b) => a - b)).toEqual([
        24, 72,
      ]);
      expect(variant.metrics.every((metric) => metric.source === "synthetic")).toBe(true);
    }
    expect(await db.post.count({ where: { clientId: client.id, status: "SCORED" } })).toBe(6);

    // 2. One fresh baseline per platform, and every score measured against it.
    const fresh = await db.accountBaseline.findMany({
      where: { clientId: client.id, computedAt: new Date(NOW) },
      orderBy: { platform: "asc" },
    });
    expect(fresh.map((row) => row.platform).sort()).toEqual([...ALL].sort());
    const freshRate = new Map(fresh.map((row) => [row.platform, row.engagementRate]));
    for (const row of fresh) expect(row.engagementRate).not.toBe(0.5);
    for (const variant of variants) {
      const capture = variant.metrics.find((metric) => metric.ageHours === 72)!;
      expect(variant.baselineRate).toBe(freshRate.get(variant.platform));
      expect(variant.engagementRate).toBe(capture.engagementRate);
      expect(variant.score).toBeCloseTo(
        capture.engagementRate! / freshRate.get(variant.platform)!,
        10,
      );
    }

    // 3. The report read all of it, against the baselines it names.
    const report = await db.analystReport.findUniqueOrThrow({ where: { id: result.reportId! } });
    const stats = AnalystReportStats.parse(report.stats);
    expect(stats).toMatchObject({ scoredPosts: 6, scoredVariants: 14 });
    expect([...stats.baselines].sort((a, b) => a.platform.localeCompare(b.platform))).toEqual(
      fresh
        .map((row) => ({
          platform: row.platform,
          engagementRate: row.engagementRate,
          source: row.source,
        }))
        .sort((a, b) => a.platform.localeCompare(b.platform)),
    );
    // SyntheticMetrics' known bias shows through: fast hooks won.
    const hook = await db.learningLog.findFirstOrThrow({
      where: { reportId: report.id, metric: "hook_sec", direction: "lower" },
    });
    expect(hook.computedLift).toBeGreaterThan(1.5);
  });

  it("keeps a week whose job ran out of retries as an open alert until a run of it finishes", async () => {
    const llm = new AnalystDownLlm();
    const h = await start({ llm });
    const seeded = await seedScoredWeek();
    const job = { clientId: seeded.client.id, weekOf: WEEK_OF };
    const db = testDb();

    // Tries BullMQ will retry say nothing yet.
    await expect(runAnalyst(h.deps, job, { isLast: false })).rejects.toThrow("socket hang up");
    expect(await db.analystFailure.count()).toBe(0);
    expect(await alertEvents()).toEqual([]);

    await expect(runAnalyst(h.deps, job, { isLast: true })).rejects.toThrow("socket hang up");
    const reason = `The weekly analysis of the week of ${WEEK_OF} failed on every try (socket hang up). A manager can ask for the analysis again.`;
    expect(await alertEvents()).toEqual([
      expect.objectContaining({
        kind: "failed",
        entityType: "Client",
        entityId: seeded.client.id,
        message: reason,
      }),
    ]);
    expect(await openAlerts(h, seeded.client.id)).toEqual([
      expect.objectContaining({
        id: `analyst:${seeded.client.id}:${WEEK_OF}`,
        kind: "failed",
        entityType: "Client",
        entityId: seeded.client.id,
        message: reason,
        href: null,
        createdAt: NOW,
      }),
    ]);
    // Another client's alerts never show it.
    const other = await createClient({ timezone: RIYADH });
    expect(await openAlerts(h, other.id)).toEqual([]);

    // The next run of the week gets through: nothing needs a person any more.
    llm.down = false;
    expect(await runAnalyst(h.deps, job, { isLast: false })).toMatchObject({ status: "analyzed" });
    expect(await openAlerts(h, seeded.client.id)).toEqual([]);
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

  it("still queues a quiet latest week when its run would complete the week before", async () => {
    const h = await start();
    const db = testDb();
    const BEFORE = "2027-02-22";
    // The week before's Friday and Saturday posts had no 72h score when its report was written.
    const late = WEEK.map((spec, index) => (index >= 4 ? { ...spec, unscored: true } : spec));
    const before = await seedScoredWeek(late, { weekOf: BEFORE });
    const { client } = before;
    await analyzeWeek(h.deps, subjectOf(client), BEFORE, before.baselines);
    await db.postVariant.updateMany({
      where: { post: { clientId: client.id }, score: null },
      data: { score: 1, engagementRate: 0.04, baselineRate: 0.04, scoredAt: h.clock.now() },
    });
    // Last week, one post went out.
    await seedScoredWeek([{ type: "STATIC" }], { client });

    const manager = toServiceUser(await createUser({ role: "MANAGER" }), null);
    const result = await analyzeClient(h.deps, manager, client.id, {});
    expect(result).toMatchObject({ weekOf: WEEK_OF, status: "queued" });
    expect(result.reason).toContain("Only 1 post went live in the week of 2027-03-01");
    expect(result.reason).toContain(`reads the week of ${BEFORE} again`);
    const job = await h.deps.queues
      .queue("agents")
      .getJob(
        jobIds.analystClient({ clientId: client.id, weekOf: WEEK_OF }, `run-${Date.parse(NOW)}`),
      );
    expect(job?.data).toEqual({ clientId: client.id, weekOf: WEEK_OF });

    // Once the week before is complete, the same request is answered at once again.
    await runAnalyst(h.deps, { clientId: client.id, weekOf: WEEK_OF }, { isLast: true });
    const answered = await analyzeClient(h.deps, manager, client.id, {});
    expect(answered.status).toBe("skipped");
    expect(answered.reason).toContain("Only 1 post went live");
  });
});
