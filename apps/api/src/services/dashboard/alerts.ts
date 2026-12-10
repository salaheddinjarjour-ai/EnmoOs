import type { Platform } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  localSlotOf,
  missingMetricsScopes,
  missingPublishScopes,
  PERFORMANCE_ALERT,
  PLATFORM_LABEL,
  resultsPath,
  type AlertDto,
  type AlertKind,
  type AlertListResponse,
  type DashboardQuery,
  type PostStatus,
} from "@enmo/shared";
import type { Deps } from "../../deps";
import { metricsAlertMessage } from "../../learning/metrics-failures";
import { DAY_MS, MINUTE_MS } from "../../lib/clock";
import { MANAGER_ANSWERS, ManagerFailureData } from "../../orchestrator/agent-failure";
import { asSentence } from "../../orchestrator/escalation";
import { PUBLISH_CANCEL_REASONS, type PublishCancelReason } from "../../orchestrator/publishing";
import { STALL_REQUEUE_NOTE, STUCK_AFTER_MS } from "../../orchestrator/sweeper";
import { describeTask } from "../../orchestrator/tasks";
import { variantLabel } from "../../publishing/context";
import { TOKEN_EXPIRY_WARNING_MS } from "../../publishing/tokens";
import type { ServiceUser } from "../actor";
import { AUDIT_ENTITY } from "../audit";
import { utcDayStart } from "../budget";
import { baselinesOf, PUBLISHED_VARIANT_SELECT, publishedVariantOf } from "../results";
import { postRowOf } from "../results-model";
import { briefInFlightScope, campaignInFlightScope, clientScope, postInFlightScope } from "./scope";
import { measuredJobs } from "../../learning/measured";
import { viewerOf } from "../client-access";
import type { ScopedQuery } from "./scope";

/*
 * GET /v1/dashboard/alerts (DESIGN §G "AlertsPanel"; Phase 6 unit U3): what needs a person now,
 * newest first. Alerts are read from the state their sources leave behind, so an alert stays open
 * exactly as long as its cause and nothing has to dismiss it:
 *   - AgentTasks ESCALATED (escalated) or FAILED (failed), and those the sweeper found stalled and
 *     re-queued once (stuck), which it stops, FAILED, if they stall again;
 *   - the Manager's campaign steps (intake, plan) that escalated (escalated) or whose job ran out
 *     of retries (failed), until the Manager answers the thread again;
 *   - PublishJobs FAILED (failed);
 *   - posts taken off the schedule (held): every publish job of the post CANCELLED and the newest
 *     of them for a lifecycle reason the publish guard or the client's answer wrote
 *     (publishing/outcomes.ts, publishing/client-hold.ts), one alert per post, until a re-approval
 *     schedules the post again;
 *   - posts flagged needsAttention or FAILED that no task, job or hold alert above already
 *     explains (failed: the Publisher couldn't schedule or held back a variant);
 *   - published variants whose metrics can't be read, which keeps their post from being scored
 *     (failed);
 *   - weekly analyses the Analyst escalated (escalated) or whose job ran out of retries (failed),
 *     until a run of that week finishes;
 *   - the daily token budget while it is spent or tasks wait in BLOCKED_BUDGET (budget);
 *   - social accounts EXPIRED, REVOKED or ERROR, and active ones whose sign-in lapses within
 *     TOKEN_EXPIRY_WARNING_MS or lacks the publishing scopes (token_expiring), as tick.tokens
 *     judges them: a Meta account by its token's expiry, a TikTok one by its refresh token's
 *     (its 24-hour access token renews itself); and active ones that lack the insights scopes a
 *     metrics read needs (METRICS_SCOPES);
 *   - posts live within PERFORMANCE_ALERT.windowDays whose latest engagement rate, once captured at
 *     24 hours or later, is under half (underperforming) or over twice (outperforming) their
 *     account's baseline: they link to Results (Phase 2, unit E).
 * Each has a stable id per source and entity and the web route that resolves it. Archived
 * clients and campaigns raise nothing.
 */

const STALL_MINUTES = STUCK_AFTER_MS / MINUTE_MS;

