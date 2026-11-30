import { z } from "zod";
import {
  AgentName,
  ApprovalStatus,
  AssetStatus,
  Platform,
  PostStatus,
  PublishStatus,
  RunOutcome,
} from "./enums";
import { KanbanColumn, StatusPill } from "./status";
import { BudgetDto } from "./dto/budget";
import { Id, IsoDateTime } from "./dto/common";
import { ChatMessageDto } from "./dto/thread";

/*
 * Realtime events (DESIGN §D). The worker/API inserts a RealtimeEvent row, then PUBLISHes
 * {id, channel, type, payload} on realtimeRedisChannel(BULLMQ_PREFIX); the API hub fans it out as
 * SSE frames (`id:` row id, `event:` type, `data:` JSON payload).
 */

export const GLOBAL_CHANNEL = "global";

/**
 * The Redis pub/sub channel of one deployment: `<BULLMQ_PREFIX>:rt`, "enmo:rt" by default. Envelope
 * ids are RealtimeEvent rows of one database, so environments (or test runs) sharing a Redis must
 * never receive each other's envelopes; the prefix already tells them apart.
 */
export function realtimeRedisChannel(prefix: string): string {
  return `${prefix}:rt`;
}

/** SSE timing and replay limits shared by the hub, the client and the tests. */
export const SSE_RETRY_MS = 3000;
export const SSE_HEARTBEAT_MS = 15_000;
/** Replaying more missed events than this sends `resync` instead. */
export const SSE_REPLAY_LIMIT = 500;

export type ThreadChannel = `thread:${string}`;
export type RealtimeChannel = typeof GLOBAL_CHANNEL | ThreadChannel;

export function threadChannel(threadId: string): ThreadChannel {
  return `thread:${threadId}`;
}

/** The thread id of a `thread:<id>` channel, or null. */
export function threadIdOfChannel(channel: string): string | null {
  return channel.startsWith("thread:") && channel.length > 7 ? channel.slice(7) : null;
}

export function isRealtimeChannel(channel: string): channel is RealtimeChannel {
  return channel === GLOBAL_CHANNEL || threadIdOfChannel(channel) !== null;
}

/* ─── payloads ───────────────────────────────────────────────────────────────────────────────── */

export const MessageEventPayload = z.object({
  threadId: Id,
  message: ChatMessageDto,
});
export type MessageEventPayload = z.infer<typeof MessageEventPayload>;

export const AgentState = z.enum(["queued", "running", "done", "waiting", "escalated"]);
export type AgentState = z.infer<typeof AgentState>;

export const AgentStatusPayload = z.object({
  campaignId: Id,
  taskId: Id,
  agent: AgentName,
  postRef: z.string().nullable(),
  state: AgentState,
  /** formatProgress() for the whole graph after this transition. */
  line: z.string(),
});
export type AgentStatusPayload = z.infer<typeof AgentStatusPayload>;

export const PlanProposedPayload = z.object({
  campaignId: Id,
  threadId: Id,
  graphId: Id,
  version: z.int().positive(),
});
export type PlanProposedPayload = z.infer<typeof PlanProposedPayload>;

export const PostUpdatedPayload = z.object({
  postId: Id,
  campaignId: Id,
  clientId: Id,
  status: PostStatus,
  column: KanbanColumn,
  pill: StatusPill,
  needsAttention: z.boolean(),
});
export type PostUpdatedPayload = z.infer<typeof PostUpdatedPayload>;

export const AssetUpdatedPayload = z.object({
  assetId: Id,
  clientId: Id,
  campaignId: Id.nullable(),
  postId: Id.nullable(),
  status: AssetStatus,
  version: z.int().positive(),
  isCurrent: z.boolean(),
});
export type AssetUpdatedPayload = z.infer<typeof AssetUpdatedPayload>;

export const ApprovalCreatedPayload = z.object({
  requestId: Id,
  postId: Id,
  campaignId: Id,
  clientId: Id,
  round: z.int().positive(),
});
export type ApprovalCreatedPayload = z.infer<typeof ApprovalCreatedPayload>;

export const ApprovalResolvedPayload = ApprovalCreatedPayload.extend({
  status: ApprovalStatus,
});
export type ApprovalResolvedPayload = z.infer<typeof ApprovalResolvedPayload>;

export const PublishUpdatedPayload = z.object({
  jobId: Id,
  variantId: Id,
  postId: Id,
  platform: Platform,
  status: PublishStatus,
  scheduledFor: IsoDateTime,
  liveUrl: z.string().nullable(),
});
export type PublishUpdatedPayload = z.infer<typeof PublishUpdatedPayload>;

