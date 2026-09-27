import type { DbClient, DbTransaction } from "@enmo/db";
import {
  AnalystBaseline,
  LEARNING_METRIC_LABEL,
  LearningAppliesTo,
  LearningDirection,
  LearningMetric,
  Platform,
  SCORE_BASELINE,
  computeLift,
  isStrategyLearningMetric,
  learningAppliesToBrief,
  learningCategory,
  learningSplit,
  liftBacksClaim,
  type AnalystInput,
  type AnalystLearning,
  type AnalystOutput,
  type AnalystPost,
  type ChatMessageDto,
  type LearningCondition,
  type LearningScope,
  type PriorLearning,
} from "@enmo/shared";
import { z } from "zod";
import type { Deps } from "../deps";
import { dateFromIsoDate } from "../orchestrator/context";
import { EventBatch } from "../orchestrator/events";
import { createAgentMessage, messageCreated } from "../orchestrator/messages";
import { analystFailureResolved, clearAnalystFailure } from "./analyst-failures";
import { postCountOf } from "./features";

/*
 * Storing one week's analysis (DESIGN §F "Weekly Analyst" 5–6): each learning's lift recomputed
 * from its evidence (computeLift over the same table the Analyst read, comparing the posts its claim
 * describes with the rest of its scope; a learning whose lift can't be computed, or that the scores
 * don't back, is dropped), the AnalystReport (unique per client and week) and its LearningLogs in
 * one transaction, then learning.created for each learning and the Analyst's signed note in the
 * threads of the campaigns whose posts it read. Running a week again replaces that week's report
 * and its unapplied learnings; learnings a Strategist already applied are history and stay.
 */

/** AnalystReport.stats: the week's numbers, as computed in code. */
export const AnalystReportStats = z.object({
  scoredPosts: z.int().nonnegative(),
  scoredVariants: z.int().nonnegative(),
  /** Mean variant score (SCORE_BASELINE = the account's ordinary post). */
  meanScore: z.number().nullable(),
  meanEngagementRate: z.number().nullable(),
  platforms: z.array(
    z.object({
      platform: Platform,
      variants: z.int().nonnegative(),
      meanScore: z.number(),
    }),
  ),
  baselines: z.array(AnalystBaseline),
  /**
   * Learnings the Analyst reported, and those dropped because their lift couldn't be computed, the
   * scores don't back it, or it restates an applied one (measureLearnings).
   */
  learningsReported: z.int().nonnegative(),
  learningsDropped: z.int().nonnegative(),
  promptVersion: z.string(),
});
export type AnalystReportStats = z.infer<typeof AnalystReportStats>;

/** A learning the code could measure: the Analyst's claim with the lift its evidence shows. */
export interface MeasuredLearning extends AnalystLearning {
  computedLift: number;
  /** A categorical learning's category (learningCategory); null for a numeric one. */
  category: string | null;
}

type Db = DbClient | DbTransaction;

const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Why the week's report leaves a learning out: its lift can't be measured, the scores don't back
 * it, or it restates one a Strategist already applied.
 */
export type DropReason = "unmeasured" | "unbacked" | "applied";

/** A learning the week's report leaves out, with the lift the table showed (null: none). */
export interface DroppedLearning {
  learning: AnalystLearning;
  computedLift: number | null;
  reason: DropReason;
}

/** A learning a Strategist has applied, as a new one is compared with it (appliedLearningsOf). */
export interface AppliedLearning extends LearningCondition {
  category: string | null;
  appliesTo: LearningScope;
}

/**
 * Whether a new learning says what an applied one said: the same metric, direction, threshold and
 * category, over an overlapping scope. Each insight surfaces as unapplied once; the Strategist
 * keeps following an applied one as context, so a restatement must not be offered as new.
 */
function restates(learning: MeasuredLearning, applied: AppliedLearning): boolean {
  return (
    learning.metric === applied.metric &&
    learning.direction === applied.direction &&
    learning.threshold === applied.threshold &&
    learning.category === applied.category &&
    learningAppliesToBrief(learning.appliesTo, applied.appliesTo)
  );
}

export interface MeasuredLearnings {
  /** The learnings the scores back, in the Analyst's order. */
  kept: MeasuredLearning[];
  dropped: DroppedLearning[];
}

/**
 * Each learning with the lift the table shows for its claim, and as its evidence the posts that
 * lift was measured over (learningSplit: what validateAnalyst already held the cited posts to).
 * Dropped: learnings whose lift can't be computed (too few posts on a side, nothing to divide by),
 * those the scores don't back (liftBacksClaim): a claim the table contradicts, or a gap too small
 * to act on, must not steer the Strategist; and those that restate one of the client's `applied`
 * learnings, which would otherwise be offered to the Strategist a second time.
 */
