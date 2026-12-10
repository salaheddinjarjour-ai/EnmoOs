import { createHash } from "node:crypto";
import {
  getAgentDefinition,
  promptVersionOf,
  skillsFingerprint,
  withSkills,
  type AgentDefinition,
  type AgentKey,
} from "@enmo/agents";
import {
  AUDIT_ACTIONS,
  can,
  EscalationPayload,
  Issue,
  type AlertDto,
  type HealthAcknowledgeBody,
  type HealthCause,
  type HealthItemDto,
  type HealthListResponse,
  type HealthQuery,
  type HealthSource,
  type PostStatus,
  type SystemOverviewDto,
} from "@enmo/shared";
import { z } from "zod";
import { describeSettings, settingFindings } from "../../config-report";
import type { Deps } from "../../deps";
import { DAY_MS, MINUTE_MS } from "../../lib/clock";
import { conflict, forbidden, notFound } from "../../lib/errors";
import type { ServiceUser } from "../actor";
import { recordAudit } from "../audit";
import { listAlerts } from "../dashboard/alerts";
import { viewerOf, type Viewer } from "../client-access";
import { postInFlightScope } from "../dashboard/scope";
import { skillsForRun } from "../team-skills";
import { describeBuild } from "./build";
import { diagnoseStop, type Diagnosis, type StepNow, type StopRun } from "./playbooks";
import { FLOOD_LIMIT } from "./system-events";

/*
 * The health list (Fixer phase 0, no AI): everything that is stopped or wrong, in plain words,
 * each item labelled with the kind of cause, and for a stopped step whether Retry can work.
 *
 * It extends the open alerts (services/dashboard/alerts.ts) and is not a second finder: every
 * alert about work is an item here, with a playbook's words added where one knows the failure.
 * To those it adds what no alert raises:
 *   - a post in production that no step is working on, waiting for or stopped at;
 *   - settings that keep the server from producing real work (config-report.ts);
 *   - the server's own faults: starts that failed, jobs that failed for good, server errors.
 *
 * Who sees what. Items about work are for everyone who can see the work (dashboard.read). The
 * settings are for those who may see how the server is set up (integrations.read: Manager and
 * Admin). The server's own faults are for those who read its records (audit.read: Admin). A
 * campaign's or a client's list carries only that campaign's or client's work. Setting an item
 * aside is for those who deal with stopped work (tasks.resolveEscalation: Manager and Admin).
 * No capability is new: a web app from before this change refuses a session that lists one it
 * does not know.
 *
 * What it deliberately does not flag (each has a test): a post waiting for approval, a step
 * waiting on its renders, a step held for the daily budget, a brief or plan waiting for the
 * team's answer, and a brief nobody came back to.
 */

const ITEM_ENTITY = "HealthItem";

/** A post untouched this long with no step on it is not in a hand-over between two steps. */
export const STRANDED_AFTER_MS = 30 * MINUTE_MS;
/** How far back the server's own faults are listed. */
const SYSTEM_FAULT_WINDOW_MS = DAY_MS;
/**
 * An attempt is stored with the database's time and a step is queued with the app's: this much
 * difference between the two clocks still puts an attempt in the round it belongs to.
 */
const ROUND_CLOCK_SLACK_MS = 5_000;

const IN_PRODUCTION: readonly PostStatus[] = ["DRAFTING", "VISUALIZING", "ADAPTING", "QA"];
const STATUS_WORDS: Readonly<Partial<Record<PostStatus, string>>> = {
  DRAFTING: "being written",
  VISUALIZING: "having its pictures made",
  ADAPTING: "being cut for its platforms",
  QA: "in the Manager's check",
};

function briefHref(campaignId: string): string {
  return `/brief/${encodeURIComponent(campaignId)}`;
}

/* ─── stopped steps ─────────────────────────────────────────────────────────────────────────── */

const StoredIssues = z.array(Issue);

function issuesOf(stored: unknown): Issue[] {
  const parsed = StoredIssues.safeParse(stored);
  return parsed.success ? parsed.data : [];
}

/**
 * Where a step's instructions stand now: the version its next attempt runs on (the registered
 * prompt plus what the team taught) and the registered prompt's own version. Null for a step
 * this build no longer has.
 */