function briefHref(campaignId: string): string {
  return `/brief/${encodeURIComponent(campaignId)}`;
}

/** The calendar on the month `day` (YYYY-MM-DD) falls in, filtered to the client. */
function calendarHref(clientId: string, day: string | null): string {
  const params = new URLSearchParams();
  if (day) params.set("month", day.slice(0, 7));
  params.set("client", clientId);
  return `/calendar?${params.toString()}`;
}

function accountsHref(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}?tab=accounts`;
}

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/* ─── agent tasks ───────────────────────────────────────────────────────────────────────────── */

async function taskAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const tasks = await deps.prisma.agentTask.findMany({
    where: {
      graph: { campaign: campaignInFlightScope(query) },
      OR: [
        { status: { in: ["ESCALATED", "FAILED"] } },
        { status: { in: ["QUEUED", "RUNNING"] }, error: STALL_REQUEUE_NOTE },
      ],
    },
    select: {
      id: true,
      agent: true,
      action: true,
      status: true,
      error: true,
      postId: true,
      queuedAt: true,
      finishedAt: true,
      updatedAt: true,
      post: { select: { ref: true } },
      graph: { select: { campaignId: true, campaign: { select: { clientId: true } } } },
    },
  });
  return tasks.map((task): AlertDto => {
    const what = describeTask(task);
    const handedOff = task.status === "ESCALATED" || task.status === "FAILED";
    const kind: AlertKind =
      task.status === "ESCALATED" ? "escalated" : task.status === "FAILED" ? "failed" : "stuck";
    return {
      id: `agent-task:${task.id}`,
      kind,
      entityType: "AgentTask",
      entityId: task.id,
      message: handedOff
        ? (task.error ?? `${what} needs a human.`)
        : `${what} stalled for more than ${STALL_MINUTES} minutes and was re-queued once; it is stopped if it stalls again.`,
      clientId: task.graph.campaign.clientId,
      campaignId: task.graph.campaignId,
      postId: task.postId,
      href: briefHref(task.graph.campaignId),
      action: null,
      createdAt: ((handedOff ? task.finishedAt : task.queuedAt) ?? task.updatedAt).toISOString(),
    };
  });
}

/* ─── the Manager's campaign steps ──────────────────────────────────────────────────────────── */

/**
 * The Manager's campaign steps (intake, plan) that couldn't finish (orchestrator/agent-failure.ts):
 * with no AgentTask to park, each is kept as a manager.failed audit row. A campaign's newest stays
 * open while the campaign is briefing or planning and the Manager hasn't answered the thread since
 * (its question, the brief or a plan). The alert's words name the provider's error when it was one.
 */
async function managerAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const campaigns = await deps.prisma.campaign.findMany({
    where: { ...briefInFlightScope(query), status: { in: ["BRIEFING", "PLANNING"] } },
    select: {
      id: true,
      clientId: true,
      thread: {
        select: {
          messages: {
            where: MANAGER_ANSWERS,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 1,
            select: { createdAt: true },
          },
        },
      },
    },
  });
  if (campaigns.length === 0) return [];
  // Only each campaign's newest failure, picked in Postgres: a brief whose intake fails on every
  // resend gains a row each time, nothing archives an abandoned brief, and Prisma's `distinct`
  // would read them all and drop the rest in memory.
  const ids = campaigns.map((campaign) => campaign.id);
  const failures = await deps.prisma.$queryRaw<
    { entityId: string; data: unknown; createdAt: Date }[]
  >`SELECT DISTINCT ON ("entityId") "entityId", "data", "createdAt" FROM "AuditLog"
    WHERE "action" = ${AUDIT_ACTIONS.managerFailed} AND "entityType" = ${AUDIT_ENTITY.campaign}
      AND "entityId" = ANY(${ids})
    ORDER BY "entityId", "createdAt" DESC, "id" DESC`;
  const newest = new Map(failures.map((failure) => [failure.entityId, failure]));
  return campaigns.flatMap((campaign): AlertDto[] => {
    const failure = newest.get(campaign.id);
    const answeredAt = campaign.thread?.messages[0]?.createdAt;
    if (!failure || (answeredAt && answeredAt > failure.createdAt)) return [];
    const stored = ManagerFailureData.safeParse(failure.data);
    if (!stored.success) return [];
    return [
      {
        id: `manager:${campaign.id}`,
        kind: stored.data.kind,
        entityType: "Campaign",
        entityId: campaign.id,
        message: stored.data.message,
        clientId: campaign.clientId,
        campaignId: campaign.id,
        postId: null,
        href: briefHref(campaign.id),
        action: null,
        createdAt: failure.createdAt.toISOString(),
      },
    ];
  });
}

/* ─── publish jobs ──────────────────────────────────────────────────────────────────────────── */

async function publishJobAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const jobs = await deps.prisma.publishJob.findMany({
    where: { status: "FAILED", variant: { post: postInFlightScope(query) } },
    select: {
      id: true,
      platform: true,
      lastError: true,
      scheduledFor: true,
      updatedAt: true,
      variant: {
        select: {
          post: {
            select: {
              id: true,
              ref: true,
              campaignId: true,
              clientId: true,
              client: { select: { timezone: true } },
            },
          },
        },
      },
    },
  });
  return jobs.map((job): AlertDto => {
    const { post } = job.variant;
    const label = variantLabel(post.ref, PLATFORM_LABEL[job.platform]);
    return {
      id: `publish-job:${job.id}`,
      kind: "failed",
      entityType: "PublishJob",
      entityId: job.id,
      message: asSentence(
        `Publishing ${label} failed: ${job.lastError ?? "no reason was recorded"}`,
      ),
      clientId: post.clientId,
      campaignId: post.campaignId,
      postId: post.id,
      // The calendar is where a failed job is retried or cancelled.
      href: calendarHref(post.clientId, localSlotOf(job.scheduledFor, post.client.timezone).date),
      action: null,
      createdAt: job.updatedAt.toISOString(),
    };
  });
}

/* ─── posts ─────────────────────────────────────────────────────────────────────────────────── */

/** "p2: the reason", unless the reason already names the post ("p2 was taken off the schedule…"). */
export function withRef(ref: string, reason: string): string {
  // The ref is text, never a pattern: the reason starts with it, and not with a longer ref.
  const named = reason.startsWith(ref) && !/^[\p{L}\p{N}_]/u.test(reason.slice(ref.length));
  return named ? reason : `${ref}: ${reason}`;
}

/**
 * Cancel reasons that take a post off the schedule until something changes: the publish guard's
 * (banned words, content changed, approval withdrawn) and the client's answer. Not a person's own
 * cancel, not an archive, and not the approval lifecycle's own edits, which reopen approval and
 * schedule the post again when it passes.
 */
const HOLD_REASONS = [
  "clientApproval",
  "bannedWords",
  "contentChanged",
  "approvalWithdrawn",
] as const satisfies readonly PublishCancelReason[];
type HoldReason = (typeof HOLD_REASONS)[number];
const HOLD_REASON_OF = new Map<string, HoldReason>(
  HOLD_REASONS.map((reason) => [PUBLISH_CANCEL_REASONS[reason], reason]),
);
const HOLD_MESSAGES = [...HOLD_REASON_OF.keys()];

const IN_PRODUCTION: ReadonlySet<PostStatus> = new Set([
  "IDEA",
  "DRAFTING",
  "VISUALIZING",
  "ADAPTING",
  "QA",
]);

/** What happens to a held post next, from where it stands now (the Publisher's thread note says the same). */
function holdNext(status: PostStatus, reason: HoldReason): string {
  if (IN_PRODUCTION.has(status)) {
    return " It's back with the agents and comes round for approval again.";
  }
  if (status === "PENDING_APPROVAL" || status === "CHANGES_REQUESTED") {
    return " Its approval is open again.";
  }
  if (status === "APPROVED") {
    return reason === "bannedWords"
      ? " Edit the copy to drop them; that reopens its approval."
      : " Approve it again to put it back on the schedule.";
  }
  return "";
}

const HOLD_WHY: Readonly<Record<Exclude<HoldReason, "clientApproval">, string>> = {
  bannedWords: "the content uses the client's banned words",
  contentChanged: "the content changed after it was approved",
  approvalWithdrawn: "its approval no longer stood",
};

function holdMessage(
  post: {
    ref: string;
    status: PostStatus;
    needsAttention: boolean;
    attentionReason: string | null;
  },
  reason: HoldReason,
): string {
  // The hold itself wrote the post's note (publishing/client-hold.ts, the guard's flag): while the
  // flag stands it is the most specific account, the client's words or the banned words included.
  if (post.needsAttention && post.attentionReason) {
    return asSentence(withRef(post.ref, post.attentionReason));
  }
  if (reason === "clientApproval") {
    // Still approved: it waits for the client. Moved on (the team sent the client's change request
    // on, or the round reopened): it is the client's changes that took it off, and the post is now
    // with the agents or in approval, so the alert says where, not "waiting for the client".
    return post.status === "APPROVED" || post.status === "SCHEDULED"
      ? `${post.ref} was taken off the schedule: the client hasn't approved this version yet.`
      : `${post.ref} was taken off the schedule: the client asked for changes.${holdNext(post.status, reason)}`;
  }
  return `${post.ref} was held back at publish time: ${HOLD_WHY[reason]}.${holdNext(post.status, reason)}`;
}