export function measureLearnings(
  posts: readonly AnalystPost[],
  learnings: readonly AnalystLearning[],
  applied: readonly AppliedLearning[] = [],
): MeasuredLearnings {
  const measured: MeasuredLearnings = { kept: [], dropped: [] };
  for (const learning of learnings) {
    const split = learningSplit(posts, learning);
    const computedLift = computeLift(posts, learning);
    if (split === null || computedLift === null) {
      measured.dropped.push({ learning, computedLift: null, reason: "unmeasured" });
      continue;
    }
    if (!liftBacksClaim(learning.claimedLift, computedLift)) {
      measured.dropped.push({ learning, computedLift, reason: "unbacked" });
      continue;
    }
    const evidence = { ...learning, evidencePostIds: split.evidencePostIds };
    const kept = { ...evidence, computedLift, category: learningCategory(posts, evidence) };
    if (applied.some((prior) => restates(kept, prior))) {
      measured.dropped.push({ learning, computedLift, reason: "applied" });
    } else {
      measured.kept.push(kept);
    }
  }
  return measured;
}

/** The client's applied learnings, for measureLearnings to leave restatements of them out. */
export async function appliedLearningsOf(db: Db, clientId: string): Promise<AppliedLearning[]> {
  const rows = await db.learningLog.findMany({
    where: { clientId, applied: true },
    select: { metric: true, direction: true, threshold: true, category: true, appliesTo: true },
  });
  return rows.flatMap((row) => {
    const metric = LearningMetric.safeParse(row.metric);
    const direction = LearningDirection.safeParse(row.direction);
    const appliesTo = LearningAppliesTo.safeParse(row.appliesTo);
    return metric.success && direction.success && appliesTo.success
      ? [
          {
            metric: metric.data,
            direction: direction.data,
            threshold: row.threshold,
            category: row.category,
            appliesTo: appliesTo.data,
          },
        ]
      : [];
  });
}

export function reportStats(
  input: AnalystInput,
  reported: number,
  measured: number,
  promptVersion: string,
): AnalystReportStats {
  const { posts } = input;
  return {
    scoredPosts: postCountOf(posts),
    scoredVariants: posts.length,
    meanScore: mean(posts.map((row) => row.score)),
    meanEngagementRate: mean(posts.map((row) => row.engagementRate)),
    platforms: Platform.options.flatMap((platform) => {
      const scores = posts.filter((row) => row.platform === platform).map((row) => row.score);
      return scores.length === 0
        ? []
        : [{ platform, variants: scores.length, meanScore: mean(scores)! }];
    }),
    baselines: input.baselines,
    learningsReported: reported,
    learningsDropped: reported - measured,
    promptVersion,
  };
}

/**
 * What earlier reports said (newest first, at most `limit`), so the Analyst doesn't repeat itself.
 * The week's own unapplied learnings are left out: a re-run replaces them.
 */