async function stepNow(deps: Pick<Deps, "prisma">, key: string): Promise<StepNow | null> {
  let registered: AgentDefinition<unknown, unknown>;
  try {
    // One of many definitions, each with its own input and output: only its prompt matters here.
    registered = getAgentDefinition(key as AgentKey);
  } catch {
    return null;
  }
  const skills = await skillsForRun(deps.prisma, registered.agent, registered.action);
  const { promptVersion: version } = withSkills(registered, skills);
  // The registered version ends in a fingerprint of its built-in notes; without it, what is left
  // changes only when a release changes the prompt.
  const builtIn = skillsFingerprint(registered.agent, registered.action);
  const base =
    builtIn !== "" && registered.promptVersion.endsWith(builtIn)
      ? registered.promptVersion.slice(0, -builtIn.length)
      : registered.promptVersion;
  return { version, base };
}

/**
 * The playbook for each stopped step in `taskIds`, read from what the step left behind: the
 * attempts of the round that stopped (AgentRun rows since it was last queued) and of the rounds
 * before, the reason on its newest escalation, where its instructions stand now, and when the
 * model provider last answered and last failed. A step no playbook knows is absent from the result.
 */
export async function diagnoseTasks(
  deps: Pick<Deps, "prisma" | "clock">,
  taskIds: readonly string[],
): Promise<Map<string, Diagnosis>> {
  const found = new Map<string, Diagnosis>();
  if (taskIds.length === 0) return found;
  const ids = [...new Set(taskIds)];
  const newest = { orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }] };
  const [tasks, runs, answered, failed] = await Promise.all([
    deps.prisma.agentTask.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        agent: true,
        action: true,
        queuedAt: true,
        finishedAt: true,
        graph: { select: { campaign: { select: { thread: { select: { id: true } } } } } },
      },
    }),
    deps.prisma.agentRun.findMany({
      where: { taskId: { in: ids } },
      ...newest,
      select: {
        taskId: true,
        agent: true,
        action: true,
        attempt: true,
        outcome: true,
        promptVersion: true,
        validationErrors: true,
        createdAt: true,
      },
    }),
    deps.prisma.agentRun.findFirst({
      where: { outcome: "OK" },
      ...newest,
      select: { createdAt: true },
    }),
    deps.prisma.agentRun.findFirst({
      where: { outcome: "API_ERROR" },
      ...newest,
      select: { createdAt: true },
    }),
  ]);

  const threadIds = [...new Set(tasks.flatMap((task) => task.graph.campaign.thread?.id ?? []))];
  const escalations =
    threadIds.length === 0
      ? []
      : await deps.prisma.chatMessage.findMany({
          where: { threadId: { in: threadIds }, kind: "ESCALATION" },
          ...newest,
          select: { payload: true, createdAt: true },
        });
  // Each step's newest escalation: a step retried and stopped again has an older one too. The
  // payload names its task, so another campaign's or another step's escalation is never read.
  const escalationOf = new Map<string, { reason: string; at: Date }>();
  for (const message of escalations) {
    const payload = EscalationPayload.safeParse(message.payload);
    if (payload.success && !escalationOf.has(payload.data.taskId)) {
      escalationOf.set(payload.data.taskId, { reason: payload.data.reason, at: message.createdAt });
    }
  }

  const runsOf = new Map<string, StopRun[]>();
  for (const run of runs) {
    if (!run.taskId) continue;
    const list = runsOf.get(run.taskId) ?? [];
    list.push({
      agent: run.agent,
      action: run.action,
      attempt: run.attempt,
      outcome: run.outcome,
      promptVersion: promptVersionOf(run.promptVersion),
      issues: issuesOf(run.validationErrors),
      createdAt: run.createdAt,
    });
    runsOf.set(run.taskId, list);
  }

  const steps = new Map<string, StepNow | null>();
  const now = deps.clock.now();
  for (const task of tasks) {
    const all = runsOf.get(task.id) ?? [];
    // The round that stopped began when the step was last queued (a Retry queues it afresh).
    const since = task.queuedAt ? task.queuedAt.getTime() - ROUND_CLOCK_SLACK_MS : 0;
    const round = all.filter((run) => run.createdAt.getTime() >= since);
    const earlier = all.filter((run) => run.createdAt.getTime() < since);
    const escalation = escalationOf.get(task.id);
    // An escalation from before this round is about an earlier stop, not this one.
    const reason = escalation && escalation.at.getTime() >= since ? escalation.reason : null;

    const [last] = round;
    let step: StepNow | null = null;
    if (last) {
      const key = `${last.agent}.${last.action}`;
      if (!steps.has(key)) steps.set(key, await stepNow(deps, key));
      step = steps.get(key) ?? null;
    }
    const diagnosis = diagnoseStop({
      task: { agent: task.agent, action: task.action },
      reason,
      runs: round,
      earlier,
      step,
      providerAnsweredAt: answered?.createdAt ?? null,
      providerFailedAt: failed?.createdAt ?? null,
      stoppedAt: task.finishedAt,
      now,
    });
    if (diagnosis) found.set(task.id, diagnosis);
  }
  return found;
}

