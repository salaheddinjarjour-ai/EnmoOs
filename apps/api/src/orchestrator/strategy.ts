import type { DbClient, DbTransaction, LearningLog, Post } from "@enmo/db";
import {
  LearningAppliesTo,
  LearningDirection,
  LearningMetric,
  STRATEGIST_LIMITS,
  platformNotesFor,
  strategyAngleFor,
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
import { postUpdated } from "./post-status";
import { finish, succeed } from "./task-outcome";
import { runContextOf, type TaskWithContext } from "./tasks";

/*
 * The Strategist's `strategy` node (DESIGN §C "Strategist", §F "Applied learnings"): once per
 * campaign, before any Copywriter runs. Its input is the approved plan's posts, the client's
 * unapplied learnings (newest first) plus the few it applied most recently as context, the
 * Analyst's latest brief and the platform notes. Its output is stored on the task, the pillars on
 * the campaign, and each post's angle, hook, pillar, hook type and hook timing on the post, where
 * postContextOf hands them to the Copywriter. The learnings it acted on are marked applied in the
 * same transaction, so each insight surfaces as unapplied exactly once.
 *
 * Phase 6 unit U2 owns this file; Step A wired it as a working baseline so the default pipeline
 * runs end to end.
 */

/** "p12" → 12, so posts reach the Strategist in plan order. */
function refNumber(ref: string): number {
  return Number(ref.replace(/^\D+/, "")) || 0;
}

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

/** A LearningLog row as the Strategist reads it. */
export function strategistLearningOf(row: LearningLog): StrategistLearning {
  const where = `LearningLog ${row.id}`;
  return {
    id: row.id,
    takeaway: row.takeaway,
    recommendation: row.recommendation,
    metric: parseStored(LearningMetric, row.metric, `${where}.metric`),
    direction: parseStored(LearningDirection, row.direction, `${where}.direction`),
    threshold: row.threshold,
    computedLift: row.computedLift,
    confidence: row.confidence,
    appliesTo: parseStored(LearningAppliesTo, row.appliesTo, `${where}.appliesTo`),
  };
}

/** The unapplied learnings (newest first) and the most recently applied ones, as context. */
export async function strategistLearnings(
  db: DbClient,
  clientId: string,
): Promise<StrategistInput["learnings"]> {
  const [unapplied, recentlyApplied] = await Promise.all([
    db.learningLog.findMany({
      where: { clientId, applied: false },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: STRATEGIST_LIMITS.unappliedMax,
    }),
    db.learningLog.findMany({
      where: { clientId, applied: true },
      orderBy: [{ appliedAt: "desc" }, { id: "desc" }],
      take: STRATEGIST_LIMITS.recentlyAppliedMax,
    }),
  ]);
  return {
    unapplied: unapplied.map(strategistLearningOf),
    recentlyApplied: recentlyApplied.map(strategistLearningOf),
  };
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
  ).sort((a, b) => refNumber(a.ref) - refNumber(b.ref));
  if (posts.length === 0) throw new Error(`AgentTask ${task.id}'s plan has no posts`);

  const input: StrategistInput = {
    brief,
    brand: brandContextOf(client),
    posts: posts.map(strategistPostOf),
    learnings: await strategistLearnings(deps.prisma, client.id),
    analystBrief: await latestAnalystBrief(deps.prisma, client.id),
    platformNotes: platformNotesFor(brief.platforms),
  };
  await deps.prisma.agentTask.update({ where: { id: task.id }, data: { input } });

  const { output } = await runAgentFor(deps, "STRATEGIST.plan", input, runContextOf(task));

  const events = new EventBatch();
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
        },
      });
      postUpdated(events, updated);
    }
    await markApplied(tx, deps.clock.now(), client.id, campaign.id, output);
    return true;
  });
  if (stored) await finish(deps, task, events);
}

/**
 * The learnings the strategy acted on become applied in this campaign. Only still-unapplied rows of
 * this client change: a learning another campaign applied first keeps that campaign's mark.
 */
async function markApplied(
  tx: DbTransaction,
  now: Date,
  clientId: string,
  campaignId: string,
  output: StrategistOutput,
): Promise<number> {
  if (output.appliedLearningIds.length === 0) return 0;
  const { count } = await tx.learningLog.updateMany({
    where: { id: { in: output.appliedLearningIds }, clientId, applied: false },
    data: { applied: true, appliedAt: now, appliedInCampaignId: campaignId },
  });
  return count;
}
