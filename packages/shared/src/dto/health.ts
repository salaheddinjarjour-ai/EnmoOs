import { z } from "zod";
import { AlertKind } from "../events";
import { Id, IsoDateTime } from "./common";
import { AlertAction } from "./dashboard";

/*
 * The health list (Fixer phase 0, no AI): everything that is stopped or wrong, each item labelled
 * with the kind of cause, and for a stopped step whether pressing Retry can work.
 *   GET  /v1/system/health                 dashboard.read      work items for every role; settings
 *                                                              with integrations.read, the server's
 *                                                              own faults with audit.read
 *   POST /v1/system/health/acknowledge     tasks.resolveEscalation  set an item aside
 *   POST /v1/system/health/unacknowledge   tasks.resolveEscalation  bring it back
 *   GET  /v1/system/overview               integrations.read   the build, when it started, settings
 *   GET  /v1/system/queues                 audit.read          the work queues and timed jobs
 *   GET  /v1/system/events                 audit.read          starts, server errors, failed jobs
 */

/**
 * The kind of cause, which decides who can do something about it:
 *   work     stuck or broken work: something inside the app (Retry, an approval, an edit) moves it;
 *   setting  a server setting or a connected account: a person changes it outside the work;
 *   code     a fault in the code: it needs a release;
 *   unknown  no playbook knows this failure yet.
 */
export const HealthCause = z.enum(["work", "setting", "code", "unknown"]);
export type HealthCause = z.infer<typeof HealthCause>;

/** Whether pressing Retry on a stopped step can work, as far as the records say. */
export const RetryVerdict = z.enum(["should_pass", "may_pass", "unlikely", "cannot"]);
export type RetryVerdict = z.infer<typeof RetryVerdict>;

export const HealthSource = z.enum(["alert", "work", "setting", "system"]);
export type HealthSource = z.infer<typeof HealthSource>;

export const HealthAcknowledged = z.object({
  /** The person's name; null when their account is gone. */
  by: z.string().nullable(),
  at: IsoDateTime,
});
export type HealthAcknowledged = z.infer<typeof HealthAcknowledged>;

export const HealthItemDto = z.object({
  /** Stable per source and entity ("agent-task:<id>", "setting:video-model"). */
  id: z.string().min(1),
  /**
   * Changes when the item fails anew (a new stop of the same step, a setting that changed), so an
   * acknowledgement holds only for the state it was made on.
   */
  fingerprint: z.string().min(1),
  cause: HealthCause,
  /** alert: an open alert; work: stuck work nothing alerts on; setting; system: the server's own. */
  source: HealthSource,
  /** The alert's kind when the item is an open alert. */
  kind: AlertKind.nullable(),
  /** What is wrong, in one plain sentence. */
  title: z.string(),
  /** The playbook's words: what it means and what moves it. Null when no playbook knows it. */
  explanation: z.string().nullable(),
  /** The playbook that matched, for a fault report. */
  playbook: z.string().nullable(),
  /** For a stopped step: whether Retry can work. Null when Retry isn't what resolves the item. */
  retry: RetryVerdict.nullable(),
  /** What Retry costs or repeats, when that is worth knowing first. */
  retryNote: z.string().nullable(),
  /** The server setting to change, by name (never its value). */
  setting: z.string().nullable(),
  entityType: z.string(),
  entityId: Id.nullable(),
  clientId: Id.nullable(),
  campaignId: Id.nullable(),
  postId: Id.nullable(),
  /** The web route where it is dealt with. */
  href: z.string().nullable(),
  action: AlertAction.nullable(),
  acknowledged: HealthAcknowledged.nullable(),
  createdAt: IsoDateTime,
});
export type HealthItemDto = z.infer<typeof HealthItemDto>;

/** One client, one campaign, or (with neither) everything the caller's role may see. */
export const HealthQuery = z.object({
  clientId: Id.optional(),
  campaignId: Id.optional(),
});
export type HealthQuery = z.infer<typeof HealthQuery>;

/** Open items first (newest first), then the acknowledged ones. */
export const HealthListResponse = z.object({ items: z.array(HealthItemDto) });
export type HealthListResponse = z.infer<typeof HealthListResponse>;

export const HealthAcknowledgeBody = z.object({
  id: z.string().min(1).max(200),
  /** The fingerprint the person saw; a stale one is refused, the item having changed since. */
  fingerprint: z.string().min(1).max(200),
});
export type HealthAcknowledgeBody = z.infer<typeof HealthAcknowledgeBody>;

export const HealthUnacknowledgeBody = z.object({ id: z.string().min(1).max(200) });
export type HealthUnacknowledgeBody = z.infer<typeof HealthUnacknowledgeBody>;