/**
 * Posts taken off the schedule: every publish job CANCELLED, the newest for a hold reason. A
 * re-approval puts the same jobs back on their slots, which ends the alert; a person's own cancel
 * or an archive's never raises one. The thread is where the post is dealt with (the client's
 * words, the reopened approval, the agents' rework).
 */
async function heldAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const posts = await deps.prisma.post.findMany({
    where: {
      ...postInFlightScope(query),
      variants: {
        some: { publishJob: { is: { status: "CANCELLED", lastError: { in: HOLD_MESSAGES } } } },
        none: { publishJob: { is: { status: { not: "CANCELLED" } } } },
      },
    },
    select: {
      id: true,
      ref: true,
      status: true,
      campaignId: true,
      clientId: true,
      needsAttention: true,
      attentionReason: true,
      variants: { select: { publishJob: { select: { lastError: true, updatedAt: true } } } },
    },
  });
  return posts.flatMap((post): AlertDto[] => {
    const newest = post.variants
      .flatMap((variant) => (variant.publishJob ? [variant.publishJob] : []))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
    const reason = newest?.lastError ? HOLD_REASON_OF.get(newest.lastError) : undefined;
    if (!newest || !reason) return [];
    return [
      {
        id: `held:${post.id}`,
        kind: "held",
        entityType: "Post",
        entityId: post.id,
        message: holdMessage(post, reason),
        clientId: post.clientId,
        campaignId: post.campaignId,
        postId: post.id,
        href: briefHref(post.campaignId),
        action: null,
        createdAt: newest.updatedAt.toISOString(),
      },
    ];
  });
}