export async function priorLearningsFor(
  db: Db,
  clientId: string,
  weekOf: string,
  limit: number,
): Promise<PriorLearning[]> {
  const rows = await db.learningLog.findMany({
    where: {
      clientId,
      OR: [
        { applied: true },
        { reportId: null },
        { report: { weekOf: { not: dateFromIsoDate(weekOf) } } },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: { takeaway: true, metric: true, direction: true, applied: true },
  });
  return rows.flatMap((row) => {
    const metric = LearningMetric.safeParse(row.metric);
    const direction = LearningDirection.safeParse(row.direction);
    return metric.success && direction.success
      ? [
          {
            takeaway: row.takeaway,
            metric: metric.data,
            direction: direction.data,
            applied: row.applied,
          },
        ]
      : [];
  });
}

export interface StoreReportRequest {
  clientId: string;
  weekOf: string;
  output: AnalystOutput;
  learnings: readonly MeasuredLearning[];
  stats: AnalystReportStats;
  agentRunId: string | null;
}

export interface StoredReport {
  reportId: string;
  learnings: { id: string; takeaway: string }[];
  /** An earlier run of the week had failed, and this report resolved its alert. */
  resolvedFailure: boolean;
}

/** Serialises report writes for one client (and so re-runs of one week). */
async function lockClient(tx: DbTransaction, clientId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Client" WHERE id = ${clientId} FOR NO KEY UPDATE`;
}

/**
 * The report and its learnings, replacing the week's earlier report and unapplied learnings; the
 * week's failure, if an earlier run left one, is resolved with it.
 */
export async function storeReport(deps: Deps, request: StoreReportRequest): Promise<StoredReport> {
  const { clientId, output, stats } = request;
  const weekOf = dateFromIsoDate(request.weekOf);
  const now = deps.clock.now();
  return deps.prisma.$transaction(async (tx) => {
    await lockClient(tx, clientId);
    const report = await tx.analystReport.upsert({
      where: { clientId_weekOf: { clientId, weekOf } },
      create: {
        clientId,
        weekOf,
        summary: output.summary,
        strategistBrief: output.strategistBrief,
        stats,
        agentRunId: request.agentRunId,
        createdAt: now,
      },
      update: {
        summary: output.summary,
        strategistBrief: output.strategistBrief,
        stats,
        agentRunId: request.agentRunId,
      },
      select: { id: true },
    });
    await tx.learningLog.deleteMany({ where: { reportId: report.id, applied: false } });
    const resolvedFailure = await clearAnalystFailure(tx, clientId, request.weekOf);
    const learnings: StoredReport["learnings"] = [];
    // Readers list learnings newest first (createdAt, then id, both descending) and the week's
    // share one timestamp, so they are written weakest first: the strongest then reads first.
    for (const learning of [...request.learnings].reverse()) {
      const row = await tx.learningLog.create({
        data: {
          clientId,
          reportId: report.id,
          takeaway: learning.takeaway,
          recommendation: learning.recommendation,
          metric: learning.metric,
          direction: learning.direction,
          threshold: learning.threshold,
          category: learning.category,
          claimedLift: learning.claimedLift,
          computedLift: learning.computedLift,
          confidence: learning.confidence,
          evidencePostIds: [...new Set(learning.evidencePostIds)],
          appliesTo: learning.appliesTo,
          createdAt: now,
        },
        select: { id: true, takeaway: true },
      });
      learnings.unshift(row);
    }
    return { reportId: report.id, learnings, resolvedFailure };
  });
}

const liftText = (lift: number) => `${lift.toFixed(1)}×`;

/** The Analyst's note to a campaign's thread about the week. */
export function analystNote(
  weekOf: string,
  stats: AnalystReportStats,
  learnings: readonly MeasuredLearning[],
): string {
  const posts = `${stats.scoredPosts} post${stats.scoredPosts === 1 ? "" : "s"}`;
  const mean =
    stats.meanScore === null
      ? ""
      : ` Mean score ${stats.meanScore.toFixed(2)} against the account baseline of ${SCORE_BASELINE.toFixed(2)}.`;
  const head = `Weekly analysis, week of ${weekOf}: ${posts} scored (${stats.scoredVariants} platform variants).${mean}`;
  if (learnings.length === 0) {
    return `${head}\nNo pattern was strong enough to act on yet; the next campaign keeps testing.`;
  }
  const lines = learnings.map(
    (learning) =>
      `- ${learning.takeaway.replace(/\.$/, "")} (${LEARNING_METRIC_LABEL[learning.metric]}; measured ${liftText(learning.computedLift)} over ${new Set(learning.evidencePostIds).size} posts, ${learning.confidence.toLowerCase()} confidence)`,
  );
  return [head, "Learned:", ...lines, whoActs(learnings)].join("\n");
}

/**
 * Who acts on the week's learnings: the Strategist on what a post's strategy sets (hook timing,
 * hook type, pillar); the rest are the team's to weigh, since no agent would change a post for them.
 */
function whoActs(learnings: readonly MeasuredLearning[]): string {
  const strategist = learnings.filter((learning) => isStrategyLearningMetric(learning.metric));
  if (strategist.length === learnings.length) {
    return learnings.length === 1
      ? "The Strategist applies it in the client's next campaign."
      : "The Strategist applies them in the client's next campaigns.";
  }
  const team = learnings.length === 1 ? "It is" : "They are";
  if (strategist.length === 0) {
    return `${team} for the team to weigh when planning: the Strategist only acts on hook timing, hook types and pillars.`;
  }
  return `The Strategist applies the hook and pillar ${strategist.length === 1 ? "finding" : "findings"} in the client's next campaign; the rest are for the team to weigh when planning.`;
}

/** Threads of the campaigns whose posts are in the table, oldest campaign first. */
async function threadsOf(db: Db, postIds: readonly string[]): Promise<string[]> {
  if (postIds.length === 0) return [];
  const threads = await db.chatThread.findMany({
    where: { campaign: { posts: { some: { id: { in: [...postIds] } } } } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return threads.map((thread) => thread.id);
}

/**
 * After the report committed: learning.created per learning (global channel), alert.resolved when
 * it resolved the week's failure, and the Analyst's signed note in each campaign thread the week's
 * posts came from.
 */
export async function announceReport(
  deps: Deps,
  request: {
    clientId: string;
    weekOf: string;
    posts: readonly AnalystPost[];
    stats: AnalystReportStats;
    learnings: readonly MeasuredLearning[];
    stored: StoredReport;
  },
): Promise<void> {
  const events = new EventBatch();
  for (const learning of request.stored.learnings) {
    events.global("learning.created", {
      learningId: learning.id,
      clientId: request.clientId,
      takeaway: learning.takeaway,
    });
  }
  if (request.stored.resolvedFailure) analystFailureResolved(events, request.clientId);
  const content = analystNote(request.weekOf, request.stats, request.learnings);
  const threads = await threadsOf(deps.prisma, [
    ...new Set(request.posts.map((row) => row.postId)),
  ]);
  const notes: ChatMessageDto[] = [];
  for (const threadId of threads) {
    notes.push(
      await createAgentMessage(deps.prisma, {
        threadId,
        agent: "ANALYST",
        kind: "TEXT",
        content,
        payload: null,
      }),
    );
  }
  for (const note of notes) messageCreated(events, note);
  await events.publish(deps);
}
