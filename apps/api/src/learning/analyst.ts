import {
  addIsoDays,
  weekStartOf,
  type AnalyzeClientBody,
  type AnalyzeClientResponse,
} from "@enmo/shared";
import type { Deps } from "../deps";
import type { AnalystClientJob } from "../jobs/queues";
import type { RunAttempt } from "../jobs/types";
import { notFound } from "../lib/errors";
import type { ServiceUser } from "../services/actor";

/*
 * The weekly Analyst (DESIGN §F "Weekly Analyst"; Phase 6 unit U2). Every ANALYST_CRON (Mondays
 * 06:00 UTC) tick.analyst queues an analyst.client job per active client for its last full week;
 * POST /v1/clients/:id/analyze (analyst.run, MANAGER+) asks for one on demand. For one client and
 * week it:
 *   1. pulls any overdue metrics (metrics.ts captureDueMetrics),
 *   2. refreshes baselines and scores (baseline.ts refreshBaselines, scoring.ts rescoreClient),
 *   3. builds the feature table (features.ts buildFeatureTable),
 *   4. calls ANALYST.weekly (skipped below ANALYST_LIMITS.minScoredPosts scored posts),
 *   5. recomputes each learning's lift from its evidence (computeLift; a learning whose lift can't
 *      be computed is dropped) and stores the AnalystReport (unique per client and week) with its
 *      LearningLogs (direction and threshold included),
 *   6. emits learning.created for each new learning.
 *
 * Phase 6 Step A stub: the signatures are final, U2 fills the bodies.
 */

/** What one tick.analyst pass did. */
export interface AnalystTickReport {
  /** analyst.client jobs queued, one per active client. */
  queued: number;
}

/**
 * The week (its client-local Monday, YYYY-MM-DD) the Analyst reads at `now`: the full week before
 * the one `now` falls in, in the client's time zone.
 */
export function analysisWeekOf(now: Date, timezone: string): string {
  return addIsoDays(weekStartOf(now, timezone), -7);
}

/** tick.analyst: an analyst.client job per active client for the week analysisWeekOf names. */
export function analystTick(_deps: Deps): Promise<AnalystTickReport> {
  // Nothing is analysed until U2 lands; the weekly tick stays quiet meanwhile.
  return Promise.resolve({ queued: 0 });
}

/**
 * analyst.client: steps 1–6 above for one client and week. "analyzed" with the report and its
 * learnings (also when the week's report already exists: a week is analysed once), or "skipped"
 * with the reason (an archived client, too few scored posts).
 */
export function runAnalyst(
  _deps: Deps,
  job: AnalystClientJob,
  _attempt: RunAttempt,
): Promise<AnalyzeClientResponse> {
  return Promise.reject(
    new Error(
      `runAnalyst (client ${job.clientId}, week of ${job.weekOf}) is not implemented yet (Phase 6 U2)`,
    ),
  );
}

/**
 * POST /v1/clients/:id/analyze: the Analyst for one client now, for `body.weekOf` or the week
 * analysisWeekOf names. NOT_FOUND for an unknown or archived client.
 */
export async function analyzeClient(
  deps: Deps,
  _user: ServiceUser,
  clientId: string,
  body: AnalyzeClientBody,
): Promise<AnalyzeClientResponse> {
  const client = await deps.prisma.client.findFirst({
    where: { id: clientId, archivedAt: null },
    select: { id: true, timezone: true },
  });
  if (!client) throw notFound("Client");
  const weekOf = body.weekOf ?? analysisWeekOf(deps.clock.now(), client.timezone);
  throw new Error(
    `analyzeClient (client ${client.id}, week of ${weekOf}) is not implemented yet (Phase 6 U2)`,
  );
}