async function postAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const posts = await deps.prisma.post.findMany({
    where: { ...postInFlightScope(query), OR: [{ needsAttention: true }, { status: "FAILED" }] },
    select: {
      id: true,
      ref: true,
      status: true,
      campaignId: true,
      clientId: true,
      attentionReason: true,
      approvedAt: true,
      targetDate: true,
      updatedAt: true,
      variants: { select: { publishJob: { select: { status: true, lastError: true } } } },
    },
  });
  return posts.map((post): AlertDto => {
    const reason =
      post.attentionReason ?? (post.status === "FAILED" ? "it failed" : "it needs a human");
    // Part of the post went out and the guard held the rest back (a banned word on one platform):
    // nothing failed, so it reads "Held", like a post held back whole.
    const heldPart =
      post.status !== "FAILED" &&
      post.variants.some(
        (variant) =>
          variant.publishJob?.status === "CANCELLED" &&
          HOLD_REASON_OF.has(variant.publishJob.lastError ?? ""),
      );
    return {
      id: `post:${post.id}`,
      kind: heldPart ? "held" : "failed",
      entityType: "Post",
      entityId: post.id,
      message: asSentence(withRef(post.ref, reason)),
      clientId: post.clientId,
      campaignId: post.campaignId,
      postId: post.id,
      // An approved post is put on its days from the calendar; anything earlier is the thread's.
      href: post.approvedAt
        ? calendarHref(post.clientId, post.targetDate?.toISOString().slice(0, 10) ?? null)
        : briefHref(post.campaignId),
      action: null,
      createdAt: post.updatedAt.toISOString(),
    };
  });
}

