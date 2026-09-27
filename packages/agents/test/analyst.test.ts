import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import {
  AnalystOutput,
  COPY_SHAPE_BY_POST_TYPE,
  computeLift,
  platformNotesFor,
  strategyAngleFor,
  validateAnalyst,
  type AnalystInput,
  type AnalystPost,
  type Platform,
  type PostType,
  type StrategistLearning,
} from "@enmo/shared";
import {
  MockLlm,
  analystWeekly,
  getAgentDefinition,
  runAgent,
  spreadHookSec,
  strategistPlan,
} from "../src";
import { brand, brief, recordingHooks } from "./fixtures";

const ROTATION: PostType[] = ["REEL", "CAROUSEL", "STATIC", "TIKTOK"];

/** A small deterministic wobble, so no two rows score exactly alike. */
const wobble = (i: number) => 1 + ((i * 37) % 11) / 100 - 0.05;

/**
 * A week of 12 posts scored the way SyntheticMetrics would: hooks under 1.2s earn 3×, everything
 * else the account's ordinary rate. Hook timings follow the MockLlm default spread.
 */
function weekOfRows(
  hookFor: (ref: string) => number = spreadHookSec,
  rotation: readonly PostType[] = ROTATION,
): AnalystPost[] {
  const rows: AnalystPost[] = [];
  for (let i = 0; i < 12; i++) {
    const ref = `p${i + 1}`;
    const type = rotation[i % rotation.length]!;
    const platforms: Platform[] =
      type === "TIKTOK" ? ["TIKTOK"] : ["INSTAGRAM", "FACEBOOK", "TIKTOK"];
    const hookSec = COPY_SHAPE_BY_POST_TYPE[type] === "script" ? hookFor(ref) : null;
    platforms.forEach((platform, p) => {
      const score = (hookSec !== null && hookSec < 1.2 ? 3 : 1) * wobble(i * 3 + p);
      rows.push({
        postId: `post_${ref}`,
        ref,
        type,
        platform,
        publishedAt: `2027-03-0${1 + (i % 7)}T09:00:00.000Z`,
        hourBucket: 4,
        dayOfWeek: (1 + i) % 7,
        hookSec,
        hookType: hookSec === null ? null : "question",
        pillar: ["Product hero", "Ritual & moments", "Behind the craft"][i % 3]!,
        sceneCount: hookSec === null ? null : 4,
        captionLength: 180 + p * 20,
        hashtagCount: 4,
        score,
        engagementRate: 0.04 * score,
      });
    });
  }
  return rows;
}

function analystInput(overrides: Partial<AnalystInput> = {}): AnalystInput {
  return {
    client: {
      id: "client_qahwa",
      name: "Qahwa Co",
      timezone: "Asia/Riyadh",
      bannedWords: ["cheap", "instant coffee"],
    },
    weekOf: "2027-03-01",
    baselines: [{ platform: "INSTAGRAM", engagementRate: 0.04, source: "platform_history" }],
    posts: weekOfRows(),
    priorLearnings: [],
    ...overrides,
  };
}

async function analyse(input: AnalystInput): Promise<AnalystOutput> {
  const { output, attempts } = await runAgent(analystWeekly, input, {
    llm: new MockLlm(),
    ...recordingHooks(),
  });
  expect(attempts).toBe(1);
  expect(validateAnalyst(input, output)).toEqual([]);
  return output;
}

