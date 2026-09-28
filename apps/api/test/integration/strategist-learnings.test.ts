import type { Prisma } from "@enmo/db";
import {
  STRATEGIST_LIMITS,
  StrategistInput,
  StrategistOutput,
  type LearningAppliesTo,
  type PipelineAction,
} from "@enmo/shared";
import { afterEach, describe, expect, it } from "vitest";
import { strategistLearnings } from "../../src/orchestrator/strategy";
import { FakeClock, MINUTE_MS } from "../../src/lib/clock";
import { browserHeaders } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { seedProposedPlan, startHarness, type Harness } from "../helpers/harness";

/*
 * Which learnings the Strategist is offered (orchestrator/strategy.ts strategistLearnings): the
 * newest unapplied ones that bear on the brief, capped, and the few applied most recently as
 * context; and what the strategy node does with them: marks the ones it used applied in its
 * campaign, leaves the rest for a campaign they fit, and says so in a signed note.
 */

const PIPELINE: readonly PipelineAction[] = ["strategy", "write", "qa"];
const NOW = "2027-03-08T06:00:00.000Z";
const REELS_ON_INSTAGRAM: LearningAppliesTo = { platforms: ["INSTAGRAM"], postTypes: ["REEL"] };
const STORIES_ON_INSTAGRAM: LearningAppliesTo = { platforms: ["INSTAGRAM"], postTypes: ["STORY"] };

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

function learningData(
  clientId: string,
  n: number,
  overrides: Partial<Prisma.LearningLogUncheckedCreateInput> = {},
): Prisma.LearningLogUncheckedCreateInput {
  return {
    clientId,
    takeaway: `Finding ${n}: reels with a pillar callout scored 1.${n}× the rest.`,
    recommendation: `Try callout ${n}.`,
    metric: "pillar",
    direction: "equals",
    threshold: null,
    category: `Callout ${n}`,
    claimedLift: 1.5,
    computedLift: 1.4,
    confidence: "MEDIUM",
    evidencePostIds: [],
    appliesTo: REELS_ON_INSTAGRAM,
    createdAt: new Date(Date.parse(NOW) - (100 - n) * MINUTE_MS),
    ...overrides,
  };
}