/**
 * `held`: a post taken off the schedule by the publish guard or the client's answer (its jobs
 * CANCELLED with a lifecycle reason) until it is approved and scheduled again. `underperforming`
 * and `outperforming` are the monitor's (Phase 2, unit E): a post far off its baseline.
 */
export const AlertKind = z.enum([
  "stuck",
  "failed",
  "escalated",
  "held",
  "budget",
  "token_expiring",
  "underperforming",
  "outperforming",
]);
export type AlertKind = z.infer<typeof AlertKind>;

export const AlertPayload = z.object({
  kind: AlertKind,
  /** e.g. "AgentTask", "Post", "SocialAccount". */
  entityType: z.string(),
  entityId: Id.nullable(),
  message: z.string(),
  clientId: Id.nullable(),
  campaignId: Id.nullable(),
});
export type AlertPayload = z.infer<typeof AlertPayload>;

/**
 * An alert that resolved itself (a metrics read that finally succeeded, a week whose analysis
 * finished): the entity its `alert` named. Live alerts about it are dropped and the open alerts
 * list refetched, so a resolved alert never lingers or comes back as a live row.
 */
export const AlertResolvedPayload = z.object({
  entityType: z.string(),
  entityId: Id,
  clientId: Id.nullable(),
});
export type AlertResolvedPayload = z.infer<typeof AlertResolvedPayload>;

/**
 * Variant scores moved without their post changing status (a 72h score, a 168h re-score, the
 * weekly re-score against refreshed baselines): the Command Center's score series reads them. A
 * re-score pass sends one for all its variants, rather than a post.updated per variant.
 */
export const ScoresUpdatedPayload = z.object({
  clientId: Id,
  variants: z.int().positive(),
});
export type ScoresUpdatedPayload = z.infer<typeof ScoresUpdatedPayload>;

export const LearningCreatedPayload = z.object({
  learningId: Id,
  clientId: Id,
  takeaway: z.string(),
});
export type LearningCreatedPayload = z.infer<typeof LearningCreatedPayload>;

/** The Phase 2 things a screen may be showing (docs/PHASE_2_PLAN.md). */
export const Phase2Entity = z.enum([
  "upload",
  "clip",
  "brainstorm",
  "clientProfile",
  "shareLink",
  "clientReview",
  "report",
  "contract",
  "mediaPlan",
  "teamTask",
  // Projects: what ENMO is doing for a client, stage by stage.
  "project",
  // A suggested publishing time (milestone 7): the publishing plan and the calendar refetch.
  "scheduleProposal",
]);
export type Phase2Entity = z.infer<typeof Phase2Entity>;

/**
 * One of a client's Phase 2 entities changed (an upload finished, a transcript landed, a client
 * answered a review link, a report was built). The web refetches every query under that entity's
 * root key, so a feature never needs an event type of its own.
 */
export const EntityUpdatedPayload = z.object({
  entity: Phase2Entity,
  id: Id,
  clientId: Id.nullable(),
  campaignId: Id.nullable(),
});
export type EntityUpdatedPayload = z.infer<typeof EntityUpdatedPayload>;

export const ResyncPayload = z.object({
  reason: z.string(),
});
export type ResyncPayload = z.infer<typeof ResyncPayload>;

/** Where one agent.stream frame sits in its attempt. */
export const AgentStreamPhase = z.enum(["start", "delta", "end"]);
export type AgentStreamPhase = z.infer<typeof AgentStreamPhase>;

/**
 * What an agent is thinking and writing, live (the activity drawer). One stream is one runAgent
 * call; each contract attempt inside it starts at `start`, sends `delta` frames whose `thinking`
 * and `text` are appended to what came before (in `seq` order, per stream), and ends with `end`
 * and the attempt's outcome. Ephemeral: never stored or replayed, so a page that joins late reads
 * the text so far from GET /v1/campaigns/:id/agent-streams, and a finished attempt from its
 * AgentRun (matched by streamId and attempt).
 */
export const AgentStreamPayload = z.object({
  campaignId: Id,
  taskId: Id.nullable(),
  agent: AgentName,
  action: z.string(),
  postRef: z.string().nullable(),
  streamId: z.string().min(1).max(64),
  attempt: z.int().positive(),
  /** Per stream, from 0; a gap means a frame was missed. */
  seq: z.int().nonnegative(),
  phase: AgentStreamPhase,
  /** Appended to the attempt's thinking. */
  thinking: z.string(),
  /** Appended to the attempt's reply (the JSON the agent writes). */
  text: z.string(),
  /** Set on `end`. */
  outcome: RunOutcome.nullable(),
});
export type AgentStreamPayload = z.infer<typeof AgentStreamPayload>;

