import type { Prisma } from "@enmo/db";
import {
  LearningAppliesTo,
  LearningDirection,
  LearningMetric,
  type LearningDto,
  type LearningListQuery,
  type LearningListResponse,
} from "@enmo/shared";
import type { Deps } from "../../deps";
import { parseStored } from "../../lib/stored";
import { isoDate } from "../../orchestrator/context";
import type { ServiceUser } from "../actor";
import { clientScope } from "./scope";

/*
 * GET /v1/dashboard/learnings (DESIGN §G "LearningsFeed"; Phase 6 unit U3): the LearningLog feed,
 * newest first, keyset-paginated by id (`cursor`, `limit`): each learning's takeaway, claimed and
 * computed lift, evidence, applied flag with the campaign that applied it, and its report's week.
 * Ids are cuids, which sort in creation order, so "newer than the cursor" is "id below it".
 */

const LEARNING_SELECT = {
  id: true,
  clientId: true,
  reportId: true,
  takeaway: true,
  recommendation: true,
  metric: true,
  direction: true,
  threshold: true,
  claimedLift: true,
  computedLift: true,
  confidence: true,
  appliesTo: true,
  evidencePostIds: true,
  applied: true,
  appliedAt: true,
  appliedInCampaignId: true,
  createdAt: true,
  report: { select: { weekOf: true } },
  appliedInCampaign: { select: { id: true, name: true } },
} as const satisfies Prisma.LearningLogSelect;

type LearningRow = Prisma.LearningLogGetPayload<{ select: typeof LEARNING_SELECT }>;

function toLearningDto(row: LearningRow): LearningDto {
  const where = `LearningLog ${row.id}`;
  return {
    id: row.id,
    clientId: row.clientId,
    reportId: row.reportId,
    weekOf: row.report ? isoDate(row.report.weekOf) : null,
    takeaway: row.takeaway,
    recommendation: row.recommendation,
    metric: parseStored(LearningMetric, row.metric, `${where}.metric`),
    direction: parseStored(LearningDirection, row.direction, `${where}.direction`),
    threshold: row.threshold,
    claimedLift: row.claimedLift,
    computedLift: row.computedLift,
    confidence: row.confidence,
    appliesTo: parseStored(LearningAppliesTo, row.appliesTo, `${where}.appliesTo`),
    evidencePostIds: row.evidencePostIds,
    applied: row.applied,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    appliedInCampaignId: row.appliedInCampaignId,
    appliedInCampaign: row.appliedInCampaign,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listLearnings(
  deps: Deps,
  _user: ServiceUser,
  query: LearningListQuery,
): Promise<LearningListResponse> {
  const rows = await deps.prisma.learningLog.findMany({
    where: {
      client: clientScope(query),
      ...(query.cursor ? { id: { lt: query.cursor } } : {}),
    },
    orderBy: { id: "desc" },
    // One more than the page: whether it exists says if there is a next page.
    take: query.limit + 1,
    select: LEARNING_SELECT,
  });
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toLearningDto),
    nextCursor: rows.length > query.limit && last ? last.id : null,
  };
}