/* ─── alerts as health items ────────────────────────────────────────────────────────────────── */

type Draft = Omit<HealthItemDto, "acknowledged">;

interface Reading {
  cause: HealthCause;
  explanation: string | null;
  setting: string | null;
}

/** What an alert that is not a stopped step means, by what it is about. */
function readingOf(alert: AlertDto): Reading {
  switch (alert.entityType) {
    case "Budget":
      return {
        cause: "setting",
        setting: "DAILY_TOKEN_CAP",
        explanation:
          "Nothing is broken: agent work waits for the daily token budget, which starts again at UTC midnight. To continue sooner, raise DAILY_TOKEN_CAP in the server's settings and restart it.",
      };
    case "SocialAccount":
      return {
        cause: "setting",
        setting: null,
        explanation:
          "The account's sign-in is the cause, not the work. Reconnect it from the client's Accounts tab.",
      };
    case "PostVariant":
      return alert.href?.includes("tab=accounts")
        ? {
            cause: "setting",
            setting: null,
            explanation:
              "The account cannot read this post's numbers. Reconnect it from the client's Accounts tab and grant what it asks for.",
          }
        : { cause: "unknown", setting: null, explanation: null };
    case "Campaign":
      return {
        cause: "work",
        setting: null,
        explanation:
          "The Manager could not finish this step. Sending your message again in the campaign's chat runs it again; the Manager's activity keeps what the model provider answered.",
      };
    case "PublishJob":
      return {
        cause: "unknown",
        setting: null,
        explanation: "It is retried or cancelled from the calendar.",
      };
    case "Client":
      return {
        cause: "work",
        setting: null,
        explanation: "The week's analysis did not finish. Run it again from here.",
      };
    case "AgentTask":
      // "stuck": it was queued again by the sweep, which is watching it.
      return {
        cause: "work",
        setting: null,
        explanation:
          "Nothing to do yet: it was queued again automatically, and it is stopped for a person if it stalls a second time.",
      };
    default:
      // A post held back or flagged: its own message says what a person has to do.
      return { cause: "work", setting: null, explanation: null };
  }
}

/**
 * What makes an alert news again. Most alerts carry the time their cause happened, so that is
 * the fingerprint. An account's warning is re-judged every hour and the budget's time moves
 * with every call, so those two are told apart by what they say (a count of days aside) and by
 * the day: set aside once, they stay aside until they say something else.
 */
function fingerprintOf(alert: AlertDto): string {
  const short = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
  if (alert.entityType === "SocialAccount") {
    return `${alert.kind}:${short(alert.message.replace(/\d+/g, "#"))}`;
  }
  if (alert.entityType === "Budget") return `${alert.kind}:${alert.createdAt.slice(0, 10)}`;
  return `${alert.kind}@${alert.createdAt}`;
}

function itemOfAlert(alert: AlertDto, diagnosis: Diagnosis | undefined): Draft {
  const stoppedStep =
    alert.entityType === "AgentTask" && (alert.kind === "escalated" || alert.kind === "failed");
  const reading: Reading = stoppedStep
    ? {
        cause: diagnosis?.cause ?? "unknown",
        explanation: diagnosis?.explanation ?? null,
        setting: diagnosis?.setting ?? null,
      }
    : readingOf(alert);
  return {
    id: alert.id,
    fingerprint: fingerprintOf(alert),
    cause: reading.cause,
    source: "alert",
    kind: alert.kind,
    title: alert.message,
    explanation: reading.explanation,
    playbook: stoppedStep ? (diagnosis?.playbook ?? null) : null,
    retry: stoppedStep ? (diagnosis?.retry ?? null) : null,
    retryNote: stoppedStep ? (diagnosis?.retryNote ?? null) : null,
    setting: reading.setting,
    entityType: alert.entityType,
    entityId: alert.entityId,
    clientId: alert.clientId,
    campaignId: alert.campaignId,
    postId: alert.postId,
    href: alert.href,
    action: alert.action,
    createdAt: alert.createdAt,
  };
}