describe("strategistLearnings", () => {
  it("offers the newest unapplied learnings that bear on the brief, and the latest applied as context", async () => {
    const db = testDb();
    const client = await createClient();
    const at = (n: number) => new Date(Date.parse(NOW) - (100 - n) * MINUTE_MS);
    const unapplied = [];
    for (let n = 1; n <= 22; n++) {
      unapplied.push(await db.learningLog.create({ data: learningData(client.id, n) }));
    }
    const storiesOnly = await db.learningLog.create({
      data: learningData(client.id, 50, { appliesTo: STORIES_ON_INSTAGRAM }),
    });
    const applied = [];
    for (let n = 1; n <= 4; n++) {
      applied.push(
        await db.learningLog.create({
          data: learningData(client.id, 30 + n, { applied: true, appliedAt: at(60 + n) }),
        }),
      );
    }
    const appliedToStories = await db.learningLog.create({
      data: learningData(client.id, 40, {
        applied: true,
        appliedAt: at(90),
        appliesTo: STORIES_ON_INSTAGRAM,
      }),
    });
    // Another client's learnings never show.
    await db.learningLog.create({ data: learningData((await createClient()).id, 99) });

    const scope = { platforms: ["INSTAGRAM" as const], postTypes: ["REEL" as const] };
    const offered = await strategistLearnings(db, client.id, scope);
    expect(offered.unapplied.map((row) => row.id)).toEqual(
      unapplied
        .slice(-STRATEGIST_LIMITS.unappliedMax)
        .reverse()
        .map((row) => row.id),
    );
    expect(offered.recentlyApplied.map((row) => row.id)).toEqual(
      applied
        .slice(-STRATEGIST_LIMITS.recentlyAppliedMax)
        .reverse()
        .map((row) => row.id),
    );
    expect(offered.unapplied[0]).toMatchObject({
      metric: "pillar",
      direction: "equals",
      threshold: null,
      category: "Callout 22",
      computedLift: 1.4,
      confidence: "MEDIUM",
      appliesTo: REELS_ON_INSTAGRAM,
    });

    // Without a brief to match, every learning of the client counts.
    const all = await strategistLearnings(db, client.id);
    expect(all.unapplied[0]!.id).toBe(storiesOnly.id);
    expect(all.recentlyApplied[0]!.id).toBe(appliedToStories.id);
  });

  it("never offers a learning the scores don't back, even one stored some other way", async () => {
    const db = testDb();
    const client = await createClient();
    const backed = await db.learningLog.create({ data: learningData(client.id, 1) });
    // A claim its posts contradict, a gap too small to act on, and a claim that they did worse.
    for (const [n, claimedLift, computedLift] of [
      [2, 3, 0.6],
      [3, 1.5, 1.04],
      [4, 0.5, 2],
    ] as const) {
      await db.learningLog.create({
        data: learningData(client.id, n, { claimedLift, computedLift }),
      });
      await db.learningLog.create({
        data: learningData(client.id, 10 + n, {
          claimedLift,
          computedLift,
          applied: true,
          appliedAt: new Date(NOW),
        }),
      });
    }
    const offered = await strategistLearnings(db, client.id);
    expect(offered.unapplied.map((row) => row.id)).toEqual([backed.id]);
    expect(offered.recentlyApplied).toEqual([]);
  });

  it("offers only what a strategy can act on: hook timing, hook type, pillar", async () => {
    const db = testDb();
    const client = await createClient();
    const actionable = [
      await db.learningLog.create({
        data: learningData(client.id, 1, {
          metric: "hook_sec",
          direction: "lower",
          threshold: 1.2,
          category: null,
        }),
      }),
      await db.learningLog.create({
        data: learningData(client.id, 2, { metric: "hook_type", category: "question" }),
      }),
      await db.learningLog.create({ data: learningData(client.id, 3) }),
    ];
    // The plan, the Publisher and the Copywriter's craft decide these; and a learning without
    // its threshold or category says nothing a post could follow.
    for (const [n, overrides] of [
      [4, { metric: "post_type", category: "REEL" }],
      [5, { metric: "time_bucket", threshold: 6, category: null }],
      [6, { metric: "caption_length", direction: "lower", threshold: 120, category: null }],
      [7, { metric: "hashtag_count", direction: "higher", threshold: 5, category: null }],
      [8, { metric: "scene_count", direction: "lower", threshold: 4, category: null }],
      [9, { metric: "hook_sec", direction: "lower", threshold: null, category: null }],
      [10, { metric: "pillar", category: null }],
      [11, { metric: "hook_type", category: "not_a_hook_type" }],
    ] as const) {
      await db.learningLog.create({ data: learningData(client.id, n, overrides) });
      await db.learningLog.create({
        data: learningData(client.id, 20 + n, {
          ...overrides,
          applied: true,
          appliedAt: new Date(NOW),
        }),
      });
    }
    const offered = await strategistLearnings(db, client.id);
    expect(offered.unapplied.map((row) => row.id)).toEqual(
      actionable.map((row) => row.id).reverse(),
    );
    expect(offered.unapplied.map((row) => [row.metric, row.threshold, row.category])).toEqual([
      ["pillar", null, "Callout 3"],
      ["hook_type", null, "question"],
      ["hook_sec", 1.2, null],
    ]);
    expect(offered.recentlyApplied).toEqual([]);
  });

  it("keeps the strongest in view when one campaign applied more than fit", async () => {
    const db = testDb();
    const client = await createClient();
    const appliedAt = new Date(NOW);
    const lifts = [1.4, 3.1, 1.6, 2.2, 1.5];
    const rows = [];
    for (const [n, computedLift] of lifts.entries()) {
      rows.push(
        await db.learningLog.create({
          data: learningData(client.id, n, { applied: true, appliedAt, computedLift }),
        }),
      );
    }
    const { recentlyApplied } = await strategistLearnings(db, client.id);
    expect(recentlyApplied.map((row) => row.computedLift)).toEqual([3.1, 2.2, 1.6]);
    expect(recentlyApplied[0]!.id).toBe(rows[1]!.id);
  });
});