/* ─── metrics reads ─────────────────────────────────────────────────────────────────────────── */

/**
 * Published variants whose metrics can't be read (learning/metrics-failures.ts) and so keep their
 * post from being scored. Resolved from the client's accounts when that is where the fix is (the
 * account lacks the insights scopes or has left ACTIVE), else from the calendar the post went out on.
 */
async function metricsAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const variants = await deps.prisma.postVariant.findMany({
    where: {
      metricsError: { not: null },
      scoredAt: null,
      post: postInFlightScope(query),
      publishJob: { is: { status: "PUBLISHED" } },
    },
    select: {
      id: true,
      platform: true,
      metricsError: true,
      metricsErrorAt: true,
      updatedAt: true,
      post: {
        select: {
          id: true,
          ref: true,
          campaignId: true,
          clientId: true,
          client: { select: { timezone: true } },
        },
      },
      publishJob: {
        select: {
          publishedAt: true,
          scheduledFor: true,
          socialAccount: { select: { status: true, scopes: true } },
        },
      },
    },
  });
  return variants.map((variant): AlertDto => {
    const { post } = variant;
    const account = variant.publishJob?.socialAccount ?? null;
    const accountTrouble =
      account !== null &&
      (account.status !== "ACTIVE" ||
        (account.scopes.length > 0 &&
          missingMetricsScopes(variant.platform, account.scopes).length > 0));
    const wentOut = variant.publishJob?.publishedAt ?? variant.publishJob?.scheduledFor ?? null;
    return {
      id: `metrics:${variant.id}`,
      kind: "failed",
      entityType: "PostVariant",
      entityId: variant.id,
      message: metricsAlertMessage(post.ref, variant.platform, variant.metricsError ?? ""),
      clientId: post.clientId,
      campaignId: post.campaignId,
      postId: post.id,
      href: accountTrouble
        ? accountsHref(post.clientId)
        : calendarHref(
            post.clientId,
            wentOut ? localSlotOf(wentOut, post.client.timezone).date : null,
          ),
      action: null,
      createdAt: (variant.metricsErrorAt ?? variant.updatedAt).toISOString(),
    };
  });
}

/* ─── weekly analyses ───────────────────────────────────────────────────────────────────────── */

/**
 * Weeks whose analysis escalated or ran out of retries (learning/analyst-failures.ts), until a run
 * of the week finishes. Resolved from the alert itself: its action runs that week again (Run
 * analysis now on the learnings feed only reads the latest full week and the one before it).
 */
async function analystAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const failures = await deps.prisma.analystFailure.findMany({
    where: { client: clientScope(query) },
    select: { clientId: true, weekOf: true, kind: true, reason: true, failedAt: true },
  });
  return failures.map((failure): AlertDto => {
    const weekOf = failure.weekOf.toISOString().slice(0, 10);
    return {
      id: `analyst:${failure.clientId}:${weekOf}`,
      kind: failure.kind === "escalated" ? "escalated" : "failed",
      entityType: "Client",
      entityId: failure.clientId,
      message: failure.reason,
      clientId: failure.clientId,
      campaignId: null,
      postId: null,
      href: null,
      action: { kind: "analyze", clientId: failure.clientId, weekOf },
      createdAt: failure.failedAt.toISOString(),
    };
  });
}

/* ─── the daily token budget ────────────────────────────────────────────────────────────────── */