/* ─── stranded posts ────────────────────────────────────────────────────────────────────────── */

/** Statuses in which a step is at work, waiting, or stopped where an alert already says so. */
const LIVE_TASK_STATUSES = [
  "PENDING",
  "QUEUED",
  "RUNNING",
  "WAITING",
  "BLOCKED_BUDGET",
  "ESCALATED",
  "FAILED",
] as const;

interface Scope {
  /** Who reads it, held to their own client projects. */
  viewer?: Viewer;
  clientId: string | undefined;
  campaignId: string | undefined;
}

/**
 * Posts in production that nothing will move: every step planned for the post has ended, at least
 * one of them finished, nothing has touched the post for STRANDED_AFTER_MS, and it never reached
 * approval. No alert raises these, because nothing failed.
 *
 * Not flagged: a post with a step still PENDING (its plan waits for approval, or its turn hasn't
 * come), QUEUED or RUNNING (at work), WAITING (on its renders), BLOCKED_BUDGET (held for the
 * budget), ESCALATED or FAILED (an alert has it); a post already flagged for attention; a post
 * outside production (waiting for approval, approved, published); a post with no steps at all.
 */
async function strandedPosts(deps: Pick<Deps, "prisma" | "clock">, scope: Scope): Promise<Draft[]> {
  const cutoff = new Date(deps.clock.now().getTime() - STRANDED_AFTER_MS);
  const posts = await deps.prisma.post.findMany({
    where: {
      ...postInFlightScope({ clientId: scope.clientId, viewer: scope.viewer }),
      ...(scope.campaignId ? { campaignId: scope.campaignId } : {}),
      status: { in: [...IN_PRODUCTION] },
      needsAttention: false,
      updatedAt: { lt: cutoff },
      tasks: {
        some: { status: "SUCCEEDED" },
        none: { status: { in: [...LIVE_TASK_STATUSES] } },
      },
    },
    select: {
      id: true,
      ref: true,
      status: true,
      campaignId: true,
      clientId: true,
      updatedAt: true,
    },
  });
  return posts.map((post): Draft => {
    const doing = STATUS_WORDS[post.status] ?? "in production";
    return {
      id: `stranded-post:${post.id}`,
      fingerprint: `stranded@${post.status}@${post.updatedAt.toISOString()}`,
      cause: "code",
      source: "work",
      kind: null,
      title: `${post.ref} reads as ${doing}, but no step is working on it, waiting or stopped.`,
      explanation:
        "Nothing will move this post by itself: every step planned for it has ended, yet it never reached approval. There is nothing to retry. This is a fault to report, with the campaign's task list as the evidence.",
      playbook: "post.stranded",
      retry: null,
      retryNote: null,
      setting: null,
      entityType: "Post",
      entityId: post.id,
      clientId: post.clientId,
      campaignId: post.campaignId,
      postId: post.id,
      href: briefHref(post.campaignId),
      action: null,
      createdAt: post.updatedAt.toISOString(),
    };
  });
}

/* ─── settings and the server's own faults ──────────────────────────────────────────────────── */

function settingItems(deps: Pick<Deps, "config" | "startedAt">): Draft[] {
  return settingFindings(deps.config).map((finding): Draft => ({
    id: finding.id,
    // Settings change only with a restart, so one acknowledgement holds until the setting does.
    fingerprint: finding.id,
    cause: "setting",
    source: "setting",
    kind: null,
    title: finding.title,
    explanation: finding.explanation,
    playbook: null,
    retry: null,
    retryNote: null,
    setting: finding.setting,
    entityType: "Setting",
    entityId: null,
    clientId: null,
    campaignId: null,
    postId: null,
    href: null,
    action: null,
    createdAt: deps.startedAt.toISOString(),
  }));
}

const FAULT_WORDS: Readonly<Record<string, (count: number) => string>> = {
  "boot.failed": (count) =>
    `${count === 1 ? "A start of the server" : `${count} starts of the server`} failed before the API came up`,
  "job.failed": (count) =>
    `${count === 1 ? "A job" : `${count} jobs`} failed for good in the last 24 hours`,
  "http.error": (count) =>
    `${count === 1 ? "A request" : `${count} requests`} ended in a server error in the last 24 hours`,
  "ffmpeg.selftest": () => "The bundled ffmpeg failed its start-up check",
};

