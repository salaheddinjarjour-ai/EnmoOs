import { z } from "zod";
import { Confidence, Platform, PostType } from "../enums";
import { AlertKind } from "../events";
import { BaselineSource } from "../metrics";
import { KanbanColumn } from "../status";
import { LearningAppliesTo, LearningDirection, LearningMetric } from "../contracts/learning";
import { Id, IsoDate, IsoDateTime, NamedRef, listResponse } from "./common";
import { PostDto } from "./post";

/*
 * Command Center dashboard (DESIGN §E "dashboard", §F "Growth dashboard v1"):
 * GET /v1/dashboard/{pipeline,alerts,learnings,growth}?clientId (dashboard.read, every role) and
 * POST /v1/clients/:id/analyze (analyst.run, MANAGER+). All read-only except analyze; without a
 * clientId they cover every active client.
 */

/** Optional client filter every dashboard endpoint takes. */
export const DashboardQuery = z.object({
  clientId: Id.optional(),
});
export type DashboardQuery = z.infer<typeof DashboardQuery>;

/* ─── Pipeline ──────────────────────────────────────────────────────────────────────────────── */

/** Newest cards returned per kanban column; `count` still counts them all. */
export const PIPELINE_CARDS_PER_COLUMN = 24;

export const PipelineColumnDto = z.object({
  column: KanbanColumn,
  label: z.string(),
  /** Every post in the column (a FAILED post counts in the column it failed in). */
  count: z.int().nonnegative(),
  /** The newest PIPELINE_CARDS_PER_COLUMN, most recently updated first. */
  cards: z.array(PostDto),
});
export type PipelineColumnDto = z.infer<typeof PipelineColumnDto>;

/** GET /v1/dashboard/pipeline — the seven columns in board order. */
export const PipelineDto = z.object({
  columns: z.array(PipelineColumnDto),
  total: z.int().nonnegative(),
  /** Posts flagged needsAttention or FAILED, across all columns. */
  needsAttention: z.int().nonnegative(),
});
export type PipelineDto = z.infer<typeof PipelineDto>;

/* ─── Alerts ────────────────────────────────────────────────────────────────────────────────── */

/**
 * What a person can do about an alert from the alert itself, when following `href` isn't it:
 * analyze runs the week's analysis again (POST /v1/clients/:clientId/analyze {weekOf};
 * analyst.run, MANAGER+), for a weekly analysis that escalated or ran out of retries.
 */
export const AlertAction = z.object({
  kind: z.literal("analyze"),
  clientId: Id,
  weekOf: IsoDate,
});
export type AlertAction = z.infer<typeof AlertAction>;

/** One open alert: something stuck, failed, escalated, blocked on budget or a token expiring. */
export const AlertDto = z.object({
  /** Stable per alert source and entity (e.g. "post:<id>"), so a list can key and de-duplicate. */
  id: z.string().min(1),
  kind: AlertKind,
  /** e.g. "Post", "AgentTask", "PublishJob", "SocialAccount", "Budget". */
  entityType: z.string(),
  entityId: Id.nullable(),
  message: z.string(),
  clientId: Id.nullable(),
  campaignId: Id.nullable(),
  postId: Id.nullable(),
  /** The web route that resolves it (a brief thread, the calendar, a client's accounts tab). */
  href: z.string().nullable(),
  /** What resolves it from the alert itself (AlertAction); null when href is the way. */
  action: AlertAction.nullable(),
  createdAt: IsoDateTime,
});
export type AlertDto = z.infer<typeof AlertDto>;

/** GET /v1/dashboard/alerts — newest first. */
export const AlertListResponse = listResponse(AlertDto);
export type AlertListResponse = z.infer<typeof AlertListResponse>;

/* ─── Learnings ─────────────────────────────────────────────────────────────────────────────── */

/** A post a learning is based on, as the team reads it (milestone 7). */
export const LearningEvidenceDto = z.object({
  postId: Id,
  /** "p3": the post within its campaign. */
  ref: z.string(),
  /** Its hook, else its angle, else its ref. */
  title: z.string(),
  campaign: NamedRef,
  type: PostType,
  /** When it went live (its last platform out); null when it never did. */
  liveAt: IsoDateTime.nullable(),
  /** Its first published variant's live link; null for a test run or none. */
  liveUrl: z.string().nullable(),
  /** Every platform it went out on was a test run: its numbers are test numbers. */
  testOnly: z.boolean(),
  /** The post's score against its baseline, when scored. */
  score: z.number().nullable(),
});
export type LearningEvidenceDto = z.infer<typeof LearningEvidenceDto>;

export const LearningDto = z.object({
  id: Id,
  clientId: Id,
  reportId: Id.nullable(),
  /** The AnalystReport's week (client-local Monday); null for a learning without a report. */
  weekOf: IsoDate.nullable(),
  takeaway: z.string(),
  recommendation: z.string(),
  metric: LearningMetric,
  direction: LearningDirection,
  threshold: z.number().nullable(),
  /** What the Analyst said the lift was… */
  claimedLift: z.number(),
  /** …and what the evidence's scores show (recomputed in code). */
  computedLift: z.number(),
  confidence: Confidence,
  appliesTo: LearningAppliesTo,
  evidencePostIds: z.array(Id),
  /** The evidence posts that still exist, in evidencePostIds order. */
  evidence: z.array(LearningEvidenceDto),
  applied: z.boolean(),
  appliedAt: IsoDateTime.nullable(),
  appliedInCampaignId: Id.nullable(),
  /** The campaign the Strategist applied it in. */
  appliedInCampaign: NamedRef.nullable(),
  createdAt: IsoDateTime,
});
export type LearningDto = z.infer<typeof LearningDto>;