async function budgetAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const now = deps.clock.now();
  const [blocked, usage] = await Promise.all([
    deps.prisma.agentTask.aggregate({
      where: { status: "BLOCKED_BUDGET", graph: { campaign: campaignInFlightScope(query) } },
      _count: { _all: true },
      _min: { updatedAt: true },
    }),
    deps.prisma.tokenUsage.findUnique({
      where: { day: utcDayStart(now) },
      select: { inputTokens: true, outputTokens: true, updatedAt: true },
    }),
  ]);
  const waiting = blocked._count._all;
  const used = usage ? Number(usage.inputTokens + usage.outputTokens) : 0;
  const cap = deps.config.DAILY_TOKEN_CAP;
  const spent = used >= cap;
  if (!spent && waiting === 0) return [];

  const tasks = plural(waiting, "task waits", "tasks wait");
  const message = spent
    ? `Today's token budget is spent (${used.toLocaleString("en-US")}/${cap.toLocaleString("en-US")} tokens). ${
        waiting > 0
          ? `${tasks} for the reset at UTC midnight.`
          : "Agent work resumes after UTC midnight."
      }`
    : `${tasks} on the daily token budget; the sweeper re-queues them now that there is room.`;
  return [
    {
      id: "budget",
      kind: "budget",
      entityType: "Budget",
      entityId: null,
      message,
      clientId: query.clientId ?? null,
      campaignId: null,
      postId: null,
      href: null,
      action: null,
      createdAt: (blocked._min.updatedAt ?? usage?.updatedAt ?? now).toISOString(),
    },
  ];
}

/* ─── social accounts ───────────────────────────────────────────────────────────────────────── */

interface AccountRow {
  platform: Platform;
  scopes: string[];
  tokenExpiresAt: Date | null;
  refreshExpiresAt: Date | null;
}

/** What tick.tokens would warn an ACTIVE account about (publishing/tokens, tiktok-tokens). */
function expiryWarning(account: AccountRow, now: Date): string | null {
  const tiktok = account.platform === "TIKTOK";
  const lapsesAt = tiktok ? account.refreshExpiresAt : account.tokenExpiresAt;
  if (!lapsesAt) return null;
  const left = lapsesAt.getTime() - now.getTime();
  if (left > TOKEN_EXPIRY_WARNING_MS) return null;
  const what = tiktok ? "its sign-in" : "its token";
  if (left <= 0) return `${what} has run out; reconnect it`;
  const days = plural(Math.max(1, Math.ceil(left / DAY_MS)), "day", "days");
  return `${what} ${tiktok ? "runs out" : "expires"} in ${days}; reconnect it before then`;
}

/**
 * What an ACTIVE account needs a person for, most urgent first: scopes it can't publish without,
 * a sign-in about to lapse, then the insights scopes without which its posts are never measured
 * or scored (a TikTok account connected before video.list was asked for, say). A token with no
 * scopes written down (pasted by hand) isn't judged on them.
 */
function accountWarning(account: AccountRow, now: Date): string | null {
  const judged = account.scopes.length > 0;
  const missing = judged ? missingPublishScopes(account.platform, account.scopes) : [];
  if (missing.length > 0) return `its token lacks ${missing.join(", ")}; reconnect it`;
  const expiry = expiryWarning(account, now);
  if (expiry) return expiry;
  const unread = judged ? missingMetricsScopes(account.platform, account.scopes) : [];
  if (unread.length > 0) {
    return `its token lacks ${unread.join(", ")}, so its posts' metrics can't be read or scored; reconnect it and grant ${unread.length === 1 ? "it" : "them"}`;
  }
  return null;
}

async function accountAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const now = deps.clock.now();
  const accounts = await deps.prisma.socialAccount.findMany({
    where: { client: clientScope(query) },
    select: {
      id: true,
      clientId: true,
      platform: true,
      handle: true,
      status: true,
      scopes: true,
      tokenExpiresAt: true,
      refreshExpiresAt: true,
      lastCheckedAt: true,
      updatedAt: true,
    },
  });
  return accounts.flatMap((account): AlertDto[] => {
    const label = `${PLATFORM_LABEL[account.platform]} account ${account.handle}`;
    const warning =
      account.status === "ACTIVE"
        ? accountWarning(account, now)
        : `is ${account.status.toLowerCase()}: reconnect it; nothing can publish through it until then`;
    if (!warning) return [];
    return [
      {
        id: `social-account:${account.id}`,
        kind: "token_expiring",
        entityType: "SocialAccount",
        entityId: account.id,
        message: account.status === "ACTIVE" ? `${label}: ${warning}.` : `${label} ${warning}.`,
        clientId: account.clientId,
        campaignId: null,
        postId: null,
        href: accountsHref(account.clientId),
        action: null,
        // When tick.tokens last judged it, which is when it raised the alert.
        createdAt: (account.lastCheckedAt ?? account.updatedAt).toISOString(),
      },
    ];
  });
}