describe("the strategy node's learnings", () => {
  it("applies what bears on the brief, leaves the rest unapplied, and signs a note saying so", async () => {
    const h = (harness = await startHarness({ pipeline: PIPELINE, clock: new FakeClock(NOW) }));
    const db = testDb();
    const client = await createClient({ name: "Qahwa Co", enabledPlatforms: ["INSTAGRAM"] });
    const seeded = await seedProposedPlan(h, { postCount: 3, type: "REEL", client });
    const hook = await db.learningLog.create({
      data: {
        ...learningData(client.id, 1),
        takeaway: "Hooks landing under 1.2s scored 3.1× the rest.",
        recommendation: "Land every video's hook before 1.2s (about 1s).",
        metric: "hook_sec",
        direction: "lower",
        threshold: 1.2,
        category: null,
        computedLift: 3.1,
        confidence: "HIGH",
      },
    });
    const stories = await db.learningLog.create({
      data: learningData(client.id, 2, { appliesTo: STORIES_ON_INSTAGRAM }),
    });
    const sensory = await db.learningLog.create({
      data: learningData(client.id, 3, {
        takeaway: "Sensory hooks scored 1.9× the rest.",
        metric: "hook_type",
        category: "sensory",
        computedLift: 1.9,
      }),
    });
    // About the reels on Instagram too, but the plan already fixed every post's type: no strategy
    // can act on it, so it is never offered, nor used up.
    const reels = await db.learningLog.create({
      data: learningData(client.id, 4, {
        takeaway: "REEL posts scored 1.7× the rest.",
        metric: "post_type",
        category: "REEL",
      }),
    });
    await db.analystReport.create({
      data: {
        clientId: client.id,
        weekOf: new Date("2027-03-01T00:00:00.000Z"),
        summary: "Six posts scored.",
        strategistBrief: "Land hooks early; keep testing pillars.",
        stats: {},
      },
    });

    const cookie = await sessionCookieFor(seeded.admin, { now: h.clock.now() });
    const approved = await h.app.inject({
      method: "POST",
      url: `/v1/task-graphs/${seeded.graphId}/approve`,
      headers: browserHeaders(cookie),
      payload: {},
    });
    expect(approved.statusCode, approved.body).toBe(200);
    await h.waitFor(
      async () =>
        (await db.post.count({
          where: { campaignId: seeded.campaignId, status: "PENDING_APPROVAL" },
        })) === 3,
      30_000,
    );

    const strategy = await db.agentTask.findFirstOrThrow({
      where: { graphId: seeded.graphId, action: "strategy" },
    });
    const input = StrategistInput.parse(strategy.input);
    expect(input.learnings.unapplied.map((row) => row.id)).toEqual([sensory.id, hook.id]);
    expect(input.analystBrief).toBe("Land hooks early; keep testing pillars.");
    const output = StrategistOutput.parse(strategy.output);
    expect(output.appliedLearningIds).toEqual([sensory.id, hook.id]);
    // Each applied learning changed the posts it was cited on.
    const posts = await db.post.findMany({ where: { campaignId: seeded.campaignId } });
    expect(posts.map((post) => [post.hookType, post.targetHookSec, post.minHookSec])).toEqual(
      posts.map(() => ["sensory", 1, null]),
    );

    expect(await db.learningLog.findUniqueOrThrow({ where: { id: hook.id } })).toMatchObject({
      applied: true,
      appliedAt: new Date(NOW),
      appliedInCampaignId: seeded.campaignId,
    });
    for (const waiting of [stories, reels]) {
      expect(await db.learningLog.findUniqueOrThrow({ where: { id: waiting.id } })).toMatchObject({
        applied: false,
        appliedAt: null,
        appliedInCampaignId: null,
      });
    }

    const notes = await db.chatMessage.findMany({
      where: { threadId: seeded.threadId, agent: "STRATEGIST" },
      orderBy: { createdAt: "asc" },
    });
    const note = notes.find((message) => message.content.startsWith("Strategy set"));
    expect(note?.content).toBe(
      [
        `Strategy set for 3 posts: ${output.pillars.length} pillar${output.pillars.length === 1 ? "" : "s"} (${output.pillars.map((pillar) => pillar.name).join(", ")}).`,
        "Applied 2 new learnings from the Analyst:",
        "- Sensory hooks scored 1.9× the rest (measured 1.9×) → p1, p2, p3",
        "- Hooks landing under 1.2s scored 3.1× the rest (measured 3.1×) → p1, p2, p3",
        "Video hooks land at 1s: p1, p2, p3.",
      ].join("\n"),
    );
    // The note comes with the strategy, before the batch line the progress report adds.
    expect(notes.indexOf(note!)).toBe(0);
  });
});
