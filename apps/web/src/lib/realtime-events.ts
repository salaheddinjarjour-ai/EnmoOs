import {
  COPY_EDITABLE_STATUSES,
  postPlacement,
  type AlertPayload,
  type AgentStreamPayload,
  type AlertResolvedPayload,
  type BudgetDto,
  type ChatMessageDto,
  type PostDto,
  type PostUpdatedPayload,
  type RealtimeEvent,
} from "@enmo/shared";
import type { QueryKey } from "@tanstack/react-query";
import { PHASE2_ROOT, queryKeys } from "../hooks/query-keys";

/*
 * What each realtime event (DESIGN §D) does to the TanStack Query cache, as plain data so it can be
 * tested without a browser. lib/realtime.tsx applies the effects: patches land immediately, and
 * invalidations are batched so a burst of task transitions refetches each query once.
 */

export type CacheEffect =
  | { kind: "invalidate"; queryKey: QueryKey }
  | { kind: "upsertMessage"; threadId: string; message: ChatMessageDto }
  | { kind: "patchPost"; post: PostUpdatedPayload }
  | { kind: "setBudget"; budget: BudgetDto }
  | { kind: "alert"; alert: AlertPayload }
  | { kind: "resolveAlert"; alert: AlertResolvedPayload }
  | { kind: "agentStream"; frame: AgentStreamPayload }
  | { kind: "resync" };

const invalidate = (queryKey: QueryKey): CacheEffect => ({ kind: "invalidate", queryKey });

/** Message kinds that move the campaign along (status, clarify count, latest plan). */
function messageEffects(message: ChatMessageDto): CacheEffect[] {
  switch (message.kind) {
    case "PROGRESS":
      // Upserted on every task transition: the payload carries the counts the feed draws.
      return [];
    case "TEXT":
      return [invalidate(queryKeys.campaigns.all)];
    case "CLARIFY":
    case "BRIEF":
      // The Manager answered: an open alert about a step of its that failed is closed.
      return [invalidate(queryKeys.campaigns.all), invalidate(queryKeys.dashboard.alertLists())];
    case "PLAN":
      // A new version supersedes the previous one's card, and closes a failed planning's alert.
      return [
        invalidate(queryKeys.campaigns.all),
        invalidate(queryKeys.taskGraphs.all),
        invalidate(queryKeys.dashboard.alertLists()),
      ];
    case "POST_CARD":
      return [
        invalidate(queryKeys.campaigns.all),
        invalidate(queryKeys.posts.all),
        invalidate(queryKeys.approvals.all),
      ];
    case "ESCALATION":
      return [invalidate(queryKeys.campaigns.all), invalidate(queryKeys.posts.all)];
  }
}

