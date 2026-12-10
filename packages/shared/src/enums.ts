import { z } from "zod";

/*
 * Every Prisma enum (packages/db/prisma/schema.prisma) is mirrored here, value for value.
 * packages/db/test/enums.test.ts fails the build if the two ever drift apart.
 */

export const Role = z.enum(["ADMIN", "MANAGER", "EDITOR"]);
export type Role = z.infer<typeof Role>;

/**
 * Which client projects an Editor sees: ALL of them, or only their own (CHOSEN): the ones they
 * started and the ones an admin gave them. Admins and managers see every one whatever this says.
 */
export const ClientAccess = z.enum(["ALL", "CHOSEN"]);
export type ClientAccess = z.infer<typeof ClientAccess>;

/** Whether a person sees every client project. */
export function seesEveryClient(person: { role: Role; clientAccess: ClientAccess }): boolean {
  return person.role !== "EDITOR" || person.clientAccess === "ALL";
}

export const Platform = z.enum(["INSTAGRAM", "FACEBOOK", "TIKTOK"]);
export type Platform = z.infer<typeof Platform>;

export const PostType = z.enum(["REEL", "TIKTOK", "CAROUSEL", "STATIC", "STORY"]);
export type PostType = z.infer<typeof PostType>;

export const PostStatus = z.enum([
  "IDEA",
  "DRAFTING",
  "VISUALIZING",
  "ADAPTING",
  "QA",
  "PENDING_APPROVAL",
  "CHANGES_REQUESTED",
  "APPROVED",
  "SCHEDULED",
  "PUBLISHING",
  "LIVE",
  "SCORED",
  "FAILED",
]);
export type PostStatus = z.infer<typeof PostStatus>;

export const VariantFormat = z.enum(["VERTICAL_9_16", "PORTRAIT_4_5", "SQUARE_1_1"]);
export type VariantFormat = z.infer<typeof VariantFormat>;

export const AgentName = z.enum([
  "MANAGER",
  "STRATEGIST",
  "COPYWRITER",
  "VISUAL_DIRECTOR",
  "ADAPTER",
  "ANALYST",
  "PUBLISHER",
  /** Phase 2: drafts the advisory media plan; never writes to an ad account. */
  "MEDIA_BUYER",
]);
export type AgentName = z.infer<typeof AgentName>;

export const CampaignStatus = z.enum([
  "BRIEFING",
  "PLANNING",
  "PRODUCING",
  "ACTIVE",
  "COMPLETED",
  "ARCHIVED",
]);
export type CampaignStatus = z.infer<typeof CampaignStatus>;

export const TaskGraphStatus = z.enum([
  "PROPOSED",
  "APPROVED",
  "REJECTED",
  "SUPERSEDED",
  "COMPLETED",
]);
export type TaskGraphStatus = z.infer<typeof TaskGraphStatus>;

export const TaskStatus = z.enum([
  "PENDING",
  "QUEUED",
  "RUNNING",
  "WAITING",
  "SUCCEEDED",
  "ESCALATED",
  "FAILED",
  "BLOCKED_BUDGET",
  "CANCELLED",
]);
export type TaskStatus = z.infer<typeof TaskStatus>;

export const RunOutcome = z.enum(["OK", "INVALID_OUTPUT", "REFUSED", "TRUNCATED", "API_ERROR"]);
export type RunOutcome = z.infer<typeof RunOutcome>;

export const AssetKind = z.enum(["IMAGE", "VIDEO"]);
export type AssetKind = z.infer<typeof AssetKind>;

/** STANDALONE: a picture made in a conversation, belonging to no post. */
export const AssetRole = z.enum(["SHOT", "MASTER", "VARIANT_FRAME", "STANDALONE"]);
export type AssetRole = z.infer<typeof AssetRole>;

export const AssetStatus = z.enum(["QUEUED", "RENDERING", "READY", "FAILED", "REJECTED"]);
export type AssetStatus = z.infer<typeof AssetStatus>;

export const ApprovalStatus = z.enum(["PENDING", "APPROVED", "CHANGES_REQUESTED", "CANCELLED"]);
export type ApprovalStatus = z.infer<typeof ApprovalStatus>;