export const LEARNINGS_PAGE_DEFAULT = 20;
export const LEARNINGS_PAGE_MAX = 100;

/** GET /v1/dashboard/learnings — newest first, keyset-paginated by id. */
export const LearningListQuery = DashboardQuery.extend({
  cursor: Id.optional(),
  limit: z.coerce.number().int().min(1).max(LEARNINGS_PAGE_MAX).default(LEARNINGS_PAGE_DEFAULT),
});
export type LearningListQuery = z.infer<typeof LearningListQuery>;

export const LearningListResponse = z.object({
  items: z.array(LearningDto),
  /** Pass as `cursor` for the next page; null on the last one. */
  nextCursor: Id.nullable(),
});
export type LearningListResponse = z.infer<typeof LearningListResponse>;

/* ─── Growth ────────────────────────────────────────────────────────────────────────────────── */

/** Weeks of history the weekly score series covers. */
export const GROWTH_WEEKS = 12;

/**
 * One client-local week of scored variants. meanScore is on the score scale (SCORE_BASELINE = 1
 * is the account's ordinary post); meanEngagementRate and baselineRate are the raw rates behind
 * it, for a chart that plots engagement against the baseline in the same unit.
 */
export const WeeklyScoreDto = z.object({
  weekOf: IsoDate,
  /** Mean variant score; null for a week without scored variants. */
  meanScore: z.number().nullable(),
  meanEngagementRate: z.number().nullable(),
  /** Mean baseline rate the week's variants were scored against. */
  baseline: z.number().nullable(),
  /** Scored posts that week. */
  posts: z.int().nonnegative(),
});
export type WeeklyScoreDto = z.infer<typeof WeeklyScoreDto>;

export const HoursSavedTypeDto = z.object({
  type: PostType,
  posts: z.int().nonnegative(),
  hours: z.number().nonnegative(),
});
export type HoursSavedTypeDto = z.infer<typeof HoursSavedTypeDto>;

/** Current baseline per platform (the newest AccountBaseline), for context on the chart. */
export const GrowthBaselineDto = z.object({
  platform: Platform,
  engagementRate: z.number(),
  source: BaselineSource,
  computedAt: IsoDateTime,
});
export type GrowthBaselineDto = z.infer<typeof GrowthBaselineDto>;

/** GET /v1/dashboard/growth — the North Star tiles. */
export const GrowthDto = z.object({
  /** Median over campaigns of briefAt → the last post live; null until a campaign is fully live. */
  briefToLiveMedianHours: z.number().nullable(),
  /** Median over campaigns of briefAt → every post scheduled (approved and slotted). */
  briefToReadyMedianHours: z.number().nullable(),
  /** Campaigns each median is taken over. */
  campaignsLive: z.int().nonnegative(),
  campaignsReady: z.int().nonnegative(),
  /** Approved in round 1 with no human edit ÷ all approved posts; null before any approval. */
  approvalPassRate: z.number().min(0).max(1).nullable(),
  approvedPosts: z.int().nonnegative(),
  /** Oldest first, the last GROWTH_WEEKS client-local weeks. */
  weeklyScores: z.array(WeeklyScoreDto),
  baselines: z.array(GrowthBaselineDto),
  /** Σ MANUAL_MINUTES over live and scored posts minus review time; always an estimate. */
  hoursSaved: z.object({
    value: z.number().nonnegative(),
    isEstimate: z.literal(true),
    perType: z.array(HoursSavedTypeDto),
  }),
});
export type GrowthDto = z.infer<typeof GrowthDto>;

/* ─── Analyze now ───────────────────────────────────────────────────────────────────────────── */

/** POST /v1/clients/:id/analyze. weekOf defaults to the week the Analyst would pick on Monday. */
export const AnalyzeClientBody = z.object({
  weekOf: IsoDate.optional(),
});
export type AnalyzeClientBody = z.infer<typeof AnalyzeClientBody>;

/**
 * analyzed: the report was written; skipped: nothing to analyse yet (reason says why, e.g. fewer
 * than ANALYST_LIMITS.minScoredPosts scored posts); queued: handed to the agents queue.
 */
export const AnalyzeStatus = z.enum(["analyzed", "skipped", "queued"]);
export type AnalyzeStatus = z.infer<typeof AnalyzeStatus>;

export const AnalyzeClientResponse = z.object({
  clientId: Id,
  weekOf: IsoDate,
  status: AnalyzeStatus,
  reportId: Id.nullable(),
  learningIds: z.array(Id),
  reason: z.string().nullable(),
});
export type AnalyzeClientResponse = z.infer<typeof AnalyzeClientResponse>;