/* ─── the monitor ───────────────────────────────────────────────────────────────────────────── */

const asPercent = (rate: number | null) => (rate === null ? "-" : `${(rate * 100).toFixed(1)}%`);

/**
 * Posts that went live in the last PERFORMANCE_ALERT.windowDays days and stand far from their
 * account's baseline (the same rule as Results' `signal`). An alert stays open exactly as long as
 * the post is in the window and its latest capture is out of range.
 */
async function performanceAlerts(deps: Deps, query: DashboardQuery): Promise<AlertDto[]> {
  const since = new Date(deps.clock.now().getTime() - PERFORMANCE_ALERT.windowDays * DAY_MS);
  const rows = await deps.prisma.postVariant.findMany({
    where: {
      post: postInFlightScope(query),
      publishJob: {
        is: { status: "PUBLISHED", ...measuredJobs(deps), publishedAt: { gte: since } },
      },
      metrics: { some: { ageHours: { gte: PERFORMANCE_ALERT.minAgeHours } } },
    },
    select: PUBLISHED_VARIANT_SELECT,
  });
  if (rows.length === 0) return [];
  const baselines = await baselinesOf(deps, [...new Set(rows.map((row) => row.post.clientId))]);
  return rows.flatMap((row): AlertDto[] => {
    const variant = publishedVariantOf(row);
    if (!variant) return [];
    const post = postRowOf(variant, baselines.get(row.post.clientId) ?? new Map());
    if (!post.signal || post.vsBaseline === null || post.capturedAt === null) return [];
    return [
      {
        id: `performance:${row.id}`,
        kind: post.signal,
        entityType: "PostVariant",
        entityId: row.id,
        message: `${PLATFORM_LABEL[row.platform]} post ${row.post.ref} is at ${post.vsBaseline.toFixed(1)} times the account's usual engagement (${asPercent(post.engagementRate)} against ${asPercent(post.baselineRate)}).`,
        clientId: row.post.clientId,
        campaignId: row.post.campaignId,
        postId: row.post.id,
        href: resultsPath(row.post.clientId),
        action: null,
        createdAt: post.capturedAt,
      },
    ];
  });
}

/* ─── the list ──────────────────────────────────────────────────────────────────────────────── */

export async function listAlerts(
  deps: Deps,
  user: ServiceUser,
  query: DashboardQuery & ScopedQuery,
): Promise<AlertListResponse> {
  query = { ...query, viewer: await viewerOf(deps.prisma, user) };
  const [tasks, manager, jobs, held, flagged, metrics, analyses, budget, accounts, performance] =
    await Promise.all([
      taskAlerts(deps, query),
      managerAlerts(deps, query),
      publishJobAlerts(deps, query),
      heldAlerts(deps, query),
      postAlerts(deps, query),
      metricsAlerts(deps, query),
      analystAlerts(deps, query),
      budgetAlerts(deps, query),
      accountAlerts(deps, query),
      performanceAlerts(deps, query),
    ]);
  // A post a task, job or hold alert is about is already explained by that alert.
  const explained = new Set(
    [...tasks, ...jobs, ...held].flatMap((alert) => (alert.postId ? [alert.postId] : [])),
  );
  const posts = flagged.filter((alert) => !alert.postId || !explained.has(alert.postId));
  const items = [
    ...tasks,
    ...manager,
    ...jobs,
    ...held,
    ...posts,
    ...metrics,
    ...analyses,
    ...budget,
    ...accounts,
    ...performance,
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  return { items };
}