/** Payload schema per event type. */
export const REALTIME_PAYLOADS = {
  "message.created": MessageEventPayload,
  "message.updated": MessageEventPayload,
  "agent.status": AgentStatusPayload,
  "plan.proposed": PlanProposedPayload,
  "post.updated": PostUpdatedPayload,
  "asset.updated": AssetUpdatedPayload,
  "approval.created": ApprovalCreatedPayload,
  "approval.resolved": ApprovalResolvedPayload,
  "publish.updated": PublishUpdatedPayload,
  alert: AlertPayload,
  "alert.resolved": AlertResolvedPayload,
  "scores.updated": ScoresUpdatedPayload,
  "learning.created": LearningCreatedPayload,
  "budget.updated": BudgetDto,
  "entity.updated": EntityUpdatedPayload,
  resync: ResyncPayload,
  "agent.stream": AgentStreamPayload,
} as const;

export type RealtimeEventType = keyof typeof REALTIME_PAYLOADS;
export type RealtimePayload<T extends RealtimeEventType> = z.infer<(typeof REALTIME_PAYLOADS)[T]>;

export const RealtimeEventType = z.enum(
  Object.keys(REALTIME_PAYLOADS) as [RealtimeEventType, ...RealtimeEventType[]],
);

/**
 * Thread-scoped types go to `thread:<id>`; everything else to `global`. The SSE endpoint always
 * subscribes to global, plus the thread when the page names one.
 */
export const REALTIME_EVENT_SCOPE: Readonly<Record<RealtimeEventType, "thread" | "global">> = {
  "message.created": "thread",
  "message.updated": "thread",
  "agent.status": "thread",
  "plan.proposed": "thread",
  "post.updated": "global",
  "asset.updated": "global",
  "approval.created": "global",
  "approval.resolved": "global",
  "publish.updated": "global",
  alert: "global",
  "alert.resolved": "global",
  "scores.updated": "global",
  "learning.created": "global",
  "budget.updated": "global",
  "entity.updated": "global",
  resync: "global",
  "agent.stream": "thread",
};

/**
 * Types that are published live only: no RealtimeEvent row, no event id, never replayed. They are
 * high-frequency and their state is readable elsewhere (agent.stream: the live buffers and AgentRun).
 */
export type EphemeralEventType = "agent.stream";
export const EPHEMERAL_EVENT_TYPES: ReadonlySet<RealtimeEventType> = new Set<EphemeralEventType>([
  "agent.stream",
]);

export function isEphemeralEventType(type: string): type is EphemeralEventType {
  return EPHEMERAL_EVENT_TYPES.has(type as RealtimeEventType);
}

function eventSchema<T extends RealtimeEventType, P extends z.ZodType>(type: T, payload: P) {
  return z.object({ type: z.literal(type), payload });
}

/** `{type, payload}`, discriminated on type. */
export const RealtimeEvent = z.discriminatedUnion("type", [
  eventSchema("message.created", MessageEventPayload),
  eventSchema("message.updated", MessageEventPayload),
  eventSchema("agent.status", AgentStatusPayload),
  eventSchema("plan.proposed", PlanProposedPayload),
  eventSchema("post.updated", PostUpdatedPayload),
  eventSchema("asset.updated", AssetUpdatedPayload),
  eventSchema("approval.created", ApprovalCreatedPayload),
  eventSchema("approval.resolved", ApprovalResolvedPayload),
  eventSchema("publish.updated", PublishUpdatedPayload),
  eventSchema("alert", AlertPayload),
  eventSchema("alert.resolved", AlertResolvedPayload),
  eventSchema("scores.updated", ScoresUpdatedPayload),
  eventSchema("learning.created", LearningCreatedPayload),
  eventSchema("budget.updated", BudgetDto),
  eventSchema("entity.updated", EntityUpdatedPayload),
  eventSchema("resync", ResyncPayload),
  eventSchema("agent.stream", AgentStreamPayload),
]);
export type RealtimeEvent = z.infer<typeof RealtimeEvent>;

/**
 * What travels over Redis and is replayed from the RealtimeEvent table (id = row id as a string;
 * "" for an ephemeral type, which has no row).
 */
export type RealtimeEnvelope = RealtimeEvent & { id: string; channel: string };

/** Validates an SSE frame (`event:` type + parsed `data:`) into a typed event. */
export function parseRealtimeEvent(type: string, payload: unknown) {
  return RealtimeEvent.safeParse({ type, payload });
}

/**
 * One SSE frame. JSON.stringify never emits a raw newline, so `data:` stays one line. An ephemeral
 * event (id "") has no `id:` line, so the browser's Last-Event-ID stays on the last stored event.
 */
export function formatSseFrame(event: { id: string; type: string; payload: unknown }): string {
  const id = event.id ? `id: ${event.id}\n` : "";
  return `${id}event: ${event.type}\ndata: ${JSON.stringify(event.payload)}\n\n`;
}
