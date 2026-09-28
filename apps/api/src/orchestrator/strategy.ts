import type { DbClient, DbTransaction, LearningLog, Post, Prisma } from "@enmo/db";
import {
  HookType,
  LEARNING_MIN_LIFT,
  LearningAppliesTo,
  LearningDirection,
  STRATEGIST_LIMITS,
  StrategyLearningMetric,
  learningAppliesToBrief,
  platformNotesFor,
  strategyAngleFor,
  strategyHookFloor,
  type Brief,
  type LearningScope,
  type StrategistInput,
  type StrategistLearning,
  type StrategistOutput,
  type StrategistPost,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { parseStored } from "../lib/stored";
import { runAgentFor } from "./agent-run";
import { brandContextOf, isoDate, storedBrief } from "./context";
import { EventBatch } from "./events";
import { createAgentMessage, messageCreated } from "./messages";
import { postUpdated } from "./post-status";
import { refNumber } from "./progress";
import { finish, succeed } from "./task-outcome";
import { runContextOf, type TaskWithContext } from "./tasks";

/*
 * The Strategist's `strategy` node (DESIGN §C "Strategist", §F "Applied learnings"): once per
 * campaign, before any Copywriter runs. Its input is the approved plan's posts, the client's
 * unapplied learnings that bear on the brief (newest first) plus the few it applied most recently
 * as context, the Analyst's latest brief and the platform notes. Its output is stored on the task,
 * the pillars on the campaign, and each post's angle, hook, pillar, hook type and hook timing (the
 * deadline, and the floor a learning favouring later hooks sets: strategyHookFloor) on the post,
 * where postContextOf hands them to the Copywriter. The learnings it acted on are marked
 * applied in the same transaction, so each insight surfaces as unapplied exactly once, and the
 * Strategist signs a note in the thread saying which pillars it set and what it applied.
 */

function strategistPostOf(post: Post): StrategistPost {
  return {
    ref: post.ref,
    type: post.type,
    platforms: post.platforms,
    targetDate: post.targetDate ? isoDate(post.targetDate) : isoDate(post.createdAt),
    // approveGraph stores the plan's angle and pillar hint on the post.
    plannedAngle: post.angle ?? "",
    pillarHint: post.pillar,
  };
}

/**
 * A LearningLog row as the Strategist reads it; null for one it couldn't act on: a metric no
 * strategy sets, hook timing without a threshold, or a hook type or pillar without the category
 * its evidence shares (STRATEGY_ACTIONABLE keeps those out of the query already).
 */
export function strategistLearningOf(row: LearningLog): StrategistLearning | null {
  const where = `LearningLog ${row.id}`;
  const metric = StrategyLearningMetric.safeParse(row.metric);
  if (!metric.success) return null;
  const actionable =
    metric.data === "hook_sec"
      ? row.threshold !== null
      : metric.data === "hook_type"
        ? HookType.safeParse(row.category).success
        : !!row.category?.trim();
  if (!actionable) return null;
  return {
    id: row.id,
    takeaway: row.takeaway,
    recommendation: row.recommendation,
    metric: metric.data,
    direction: parseStored(LearningDirection, row.direction, `${where}.direction`),
    threshold: metric.data === "hook_sec" ? row.threshold : null,
    category: metric.data === "hook_sec" ? null : row.category,
    computedLift: row.computedLift,
    confidence: row.confidence,
    appliesTo: parseStored(LearningAppliesTo, row.appliesTo, `${where}.appliesTo`),
  };
}

/** The platforms and post types a brief covers, for matching learnings against it. */
export function briefScope(brief: Pick<Brief, "platforms" | "postMix">): LearningScope {
  return {
    platforms: brief.platforms,
    postTypes: [...new Set(brief.postMix.map((mix) => mix.type))],
  };
}

/** Rows read per page while looking for learnings that bear on a brief. */
const SCAN_PAGE = 100;

/**
 * The newest `limit` learnings matching `where` (in `orderBy` order) whose appliesTo overlaps
 * `scope`; every match when there is no scope.
 */
async function newestMatching(
  db: DbClient,
  where: Prisma.LearningLogWhereInput,
  orderBy: Prisma.LearningLogOrderByWithRelationInput[],
  scope: LearningScope | null,
  limit: number,
): Promise<StrategistLearning[]> {
  const found: StrategistLearning[] = [];
  for (let skip = 0; found.length < limit; skip += SCAN_PAGE) {
    const rows = await db.learningLog.findMany({ where, orderBy, skip, take: SCAN_PAGE });
    for (const row of rows) {
      const learning = strategistLearningOf(row);
      if (!learning) continue;
      if (scope && !learningAppliesToBrief(learning.appliesTo, scope)) continue;
      found.push(learning);
      if (found.length === limit) break;
    }
    if (rows.length < SCAN_PAGE) break;
  }
  return found;
}

/**
 * Learnings the scores back (liftBacksClaim, as a query). The Analyst's report never stores any
 * other (measureLearnings); the Strategist is told to act on what it is offered, so a row that
 * reached the table some other way must not be offered either.
 */
const BACKED_BY_SCORES = {
  claimedLift: { gt: 1 },
  computedLift: { gte: LEARNING_MIN_LIFT },
} as const satisfies Prisma.LearningLogWhereInput;

/**
 * Learnings a strategy can act on (StrategyLearningMetric), as a query: hook timing with its
 * threshold, a hook type or pillar with the category its evidence shares. The rest (post type, time
 * of day, captions, hashtags, scenes) are the team's; offered, they would be marked applied without
 * any post changing because of them.
 */
const STRATEGY_ACTIONABLE = {
  OR: [
    { metric: "hook_sec", threshold: { not: null } },
    { metric: { in: ["hook_type", "pillar"] }, category: { not: null } },
  ],
} as const satisfies Prisma.LearningLogWhereInput;

/**
 * The unapplied learnings (newest first, at most STRATEGIST_LIMITS.unappliedMax) and the most
 * recently applied ones (at most recentlyAppliedMax), as context. A week's learnings share one
 * timestamp and a campaign applies its learnings at one instant, so the strongest measured lift
 * comes first among equals: when a campaign applied more than fit, the strongest stay in view.
 * With a `scope` (the brief's platforms and post types) only learnings that bear on it count; the
 * rest wait for a campaign they do. Only learnings the scores back (BACKED_BY_SCORES) about what a
 * strategy sets (STRATEGY_ACTIONABLE) are offered.
 */
export async function strategistLearnings(
  db: DbClient,
  clientId: string,
  scope: LearningScope | null = null,
): Promise<StrategistInput["learnings"]> {
  const [unapplied, recentlyApplied] = await Promise.all([
    newestMatching(
      db,
      { clientId, applied: false, ...BACKED_BY_SCORES, ...STRATEGY_ACTIONABLE },
      [{ createdAt: "desc" }, { computedLift: "desc" }, { id: "desc" }],
      scope,
      STRATEGIST_LIMITS.unappliedMax,
    ),
    newestMatching(
      db,
      { clientId, applied: true, ...BACKED_BY_SCORES, ...STRATEGY_ACTIONABLE },
      [{ appliedAt: "desc" }, { computedLift: "desc" }, { id: "desc" }],
      scope,
      STRATEGIST_LIMITS.recentlyAppliedMax,
    ),
  ]);
  return { unapplied, recentlyApplied };
}

/** The latest AnalystReport's brief for the Strategist; null before the client's first report. */
async function latestAnalystBrief(db: DbClient, clientId: string): Promise<string | null> {
  const report = await db.analystReport.findFirst({
    where: { clientId },
    orderBy: [{ weekOf: "desc" }, { createdAt: "desc" }],
    select: { strategistBrief: true },
  });
  return report?.strategistBrief.trim() ? report.strategistBrief : null;
}

export async function runStrategy(deps: Deps, task: TaskWithContext): Promise<void> {
  const { campaign } = task.graph;
  const client = campaign.client;
  if (!client) throw new Error(`AgentTask ${task.id}'s campaign has no client`);
  const brief = storedBrief(campaign);

  const posts = (
    await deps.prisma.post.findMany({
      where: { campaignId: campaign.id, tasks: { some: { graphId: task.graphId } } },
    })
  ).sort((a, b) => refNumber(a.ref) - refNumber(b.ref) || a.ref.localeCompare(b.ref));
  if (posts.length === 0) throw new Error(`AgentTask ${task.id}'s plan has no posts`);

  const input: StrategistInput = {
    brief,
    brand: brandContextOf(client),
    posts: posts.map(strategistPostOf),
    learnings: await strategistLearnings(deps.prisma, client.id, briefScope(brief)),
    analystBrief: await latestAnalystBrief(deps.prisma, client.id),
    platformNotes: platformNotesFor(brief.platforms),
  };
  await deps.prisma.agentTask.update({ where: { id: task.id }, data: { input } });

  const { output } = await runAgentFor(deps, "STRATEGIST.plan", input, runContextOf(task));

  const events = new EventBatch();
  const threadId = campaign.thread?.id ?? null;
  const stored = await deps.prisma.$transaction(async (tx) => {
    if (!(await succeed(deps, tx, task.id, output))) return false;
    await tx.campaign.update({ where: { id: campaign.id }, data: { pillars: output.pillars } });
    for (const post of posts) {
      const angle = strategyAngleFor(output, post.ref);
      // The validator gives every post an angle; a post without one keeps the plan's.
      if (!angle) continue;
      const updated = await tx.post.update({
        where: { id: post.id },
        data: {
          angle: angle.angle,
          hook: angle.hook,
          pillar: angle.pillar,
          hookType: angle.hookType,
          targetHookSec: angle.targetHookSec,
          minHookSec: strategyHookFloor(input.learnings, angle),
        },
      });
      postUpdated(events, updated);
    }
    const applied = await markApplied(tx, deps.clock.now(), client.id, campaign.id, output);
    if (threadId) {
      const note = await createAgentMessage(tx, {
        threadId,
        agent: "STRATEGIST",
        kind: "TEXT",
        content: strategyNote(input, output, applied),
        payload: null,
      });
      messageCreated(events, note);
    }
    return true;
  });
  if (stored) await finish(deps, task, events);
}

/**
 * The learnings the strategy acted on become applied in this campaign. Only still-unapplied rows of
 * this client change: a learning another campaign applied first keeps that campaign's mark (and
 * one an Analyst re-run replaced meanwhile is gone). Returns the ids this campaign applied.
 */
async function markApplied(
  tx: DbTransaction,
  now: Date,
  clientId: string,
  campaignId: string,
  output: StrategistOutput,
): Promise<Set<string>> {
  const ids = [...new Set(output.appliedLearningIds)];
  if (ids.length === 0) return new Set();
  await tx.learningLog.updateMany({
    where: { id: { in: ids }, clientId, applied: false },
    data: { applied: true, appliedAt: now, appliedInCampaignId: campaignId },
  });
  const rows = await tx.learningLog.findMany({
    where: { id: { in: ids }, appliedInCampaignId: campaignId },
    select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The refs of the posts whose angles cite `learningId`, in plan order. */
function citedOn(output: StrategistOutput, learningId: string): string[] {
  return output.angles
    .filter((angle) => angle.learningIds.includes(learningId))
    .map((angle) => angle.postRef)
    .sort((a, b) => refNumber(a) - refNumber(b));
}

/**
 * "1s: p1, p2 · 2–2.3s: p3": when each video's hook lands, grouped by timing; a span when a
 * learning favouring later hooks also sets the earliest second (strategyHookFloor).
 */
function hookTimings(input: StrategistInput, output: StrategistOutput): string | null {
  const byTiming = new Map<string, { from: number; to: number; refs: string[] }>();
  for (const angle of output.angles) {
    if (angle.targetHookSec === null) continue;
    const to = angle.targetHookSec;
    const from = strategyHookFloor(input.learnings, angle) ?? to;
    const key = `${from}-${to}`;
    const group = byTiming.get(key) ?? { from, to, refs: [] };
    group.refs.push(angle.postRef);
    byTiming.set(key, group);
  }
  if (byTiming.size === 0) return null;
  return [...byTiming.values()]
    .sort((a, b) => a.to - b.to || a.from - b.from)
    .map(({ from, to, refs }) => {
      const when = from < to ? `${from}–${to}s` : `${to}s`;
      return `${when}: ${refs.sort((a, b) => refNumber(a) - refNumber(b)).join(", ")}`;
    })
    .join(" · ");
}

/** The Strategist's note to the thread: the pillars, and which learnings shaped which posts. */
export function strategyNote(
  input: StrategistInput,
  output: StrategistOutput,
  applied: ReadonlySet<string>,
): string {
  const lines = [
    `Strategy set for ${plural(input.posts.length, "post")}: ${plural(output.pillars.length, "pillar")} (${output.pillars.map((pillar) => pillar.name).join(", ")}).`,
  ];
  const cited = (learning: StrategistLearning) => citedOn(output, learning.id).length > 0;
  const fresh = input.learnings.unapplied.filter((learning) => applied.has(learning.id));
  if (fresh.length > 0) {
    lines.push(`Applied ${plural(fresh.length, "new learning")} from the Analyst:`);
    for (const learning of fresh) {
      lines.push(
        `- ${learning.takeaway.replace(/\.$/, "")} (measured ${learning.computedLift.toFixed(1)}×) → ${citedOn(output, learning.id).join(", ")}`,
      );
    }
  }
  // Earlier campaigns' learnings, and any another campaign applied first while this one ran.
  const held = [
    ...input.learnings.unapplied.filter((learning) => !applied.has(learning.id) && cited(learning)),
    ...input.learnings.recentlyApplied.filter(cited),
  ];
  if (fresh.length === 0 && held.length === 0) {
    lines.push("No new learnings bear on this brief yet.");
  }
  if (held.length > 0) {
    lines.push(
      `Still following: ${held.map((learning) => learning.takeaway.replace(/\.$/, "")).join("; ")}.`,
    );
  }
  const timings = hookTimings(input, output);
  if (timings) lines.push(`Video hooks land at ${timings}.`);
  return lines.join("\n");
}
