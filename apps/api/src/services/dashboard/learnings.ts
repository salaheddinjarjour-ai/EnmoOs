import type { Prisma } from "@enmo/db";
import {
  LearningAppliesTo,
  LearningDirection,
  LearningMetric,
  type LearningDto,
  type LearningEvidenceDto,
  type LearningListQuery,
  type LearningListResponse,
} from "@enmo/shared";
import type { Deps } from "../../deps";
import { parseStored } from "../../lib/stored";
import { isoDate } from "../../orchestrator/context";
import type { ServiceUser } from "../actor";
import { clientScope } from "./scope";
import { viewerOf } from "../client-access";
import type { ScopedQuery } from "./scope";

/*
 * GET /v1/dashboard/learnings (DESIGN §G "LearningsFeed"; Phase 6 unit U3): the LearningLog feed,
 * newest first, keyset-paginated by id (`cursor`, `limit`): each learning's takeaway, claimed and
 * computed lift, evidence, applied flag with the campaign that applied it, and its report's week.
 * The evidence posts come with what the team reads them by (milestone 7): ref, title, campaign,
 * when they went live, the live link when they really went out, and whether they were only ever
 * test runs (their numbers are test numbers).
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

const EVIDENCE_SELECT = {
  id: true,
  ref: true,
  hook: true,
  angle: true,
  type: true,
  liveAt: true,
  campaign: { select: { id: true, name: true } },
  variants: {
    select: {
      score: true,
      publishJob: { select: { status: true, dryRun: true, liveUrl: true, publishedAt: true } },
    },
  },
} as const satisfies Prisma.PostSelect;

type EvidenceRow = Prisma.PostGetPayload<{ select: typeof EVIDENCE_SELECT }>;

function toEvidenceDto(row: EvidenceRow): LearningEvidenceDto {
  const out = row.variants.flatMap((variant) =>
    variant.publishJob?.status === "PUBLISHED" ? [variant.publishJob] : [],
  );
  const real = out.filter((job) => !job.dryRun);
  const scores = row.variants.flatMap((variant) => (variant.score === null ? [] : [variant.score]));
  return {
    postId: row.id,
    ref: row.ref,
    title: row.hook?.trim() || row.angle?.trim() || row.ref,
    campaign: row.campaign,
    type: row.type,
    liveAt: row.liveAt?.toISOString() ?? null,
    liveUrl: real.find((job) => job.liveUrl)?.liveUrl ?? null,
    testOnly: out.length > 0 && real.length === 0,
    score: scores.length > 0 ? scores.reduce((sum, value) => sum + value, 0) / scores.length : null,
  };
}

function toLearningDto(
  row: LearningRow,
  evidence: ReadonlyMap<string, LearningEvidenceDto> = new Map(),
): LearningDto {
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
    evidence: row.evidencePostIds.flatMap((postId) => {
      const post = evidence.get(postId);
      return post ? [post] : [];
    }),
    applied: row.applied,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    appliedInCampaignId: row.appliedInCampaignId,
    appliedInCampaign: row.appliedInCampaign,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listLearnings(
  deps: Deps,
  user: ServiceUser,
  query: LearningListQuery & ScopedQuery,
): Promise<LearningListResponse> {
  query = { ...query, viewer: await viewerOf(deps.prisma, user) };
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
  const posts = await deps.prisma.post.findMany({
    where: { id: { in: [...new Set(page.flatMap((row) => row.evidencePostIds))] } },
    select: EVIDENCE_SELECT,
  });
  // Where test results are switched off (a production server), a post that was only ever a
  // test run isn't shown as evidence: its numbers are test numbers.
  const evidence = new Map(
    posts
      .map(toEvidenceDto)
      .filter((post) => deps.config.SHOW_SIMULATED_RESULTS || !post.testOnly)
      .map((post) => [post.postId, post]),
  );
  return {
    items: page.map((row) => toLearningDto(row, evidence)),
    nextCursor: rows.length > query.limit && last ? last.id : null,
  };
}