export function effectsOf(event: RealtimeEvent): CacheEffect[] {
  switch (event.type) {
    case "message.created":
    case "message.updated":
      return [
        { kind: "upsertMessage", threadId: event.payload.threadId, message: event.payload.message },
        ...messageEffects(event.payload.message),
      ];
    case "agent.status":
      // A task that finishes has stored its attempts; the activity drawer lists them.
      return [
        invalidate(queryKeys.campaigns.tasks(event.payload.campaignId)),
        invalidate(queryKeys.agentActivity.runs(event.payload.campaignId)),
      ];
    case "agent.stream":
      // Folded into the live attempts only while a drawer holds them; an attempt's end means its
      // AgentRun row now exists.
      return event.payload.phase === "end"
        ? [
            { kind: "agentStream", frame: event.payload },
            invalidate(queryKeys.agentActivity.runs(event.payload.campaignId)),
          ]
        : [{ kind: "agentStream", frame: event.payload }];
    case "plan.proposed":
      return [
        invalidate(queryKeys.campaigns.detail(event.payload.campaignId)),
        invalidate(queryKeys.campaigns.lists()),
        invalidate(queryKeys.taskGraphs.all),
      ];
    case "post.updated":
      // The calendar's ghost slots show the planned post's status and hook; the Command Center's
      // kanban and growth tiles count posts by status (live, scored), and its alerts list flagged
      // and failed posts. The Strategist marks the learnings it acted on applied in the
      // transaction that sets its posts' angles, and those post updates are the only event it
      // sends, so the learnings feed's APPLIED badges follow them.
      return [
        { kind: "patchPost", post: event.payload },
        invalidate(queryKeys.posts.all),
        invalidate(queryKeys.calendar.all),
        invalidate(queryKeys.dashboard.pipelines()),
        invalidate(queryKeys.dashboard.growths()),
        invalidate(queryKeys.dashboard.learningLists()),
        invalidate(queryKeys.dashboard.alertLists()),
      ];
    case "scores.updated":
      // Scores only show in the growth tiles' weekly series.
      return [invalidate(queryKeys.dashboard.growths())];
    case "asset.updated":
      // Cards read PostDto.currentAssets; the Vault lists and lineages read the assets; calendar
      // items show the post's first current take. The Lab's client column counts current takes,
      // which only a new take (created QUEUED) or one that stopped being current changes; a batch
      // render's other steps would refetch the client list in every tab for nothing.
      return [
        invalidate(queryKeys.posts.all),
        invalidate(queryKeys.assets.all),
        invalidate(queryKeys.calendar.all),
        ...(event.payload.status === "QUEUED" || !event.payload.isCurrent
          ? [invalidate(queryKeys.clients.lists())]
          : []),
      ];
    case "publish.updated":
      // Cards read PostDto.publishing; the calendar places the job on its day; a failed job is an
      // alert on the Command Center.
      return [
        invalidate(queryKeys.posts.all),
        invalidate(queryKeys.calendar.all),
        invalidate(queryKeys.dashboard.alertLists()),
      ];
    case "approval.created":
    case "approval.resolved":
      // The growth tiles' approval pass rate counts resolved rounds.
      return [
        invalidate(queryKeys.approvals.all),
        invalidate(queryKeys.posts.all),
        invalidate(queryKeys.dashboard.growths()),
      ];
    case "alert":
      return [
        { kind: "alert", alert: event.payload },
        event.payload.kind === "budget"
          ? invalidate(queryKeys.budget)
          : invalidate(queryKeys.posts.all),
        invalidate(queryKeys.campaigns.all),
        invalidate(queryKeys.dashboard.alertLists()),
      ];
    case "alert.resolved":
      // Its live alert goes, and the open list with it: a resolved alert never comes back.
      return [
        { kind: "resolveAlert", alert: event.payload },
        invalidate(queryKeys.dashboard.alertLists()),
      ];
    case "learning.created":
      // A new weekly report: the learnings feed, and the growth tiles' score series with it.
      return [
        invalidate(queryKeys.dashboard.learningLists()),
        invalidate(queryKeys.dashboard.growths()),
      ];
    case "budget.updated":
      return [{ kind: "setBudget", budget: event.payload }];
    case "entity.updated": {
      // Phase 2: every query under the entity's root. A client's answer also shows on the posts
      // it is about, and a changed profile (logo, site, skill) on the client itself. The Lab's
      // client column counts the shelf, so an upload refreshes the client list too.
      const { entity } = event.payload;
      return [
        invalidate(PHASE2_ROOT[entity]),
        ...(entity === "clientReview"
          ? [invalidate(queryKeys.approvals.all), invalidate(queryKeys.posts.all)]
          : []),
        ...(entity === "clientProfile" ? [invalidate(["clients"])] : []),
        ...(entity === "upload" ? [invalidate(queryKeys.clients.lists())] : []),
      ];
    }
    case "resync":
      return [{ kind: "resync" }];
  }
}

/* ── Cache patches, shared by live events and mutations ─────────────────────────────────────── */

/** Server order: createdAt, then id (both ascending). */
function compareMessages(a: ChatMessageDto, b: ChatMessageDto): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Inserts or replaces `message` by id, keeping the thread in server order. */
export function upsertMessage(
  messages: readonly ChatMessageDto[],
  message: ChatMessageDto,
): ChatMessageDto[] {
  const index = messages.findIndex((existing) => existing.id === message.id);
  if (index >= 0) {
    // An older copy (a replayed or reordered event) never overwrites a newer one.
    if (messages[index]!.updatedAt > message.updatedAt) return [...messages];
    const next = [...messages];
    next[index] = message;
    return next;
  }
  return [...messages, message].sort(compareMessages);
}

/** Applies a post.updated payload to a cached PostDto (the refetch then fills in the rest). */
export function patchPost(post: PostDto, update: PostUpdatedPayload): PostDto {
  if (post.id !== update.postId) return post;
  const failed = update.status === "FAILED";
  return {
    ...post,
    status: update.status,
    column: update.column,
    pill: update.pill,
    needsAttention: update.needsAttention,
    failed,
    approved: failed ? post.approved : postPlacement(update.status).approved,
    // Only the refetch can say a post became editable (it knows the tasks); leaving it can't wait.
    editable: post.editable && COPY_EDITABLE_STATUSES.includes(update.status),
  };
}

/** A stable identity for a query key, so a batch invalidates each key once. */
export function queryKeyId(queryKey: QueryKey): string {
  return JSON.stringify(queryKey);
}