/**
 * The server's own faults of the last day, one item per kind, from SystemEvent. Their cause is
 * not known from the row alone (an outage and a fault in the code both leave one), so they are
 * labelled "not known yet": the rows under Recent events and the queues say more. A source that
 * fails over and over writes only its first few rows an hour (system-events.ts), so the count is
 * of what was recorded.
 */
async function systemItems(deps: Pick<Deps, "prisma" | "clock">): Promise<Draft[]> {
  const since = new Date(deps.clock.now().getTime() - SYSTEM_FAULT_WINDOW_MS);
  const where = { level: { in: ["warn", "error"] }, createdAt: { gte: since } };
  const groups = await deps.prisma.systemEvent.groupBy({
    by: ["kind"],
    where,
    _count: { _all: true },
  });
  const items: Draft[] = [];
  for (const group of groups) {
    const words = FAULT_WORDS[group.kind];
    if (!words) continue;
    const newest = await deps.prisma.systemEvent.findFirst({
      where: { ...where, kind: group.kind },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { message: true, createdAt: true },
    });
    if (!newest) continue;
    if (group.kind === "ffmpeg.selftest") {
      // A later start that passed the check ends it: only the newest check counts.
      const latest = await deps.prisma.systemEvent.findFirst({
        where: { kind: group.kind },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { level: true },
      });
      if (latest?.level === "info") continue;
    }
    // A source that fails over and over writes only its first rows each hour: from the limit up,
    // the number of rows is a floor, not a total.
    const count = group._count._all;
    const title = count >= FLOOD_LIMIT ? `At least ${lowerFirst(words(count))}` : words(count);
    items.push({
      id: `system:${group.kind}`,
      fingerprint: `${group.kind}@${newest.createdAt.toISOString()}`,
      cause: "unknown",
      source: "system",
      kind: null,
      title: `${title}.`,
      explanation: `Newest: ${newest.message} Recent events and Queues, further down this page, list each one.`,
      playbook: null,
      retry: null,
      retryNote: null,
      setting: null,
      entityType: "System",
      entityId: null,
      clientId: null,
      campaignId: null,
      postId: null,
      href: null,
      action: null,
      createdAt: newest.createdAt.toISOString(),
    });
  }
  return items;
}

function lowerFirst(text: string): string {
  return `${text[0]?.toLowerCase() ?? ""}${text.slice(1)}`;
}

/* ─── the list ──────────────────────────────────────────────────────────────────────────────── */

/** Alerts about how published posts perform are results, not health. */
const NOT_HEALTH: ReadonlySet<AlertDto["kind"]> = new Set(["underperforming", "outperforming"]);

/** Work first (newest first), then the server's own faults, then settings. */
const SOURCE_ORDER: Readonly<Record<HealthSource, number>> = {
  alert: 0,
  work: 0,
  system: 1,
  setting: 2,
};

/**
 * What the list covers. A campaign's list is read through its client, so only that client's
 * alerts are computed. `null` when the campaign does not exist.
 */
async function scopeOf(deps: Pick<Deps, "prisma">, query: HealthQuery): Promise<Scope | null> {
  if (!query.campaignId) return { clientId: query.clientId, campaignId: undefined };
  const campaign = await deps.prisma.campaign.findUnique({
    where: { id: query.campaignId },
    select: { clientId: true },
  });
  if (!campaign) return null;
  // A brief that names no client yet is only found without a client filter.
  return {
    clientId: query.clientId ?? campaign.clientId ?? undefined,
    campaignId: query.campaignId,
  };
}

async function drafts(deps: Deps, user: ServiceUser, query: HealthQuery): Promise<Draft[]> {
  const found = await scopeOf(deps, query);
  if (!found) return [];
  const scope: Scope = { ...found, viewer: await viewerOf(deps.prisma, user) };
  const scoped = Boolean(scope.clientId ?? scope.campaignId);
  const [alerts, stranded, system] = await Promise.all([
    listAlerts(deps, user, { clientId: scope.clientId }),
    strandedPosts(deps, scope),
    !scoped && can(user.role, "audit.read") ? systemItems(deps) : Promise.resolve([]),
  ]);
  const open = alerts.items.filter(
    (alert) =>
      !NOT_HEALTH.has(alert.kind) && (!scope.campaignId || alert.campaignId === scope.campaignId),
  );
  const stopped = open.flatMap((alert) =>
    alert.entityType === "AgentTask" && alert.entityId && alert.kind !== "stuck"
      ? [alert.entityId]
      : [],
  );
  const diagnoses = await diagnoseTasks(deps, stopped);
  const settings = !scoped && can(user.role, "integrations.read") ? settingItems(deps) : [];
  return [
    ...open.map((alert) => itemOfAlert(alert, diagnoses.get(alert.entityId ?? ""))),
    ...stranded,
    ...settings,
    ...system,
  ];
}