export const Decision = z.enum(["APPROVE", "REQUEST_CHANGES"]);
export type Decision = z.infer<typeof Decision>;

export const FeedbackTarget = z.enum(["COPY", "VISUAL", "BOTH"]);
export type FeedbackTarget = z.infer<typeof FeedbackTarget>;

export const PublishStatus = z.enum([
  "SCHEDULED",
  "QUEUED",
  "PUBLISHING",
  "PUBLISHED",
  "FAILED",
  "CANCELLED",
]);
export type PublishStatus = z.infer<typeof PublishStatus>;

export const MessageRole = z.enum(["USER", "AGENT", "SYSTEM"]);
export type MessageRole = z.infer<typeof MessageRole>;

export const MessageKind = z.enum([
  "TEXT",
  "CLARIFY",
  "BRIEF",
  "PLAN",
  "PROGRESS",
  "POST_CARD",
  "ESCALATION",
  /** A picture made in a quick conversation. */
  "IMAGE",
  /** The Manager asking whether the person wants one image or a campaign. */
  "INTENT",
  /** A quick conversation handing over to the campaign conversation it started. */
  "MOVED",
  /** An answer about the client, with the parts of the profile it rests on. */
  "ANSWER",
]);
export type MessageKind = z.infer<typeof MessageKind>;

/** CAMPAIGN: a campaign's chat. QUICK: one picture or a question, with no campaign. */
export const ThreadKind = z.enum(["CAMPAIGN", "QUICK"]);
export type ThreadKind = z.infer<typeof ThreadKind>;

/** What ENMO can do with a file brought in from Design: use it as an asset, or keep it as a file. */
export const DesignArtifactKind = z.enum(["IMAGE", "VIDEO", "FILE"]);
export type DesignArtifactKind = z.infer<typeof DesignArtifactKind>;

export const DesignArtifactStatus = z.enum([
  "IMPORTING",
  "STAGED",
  "APPLIED",
  "DISCARDED",
  "FAILED",
]);
export type DesignArtifactStatus = z.infer<typeof DesignArtifactStatus>;

/** A suggested publishing time: waiting for a person, approved, or set aside for a newer one. */
export const ScheduleProposalStatus = z.enum(["PROPOSED", "APPROVED", "SUPERSEDED"]);
export type ScheduleProposalStatus = z.infer<typeof ScheduleProposalStatus>;

export const AccountStatus = z.enum(["ACTIVE", "EXPIRED", "REVOKED", "ERROR"]);
export type AccountStatus = z.infer<typeof AccountStatus>;

export const Confidence = z.enum(["LOW", "MEDIUM", "HIGH"]);
export type Confidence = z.infer<typeof Confidence>;

/* Phase 2 (docs/PHASE_2_PLAN.md) */

export const UploadKind = z.enum(["FOOTAGE", "VOICE_NOTE", "BRAND_FILE", "REFERENCE"]);
export type UploadKind = z.infer<typeof UploadKind>;

export const UploadStatus = z.enum(["UPLOADING", "READY", "FAILED"]);
export type UploadStatus = z.infer<typeof UploadStatus>;

export const TranscriptStatus = z.enum(["QUEUED", "RUNNING", "READY", "FAILED"]);
export type TranscriptStatus = z.infer<typeof TranscriptStatus>;

export const ClipStatus = z.enum([
  "PROPOSED",
  "SELECTED",
  "RENDERING",
  "READY",
  "FAILED",
  "DISMISSED",
]);
export type ClipStatus = z.infer<typeof ClipStatus>;

export const BrainstormKind = z.enum(["LINK", "NOTE", "IMAGE", "VOICE"]);
export type BrainstormKind = z.infer<typeof BrainstormKind>;

export const TeamTaskStatus = z.enum(["TODO", "IN_PROGRESS", "WAITING", "DONE"]);
export type TeamTaskStatus = z.infer<typeof TeamTaskStatus>;

export const TeamTaskPriority = z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]);
export type TeamTaskPriority = z.infer<typeof TeamTaskPriority>;

export const ProjectTrack = z.enum(["SYSTEM", "MONTHLY"]);
export type ProjectTrack = z.infer<typeof ProjectTrack>;