describe("ANALYST.weekly", () => {
  it("is registered with high effort, the client's banned words and a strict schema", () => {
    expect(getAgentDefinition("ANALYST.weekly")).toBe(analystWeekly);
    expect(analystWeekly.effort).toBe("high");
    // Its notes reach the threads, the feed and the Strategist: the banned words bind it too, but
    // the voice and visual style are the Strategist's business.
    expect(analystWeekly.brandBlock(analystInput())).toBe(
      [
        "# Client brand: Qahwa Co",
        "",
        "## Banned words: never use",
        "- cheap",
        "- instant coffee",
      ].join("\n"),
    );
    expect(analystWeekly.systemPrompt).toContain('"Banned words: never use"');
    expect(zodOutputFormat(AnalystOutput).schema).toMatchObject({
      type: "object",
      additionalProperties: false,
    });
    expect(analystWeekly.systemPrompt).toMatch(/Discover, Strategize, Create, Optimize/);
    expect(analystWeekly.systemPrompt).toMatch(/recomputes the lift/);
  });

  it("puts the feature table in the user turn", () => {
    const message = analystWeekly.userMessage(analystInput()) as string;
    expect(message).toContain("Week of 2027-03-01: 30 scored variants.");
    expect(message).toContain("- Instagram: 0.0400 (platform_history)");
    expect(message).toContain(
      "post_p2 | p2 | CAROUSEL | INSTAGRAM | 2 | 4 | - | - | Ritual & moments | - | 180 | 4 |",
    );
  });

  it("MockLlm finds the hook-timing split and reports the lift the code will recompute", async () => {
    const input = analystInput();
    const output = await analyse(input);
    const [first] = output.learnings;
    const fastPosts = [
      ...new Set(
        input.posts.filter((r) => r.hookSec !== null && r.hookSec < 1.2).map((r) => r.postId),
      ),
    ];
    expect(first).toMatchObject({
      metric: "hook_sec",
      direction: "lower",
      threshold: 1.2,
      appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
    });
    expect(first!.evidencePostIds.sort()).toEqual(fastPosts.sort());
    expect(fastPosts.length).toBeGreaterThanOrEqual(2);
    const computed = computeLift(input.posts, first!)!;
    expect(computed).toBeGreaterThan(1.5);
    // Fast-hook videos against slow-hook videos only: carousels and statics have no hook.
    const videos = input.posts.filter((r) => r.hookSec !== null);
    const mean = (rows: readonly AnalystPost[]) =>
      rows.reduce((sum, row) => sum + row.score, 0) / rows.length;
    expect(computed).toBeCloseTo(
      mean(videos.filter((r) => r.hookSec! < 1.2)) / mean(videos.filter((r) => r.hookSec! >= 1.2)),
      12,
    );
    expect(first!.claimedLift).toBeCloseTo(computed, 2);
    expect(first!.takeaway).toBe(
      `Hooks landing under 1.2s scored ${computed.toFixed(1)}× the rest.`,
    );
    expect(output.strategistBrief).toContain(first!.recommendation);
  });

  it("scopes a hook-timing learning to every video the week timed, not only its evidence", async () => {
    // Only reels land their hook early this week (p2, p5, p7, p10, p12), yet TikTok videos were
    // timed too: the learning is about hook timing, so it holds for them as well.
    const rotation: PostType[] = ["REEL", "REEL", "TIKTOK", "REEL", "REEL", "CAROUSEL"];
    const input = analystInput({ posts: weekOfRows(spreadHookSec, rotation) });
    const fast = input.posts.filter((row) => row.hookSec !== null && row.hookSec < 1.2);
    expect(new Set(fast.map((row) => row.type))).toEqual(new Set(["REEL"]));

    const [first] = (await analyse(input)).learnings;
    expect(first).toMatchObject({
      metric: "hook_sec",
      direction: "lower",
      threshold: 1.2,
      appliesTo: { platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"], postTypes: ["REEL", "TIKTOK"] },
    });
  });

  it("scopes a post-type learning to that type where it ran", async () => {
    // Every video is fast, so hook timing no longer splits anything; reels still beat the rest.
    const input = analystInput({ posts: weekOfRows(() => 1) });
    const output = await analyse(input);
    expect(output.learnings.some((learning) => learning.metric === "hook_sec")).toBe(false);
    const reels = output.learnings.find(
      (learning) =>
        learning.metric === "post_type" &&
        input.posts.find((row) => row.postId === learning.evidencePostIds[0])?.type === "REEL",
    );
    expect(reels?.appliesTo).toEqual({
      platforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
      postTypes: ["REEL"],
    });
  });

  it("doesn't repeat what earlier reports said", async () => {
    const output = await analyse(
      analystInput({
        priorLearnings: [
          {
            takeaway: "Hooks under 1.2s win.",
            metric: "hook_sec",
            direction: "lower",
            applied: true,
          },
        ],
      }),
    );
    expect(output.learnings.some((l) => l.metric === "hook_sec" && l.direction === "lower")).toBe(
      false,
    );
  });

  it("leaves unsaid a finding it can't put without a banned word, rather than failing the week", async () => {
    const plain = await analyse(analystInput());
    expect(plain.learnings[0]!.takeaway).toMatch(/^Hooks landing under/);
    const output = await analyse(
      analystInput({ client: { ...analystInput().client, bannedWords: ["landing"] } }),
    );
    expect(output.learnings.some((learning) => learning.metric === "hook_sec")).toBe(false);
    expect(output.learnings.length).toBeGreaterThan(0);
    expect(JSON.stringify(output)).not.toMatch(/landing/i);
  });

  it("reports nothing when nothing stands out", async () => {
    const flat = analystInput({ posts: weekOfRows(() => 2) });
    const output = await analyse(flat);
    expect(output.learnings).toEqual([]);
    expect(output.summary).toContain("No pattern was strong enough");
  });
});

describe("the loop, agent side", () => {
  it("a week-1 hook learning becomes week-2's targetHookSec", async () => {
    const week1 = analystInput();
    const report = await analyse(week1);
    const found = report.learnings[0]!;
    expect(found.metric).toBe("hook_sec");
    const learning: StrategistLearning = {
      id: "learn_1",
      takeaway: found.takeaway,
      recommendation: found.recommendation,
      metric: "hook_sec",
      direction: found.direction,
      threshold: found.threshold,
      category: null,
      computedLift: computeLift(week1.posts, found)!,
      confidence: found.confidence,
      appliesTo: found.appliesTo,
    };

    const platforms: Platform[] = ["INSTAGRAM", "FACEBOOK", "TIKTOK"];
    const posts = Array.from({ length: 12 }, (_, i) => {
      const type = ROTATION[i % ROTATION.length]!;
      return {
        ref: `p${i + 1}`,
        type,
        platforms: type === "TIKTOK" ? (["TIKTOK"] as Platform[]) : platforms,
        targetDate: "2027-03-09",
        plannedAngle: "Hero close-up: the iced line",
        pillarHint: null,
      };
    });
    const input = {
      brief: brief({ platforms, postMix: ROTATION.map((type) => ({ type, count: 3 })) }),
      brand: brand(),
      posts,
      learnings: { unapplied: [learning], recentlyApplied: [] },
      analystBrief: report.strategistBrief,
      platformNotes: platformNotesFor(platforms),
    };
    const { output } = await runAgent(strategistPlan, input, {
      llm: new MockLlm(),
      ...recordingHooks(),
    });
    expect(output.appliedLearningIds).toEqual(["learn_1"]);
    for (const post of posts) {
      const angle = strategyAngleFor(output, post.ref)!;
      if (post.type === "REEL" || post.type === "TIKTOK") {
        // Strictly under the learned threshold: a hook at 1.2s is a slow one.
        expect(angle.targetHookSec).toBeLessThan(1.2);
        expect(angle.learningIds).toEqual(["learn_1"]);
      } else {
        expect(angle.targetHookSec).toBeNull();
      }
    }

    // Scored like week 1, the strategy's week beats it by well over 1.2×.
    const week2 = weekOfRows((ref) => strategyAngleFor(output, ref)!.targetHookSec ?? 2);
    const mean = (rows: readonly AnalystPost[]) =>
      rows.reduce((sum, row) => sum + row.score, 0) / rows.length;
    expect(mean(week2) / mean(week1.posts)).toBeGreaterThanOrEqual(1.2);
  });
});