/* ─── the build ─────────────────────────────────────────────────────────────────────────────── */

/** build.json, written when the uploads are packaged (scripts/hostinger-package.mjs). */
export const BuildInfo = z.object({
  /** "<short commit>" or "<short commit>-dirty", then the packaging time: what Developer shows. */
  id: z.string().min(1).max(80),
  commit: z.string().min(1).max(64),
  branch: z.string().max(200).nullable(),
  /** Packaged from a working tree with uncommitted changes. */
  dirty: z.boolean(),
  builtAt: IsoDateTime,
});
export type BuildInfo = z.infer<typeof BuildInfo>;

/* ─── settings ──────────────────────────────────────────────────────────────────────────────── */

/**
 * set: given in the server's settings; default: not given, so the built-in default applies;
 * stand_in: what applies is a stand-in for the real thing (test agents, placeholder pictures).
 */
export const SettingState = z.enum(["set", "default", "stand_in"]);
export type SettingState = z.infer<typeof SettingState>;

export const SettingRowDto = z.object({
  /** The environment variable's name. */
  name: z.string(),
  group: z.string(),
  state: SettingState,
  /**
   * What applies, for the settings that are safe to show (model names, modes, limits). Null for
   * everything else: keys, addresses and ids show only whether they are set.
   */
  value: z.string().nullable(),
  /** What a stand-in or a missing value means for the work. */
  note: z.string().nullable(),
});
export type SettingRowDto = z.infer<typeof SettingRowDto>;

/** GET /v1/system/overview */
export const SystemOverviewDto = z.object({
  /** Null on a server that was not packaged (a developer's machine). */
  build: BuildInfo.nullable(),
  /** When this process started. */
  startedAt: IsoDateTime,
  node: z.string(),
  settings: z.array(SettingRowDto),
});
export type SystemOverviewDto = z.infer<typeof SystemOverviewDto>;

/* ─── queues ────────────────────────────────────────────────────────────────────────────────── */

export const QueueFailedJobDto = z.object({
  id: z.string(),
  name: z.string(),
  /** Why its last attempt failed, scrubbed of anything that looks like a key or an address. */
  reason: z.string(),
  attempts: z.int().nonnegative(),
  failedAt: IsoDateTime.nullable(),
});
export type QueueFailedJobDto = z.infer<typeof QueueFailedJobDto>;

export const QueueDto = z.object({
  name: z.string(),
  counts: z.object({
    waiting: z.int().nonnegative(),
    active: z.int().nonnegative(),
    delayed: z.int().nonnegative(),
    failed: z.int().nonnegative(),
  }),
  /**
   * The newest jobs that failed for good, for the agents and media queues. Always empty for ops:
   * publishing and the timed jobs are counted, never read.
   */
  failed: z.array(QueueFailedJobDto),
});
export type QueueDto = z.infer<typeof QueueDto>;

export const SchedulerDto = z.object({
  name: z.string(),
  /** False when Redis has lost it; the worker puts it back within a few minutes. */
  registered: z.boolean(),
  next: IsoDateTime.nullable(),
});
export type SchedulerDto = z.infer<typeof SchedulerDto>;

/** GET /v1/system/queues */
export const QueueReportDto = z.object({
  queues: z.array(QueueDto),
  schedulers: z.array(SchedulerDto),
});
export type QueueReportDto = z.infer<typeof QueueReportDto>;

/* ─── events ────────────────────────────────────────────────────────────────────────────────── */

export const SYSTEM_EVENT_KINDS = [
  "api.started",
  "boot.failed",
  "ffmpeg.selftest",
  "http.error",
  "job.failed",
  "manager.requeued",
  "schedulers.restored",
] as const;
export const SystemEventKind = z.enum(SYSTEM_EVENT_KINDS);
export type SystemEventKind = z.infer<typeof SystemEventKind>;

export const SystemEventLevel = z.enum(["info", "warn", "error"]);
export type SystemEventLevel = z.infer<typeof SystemEventLevel>;

export const SystemEventDto = z.object({
  id: Id,
  kind: z.string(),
  level: SystemEventLevel,
  message: z.string(),
  data: z.unknown().nullable(),
  build: z.string().nullable(),
  createdAt: IsoDateTime,
});
export type SystemEventDto = z.infer<typeof SystemEventDto>;

export const SystemEventListQuery = z.object({
  kind: SystemEventKind.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type SystemEventListQuery = z.infer<typeof SystemEventListQuery>;

/** GET /v1/system/events — newest first. */
export const SystemEventListResponse = z.object({ items: z.array(SystemEventDto) });
export type SystemEventListResponse = z.infer<typeof SystemEventListResponse>;