export const ProjectStatus = z.enum([
  "RUNNING",
  "WAITING_START",
  "WAITING_CLIENT",
  "PAUSED",
  "DONE",
]);
export type ProjectStatus = z.infer<typeof ProjectStatus>;

export const ProjectHealth = z.enum(["GOOD", "ATTENTION", "AT_RISK"]);
export type ProjectHealth = z.infer<typeof ProjectHealth>;

export const SkillSource = z.enum(["ONBOARDING", "MANUAL", "ANALYST", "BRAND_KIT"]);
export type SkillSource = z.infer<typeof SkillSource>;

export const BrandKitStatus = z.enum([
  "QUEUED",
  "RUNNING",
  "READY",
  "FAILED",
  "APPLIED",
  "DISMISSED",
]);
export type BrandKitStatus = z.infer<typeof BrandKitStatus>;

export const OnboardingStatus = z.enum([
  "QUEUED",
  "RUNNING",
  "READY",
  "FAILED",
  "ACCEPTED",
  "DISMISSED",
]);
export type OnboardingStatus = z.infer<typeof OnboardingStatus>;

export const ShareKind = z.enum(["APPROVAL", "REPORT", "CONTRACT"]);
export type ShareKind = z.infer<typeof ShareKind>;

export const ClientDecision = z.enum(["APPROVED", "CHANGES_REQUESTED"]);
export type ClientDecision = z.infer<typeof ClientDecision>;

export const ReportStatus = z.enum(["DRAFT", "READY", "SENT"]);
export type ReportStatus = z.infer<typeof ReportStatus>;

export const ContractStatus = z.enum(["DRAFT", "SENT", "ACCEPTED", "DECLINED", "VOID"]);
export type ContractStatus = z.infer<typeof ContractStatus>;

export const MediaPlanStatus = z.enum(["DRAFTING", "PROPOSED", "APPROVED", "SUPERSEDED", "FAILED"]);
export type MediaPlanStatus = z.infer<typeof MediaPlanStatus>;

/** Name → schema for every Prisma-mirrored enum; the db drift test iterates this. */
export const PRISMA_ENUMS = {
  Role,
  ClientAccess,
  Platform,
  PostType,
  PostStatus,
  VariantFormat,
  AgentName,
  CampaignStatus,
  TaskGraphStatus,
  TaskStatus,
  RunOutcome,
  AssetKind,
  AssetRole,
  AssetStatus,
  ApprovalStatus,
  Decision,
  FeedbackTarget,
  PublishStatus,
  MessageRole,
  MessageKind,
  ThreadKind,
  DesignArtifactKind,
  DesignArtifactStatus,
  ScheduleProposalStatus,
  AccountStatus,
  Confidence,
  UploadKind,
  UploadStatus,
  TranscriptStatus,
  ClipStatus,
  BrainstormKind,
  SkillSource,
  BrandKitStatus,
  ShareKind,
  ClientDecision,
  ReportStatus,
  ContractStatus,
  MediaPlanStatus,
  OnboardingStatus,
  TeamTaskStatus,
  TeamTaskPriority,
  ProjectTrack,
  ProjectStatus,
  ProjectHealth,
} as const;

/* App-level enums with no Prisma counterpart (stored as plain strings or only used in config). */

/** Per-post pipeline actions; `PIPELINE_ACTIONS` enables a subset per phase. */
export const PipelineAction = z.enum(["strategy", "write", "direct", "adapt", "qa"]);
export type PipelineAction = z.infer<typeof PipelineAction>;

export const ROLE_LABEL: Readonly<Record<Role, string>> = {
  ADMIN: "Admin",
  MANAGER: "Manager",
  EDITOR: "Editor",
};

export const PLATFORM_LABEL: Readonly<Record<Platform, string>> = {
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  TIKTOK: "TikTok",
};

export const AGENT_LABEL: Readonly<Record<AgentName, string>> = {
  MANAGER: "Manager",
  STRATEGIST: "Strategist",
  COPYWRITER: "Copywriter",
  VISUAL_DIRECTOR: "Visual Director",
  ADAPTER: "Adapter",
  ANALYST: "Analyst",
  PUBLISHER: "Publisher",
  MEDIA_BUYER: "Media Buyer",
};