/** GET /system/health: open items first, then the ones a person has set aside. */
export async function listHealth(
  deps: Deps,
  user: ServiceUser,
  query: HealthQuery,
): Promise<HealthListResponse> {
  const found = await drafts(deps, user, query);
  const acknowledgements =
    found.length === 0
      ? []
      : await deps.prisma.healthAcknowledgement.findMany({
          where: { itemId: { in: found.map((item) => item.id) } },
          select: {
            itemId: true,
            fingerprint: true,
            createdAt: true,
            user: { select: { name: true } },
          },
        });
  const byItem = new Map(acknowledgements.map((row) => [row.itemId, row]));
  const items = found.map((item): HealthItemDto => {
    const row = byItem.get(item.id);
    return {
      ...item,
      // An acknowledgement of an earlier failure of the same thing no longer holds.
      acknowledged:
        row && row.fingerprint === item.fingerprint
          ? { by: row.user?.name ?? null, at: row.createdAt.toISOString() }
          : null,
    };
  });
  items.sort(
    (a, b) =>
      Number(a.acknowledged !== null) - Number(b.acknowledged !== null) ||
      SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source] ||
      b.createdAt.localeCompare(a.createdAt) ||
      a.id.localeCompare(b.id),
  );
  return { items };
}

/**
 * POST /system/health/acknowledge: sets an item aside in the state the person saw it in. NOT_FOUND
 * when no such item is open for them (which includes items their role is not shown); CONFLICT
 * when it has changed since (a new failure).
 */
export async function acknowledgeHealthItem(
  deps: Deps,
  user: ServiceUser,
  body: HealthAcknowledgeBody,
): Promise<HealthListResponse> {
  const item = (await drafts(deps, user, {})).find((candidate) => candidate.id === body.id);
  if (!item) throw notFound("Health item");
  if (item.fingerprint !== body.fingerprint) {
    throw conflict("This has changed since you looked; read it again before setting it aside");
  }
  await deps.prisma.$transaction(async (tx) => {
    await tx.healthAcknowledgement.upsert({
      where: { itemId: item.id },
      create: { itemId: item.id, fingerprint: item.fingerprint, userId: user.id },
      update: { fingerprint: item.fingerprint, userId: user.id, createdAt: deps.clock.now() },
    });
    // The item's id and state only: its words can quote the work, and an audit row is for good.
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.healthAcknowledge,
      entityType: ITEM_ENTITY,
      entityId: item.id,
      data: { fingerprint: item.fingerprint, cause: item.cause, playbook: item.playbook },
      ip: user.ip,
    });
  });
  return listHealth(deps, user, {});
}

/** Who may bring an item back: the same roles that are shown it. */
function mayTouch(user: ServiceUser, id: string): boolean {
  if (id.startsWith("system:")) return can(user.role, "audit.read");
  if (id.startsWith("setting:")) return can(user.role, "integrations.read");
  return true;
}

/**
 * POST /system/health/unacknowledge: brings a set-aside item back. Idempotent. FORBIDDEN for an
 * item the caller's role is not shown (a Manager cannot undo an Admin's mark on a server fault).
 */
export async function unacknowledgeHealthItem(
  deps: Deps,
  user: ServiceUser,
  id: string,
): Promise<HealthListResponse> {
  if (!mayTouch(user, id)) throw forbidden("That item is not yours to bring back");
  await deps.prisma.$transaction(async (tx) => {
    const { count } = await tx.healthAcknowledgement.deleteMany({ where: { itemId: id } });
    if (count === 0) return;
    await recordAudit(tx, {
      actorId: user.id,
      action: AUDIT_ACTIONS.healthUnacknowledge,
      entityType: ITEM_ENTITY,
      entityId: id,
      ip: user.ip,
    });
  });
  return listHealth(deps, user, {});
}

/** GET /system/overview: the build, when this process started, and every setting. */
export function describeSystem(
  deps: Pick<Deps, "config" | "build" | "startedAt">,
): SystemOverviewDto {
  return {
    build: deps.build,
    startedAt: deps.startedAt.toISOString(),
    node: process.version,
    settings: describeSettings(deps.config),
  };
}

export { describeBuild };
