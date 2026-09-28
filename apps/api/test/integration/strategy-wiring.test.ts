import {
  CopywriterInput,
  CopywriterOutput,
  StrategistInput,
  StrategistOutput,
  type PipelineAction,
} from "@enmo/shared";
import { afterEach, describe, expect, it } from "vitest";
import { strategistLearnings } from "../../src/orchestrator/strategy";
import { browserHeaders } from "../helpers/app";
import { sessionCookieFor } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { seedProposedPlan, startHarness, type Harness } from "../helpers/harness";

/*
 * The Phase 6 Step A seam the Strategist's work flows through (orchestrator/strategy.ts,
 * run-task.ts, context.ts postContextOf): the campaign-wide strategy node runs before any
 * Copywriter, its pillars land on the campaign and each post's angle, hook, hook type and hook
 * timing on the post, every Copywriter input carries them, and the learnings it acted on are
 * marked applied in this campaign, so the next campaign sees them only as recent context.
 */

const PIPELINE: readonly PipelineAction[] = ["strategy", "write", "qa"];

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

describe("the strategy node", () => {
  it("sets each post's angle and hook timing before the Copywriter writes to them", async () => {
    const h = (harness = await startHarness({ pipeline: PIPELINE }));
    const db = testDb();
    const seeded = await seedProposedPlan(h, { postCount: 3, type: "REEL" });
    const learning = await db.learningLog.create({
      data: {
        clientId: seeded.client.id,
        takeaway: "Reels whose hook lands before 1.2s scored about 3× the rest.",
        recommendation: "Land every reel's hook before 1.2s.",
        metric: "hook_sec",
        direction: "lower",
        threshold: 1.2,
        claimedLift: 3,
        computedLift: 2.9,
        confidence: "HIGH",
        evidencePostIds: [],
        appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL"] },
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

    const tasks = await db.agentTask.findMany({
      where: { graphId: seeded.graphId },
      include: { post: true },
    });
    const strategy = tasks.find((task) => task.action === "strategy");
    expect(strategy).toMatchObject({ status: "SUCCEEDED", postId: null, agent: "STRATEGIST" });
    const input = StrategistInput.parse(strategy!.input);
    expect(input.posts.map((post) => post.ref)).toEqual(["p1", "p2", "p3"]);
    expect(input.learnings.unapplied.map((row) => row.id)).toEqual([learning.id]);
    const output = StrategistOutput.parse(strategy!.output);
    expect(output.appliedLearningIds).toEqual([learning.id]);

    // Nothing was written before the strategy was in.
    for (const write of tasks.filter((task) => task.action === "write")) {
      expect(write.startedAt!.getTime()).toBeGreaterThanOrEqual(strategy!.finishedAt!.getTime());
      expect(write.dependsOn).toEqual([strategy!.id]);
    }

    const campaign = await db.campaign.findUniqueOrThrow({ where: { id: seeded.campaignId } });
    expect(campaign.pillars).toEqual(output.pillars);

    const posts = await db.post.findMany({ where: { campaignId: seeded.campaignId } });
    for (const post of posts) {
      const angle = output.angles.find((candidate) => candidate.postRef === post.ref)!;
      expect(post).toMatchObject({
        angle: angle.angle,
        hook: angle.hook,
        pillar: angle.pillar,
        hookType: angle.hookType,
        targetHookSec: angle.targetHookSec,
      });
      expect(post.targetHookSec).not.toBeNull();
      expect(post.targetHookSec!).toBeLessThan(1.2);

      const write = tasks.find((task) => task.action === "write" && task.postId === post.id)!;
      expect(CopywriterInput.parse(write.input).post).toMatchObject({
        angle: angle.angle,
        hook: angle.hook,
        pillar: angle.pillar,
        targetHookSec: angle.targetHookSec,
      });
      const copy = CopywriterOutput.parse(post.copy);
      // By the target, with no slack: past it could be on the slow side of 1.2s.
      expect(copy.script!.hookTimestampSec).toBeLessThanOrEqual(post.targetHookSec!);
      expect(copy.script!.hookTimestampSec).toBeLessThan(1.2);
    }

    const applied = await db.learningLog.findUniqueOrThrow({ where: { id: learning.id } });
    expect(applied).toMatchObject({ applied: true, appliedInCampaignId: seeded.campaignId });
    expect(applied.appliedAt).not.toBeNull();

    // The next campaign's Strategist sees it once more, as context only.
    const next = await strategistLearnings(h.deps.prisma, seeded.client.id);
    expect(next.unapplied).toEqual([]);
    expect(next.recentlyApplied.map((row) => row.id)).toEqual([learning.id]);
  });
});

describe("a learning that favours later hooks", () => {
  it("reaches the Copywriter as a floor as well as a deadline, and the copy keeps to both", async () => {
    const h = (harness = await startHarness({ pipeline: PIPELINE }));
    const db = testDb();
    const seeded = await seedProposedPlan(h, { postCount: 2, type: "REEL" });
    const learning = await db.learningLog.create({
      data: {
        clientId: seeded.client.id,
        takeaway: "Hooks landing at or after 2s scored 1.6× the rest.",
        recommendation: "Land every video's hook at 2s or later.",
        metric: "hook_sec",
        direction: "higher",
        threshold: 2,
        claimedLift: 1.6,
        computedLift: 1.6,
        confidence: "MEDIUM",
        evidencePostIds: [],
        appliesTo: { platforms: ["INSTAGRAM"], postTypes: ["REEL"] },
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
        })) === 2,
      30_000,
    );

    const strategy = await db.agentTask.findFirstOrThrow({
      where: { graphId: seeded.graphId, action: "strategy" },
    });
    expect(StrategistOutput.parse(strategy.output).appliedLearningIds).toEqual([learning.id]);
    const writes = await db.agentTask.findMany({
      where: { graphId: seeded.graphId, action: "write" },
      include: { post: true },
    });
    expect(writes).toHaveLength(2);
    for (const write of writes) {
      const post = write.post!;
      expect(post).toMatchObject({ targetHookSec: 2.3, minHookSec: 2 });
      expect(CopywriterInput.parse(write.input).post).toMatchObject({
        targetHookSec: 2.3,
        minHookSec: 2,
      });
      const hook = CopywriterOutput.parse(post.copy).script!.hookTimestampSec;
      expect(hook).toBeGreaterThanOrEqual(2);
      expect(hook).toBeLessThanOrEqual(2.3);
    }
  });
});
