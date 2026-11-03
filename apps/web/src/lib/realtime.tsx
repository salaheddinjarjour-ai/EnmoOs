"use client";

import {
  parseRealtimeEvent,
  RealtimeEventType,
  type AlertPayload,
  type ChatMessageDto,
  type PipelineDto,
  type PostDto,
  type PostListResponse,
} from "@enmo/shared";
import {
  hashKey,
  partialMatchKey,
  useQueryClient,
  type Query,
  type QueryCacheNotifyEvent,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { patchPipeline } from "../components/kanban/pipeline-model";
import { queryKeys } from "../hooks/query-keys";
import { foldFrame, type LiveAttempt } from "./agent-stream";
import { apiUrl } from "./api";
import { useSession } from "./auth";
import {
  effectsOf,
  patchPost,
  queryKeyId,
  upsertMessage,
  type CacheEffect,
} from "./realtime-events";
import { SESSION_QUERY_KEY } from "./session";

/*
 * Live updates (DESIGN §D "Realtime", §G). ONE EventSource per signed-in tab on
 * `${API}/v1/events`: the global channel always, plus `?threadId=` while a campaign thread is on
 * screen, so opening another thread swaps the stream rather than adding one. Each event becomes
 * cache effects (lib/realtime-events): patches land at once, invalidations are batched.
 *
 * Gaps: the newest event id seen is carried into every new stream as `?lastEventId=`, so the API
 * replays whatever was published while no stream was open (and the browser's own reconnects send
 * Last-Event-ID). The first stream starts from the session's lastEventId, read before any of the
 * page's queries, so the replay covers whatever those reads missed. A stream that opens without any
 * cursor (an API that doesn't send one, or live data cached before the session was read) can't know
 * what it missed, so it refetches the live queries instead; `resync` refetches everything.
 *
 * A thread coming on screen is the hard case. Its events from before the switch never reached this
 * tab (the old stream wasn't on its channel) and they can be older than the cursor, which global
 * events keep moving: a new brief's first Manager turns land between POST /campaigns answering and
 * the stream reconnecting. So once the new stream is open (the API subscribes before it answers),
 * the thread is read afresh, and that read must start after the open:
 *   - an invalidation that finds a query still on its first load (which TanStack Query would hand
 *     the fetch already in flight, read before the event) reads it again once that load lands;
 *   - messages the stream delivers are kept for the watched thread and merged into every fetch of
 *     it that lands afterwards, so a fetch whose read predates them can't drop them, and a patch
 *     that arrives before the first load (nothing cached to patch yet) isn't lost.
 */

export type RealtimeStatus = "connecting" | "open" | "reconnecting";

export interface LiveAlert extends AlertPayload {
  /** Event id, or a local sequence for alerts without one. */
  id: string;
  receivedAt: string;
}

const MAX_ALERTS = 20;
const INVALIDATE_BATCH_MS = 120;
const RECONNECT_BASE_MS = 2_000;
const RECONNECT_MAX_MS = 30_000;
/** Streamed messages kept for the watched thread (a PROGRESS message is one entry, however often it updates). */
const JOURNAL_MAX = 200;

/** Query roots whose data the stream keeps current. */
const LIVE_ROOTS: readonly QueryKey[] = [
  queryKeys.campaigns.all,
  queryKeys.threads.all,
  queryKeys.taskGraphs.all,
  queryKeys.posts.all,
  queryKeys.assets.all,
  queryKeys.approvals.all,
  queryKeys.calendar.all,
  queryKeys.dashboard.all,
  queryKeys.budget,
  queryKeys.agentActivity.all,
];

const POSTS_ROOT = queryKeyId(queryKeys.posts.all);

export interface StreamCallbacks {
  onStatus(status: RealtimeStatus): void;
  onAlert(alert: LiveAlert): void;
  /** The cause of alerts about this entity is gone. */
  onAlertResolved(entity: Pick<AlertPayload, "entityType" | "entityId">): void;
}

const isFirstLoad = (query: Query) =>
  query.state.data === undefined && query.state.fetchStatus === "fetching";

/** The connection itself, outside React: one EventSource at a time, reconnecting with backoff. */
export class LiveStream {
  private source: EventSource | null = null;
  private threadId: string | null = null;
  private running = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pending = new Map<string, QueryKey>();
  private alertSequence = 0;
  /** The watched thread's messages as streamed, the newest copy of each, oldest arrival first. */
  private readonly journal = new Map<string, ChatMessageDto>();
  private unsubscribeCache: (() => void) | null = null;
  private lastEventId: string | null;

  constructor(
    private readonly queryClient: QueryClient,
    private readonly callbacks: StreamCallbacks,
    /** The session's lastEventId, when the API sent one: where the first stream replays from. */
    sessionCursor: string | null = null,
  ) {
    // The cursor covers what the page reads after the session. Live data already cached (the shell
    // mounted again over earlier reads) may be older than it, so then the first stream refetches.
    this.lastEventId = sessionCursor && !this.hasLiveData() ? sessionCursor : null;
  }

  start(): void {
    this.running = true;
    this.unsubscribeCache ??= this.queryClient
      .getQueryCache()
      .subscribe((event) => this.onCacheEvent(event));
    this.callbacks.onStatus("connecting");
    this.connect();
  }

  stop(): void {
    this.running = false;
    this.close();
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.pending.clear();
    this.journal.clear();
    this.unsubscribeCache?.();
    this.unsubscribeCache = null;
  }

  setThread(threadId: string | null): void {
    if (threadId === this.threadId) return;
    this.threadId = threadId;
    this.journal.clear();
    if (this.running) this.connect();
  }

  private close(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.source?.close();
    this.source = null;
  }

  private connect(): void {
    this.close();
    const url = apiUrl("/v1/events");
    if (this.threadId) url.searchParams.set("threadId", this.threadId);
    const cursor = this.lastEventId;
    if (cursor) url.searchParams.set("lastEventId", cursor);

    // Swapping threads keeps the current status: the indicator only moves on open or error.
    const source = new EventSource(url, { withCredentials: true });
    const threadId = this.threadId;
    this.source = source;
    let sawEventId = false;
    let opened = false;

    source.onopen = () => {
      this.attempt = 0;
      this.callbacks.onStatus("open");
      if (!cursor && !sawEventId) {
        // Without a cursor the API had nothing to replay from: refetch what may have changed
        // (the thread's messages among them).
        this.refetchLive();
      } else if (!opened && threadId) {
        // The cursor only covers what this tab was subscribed to; the thread's own events from
        // before the switch may be older than it, so the thread is read afresh.
        this.scheduleInvalidate(queryKeys.threads.messages(threadId));
        this.scheduleInvalidate(queryKeys.campaigns.all);
        this.scheduleInvalidate(queryKeys.taskGraphs.all);
      }
      opened = true;
    };
    source.onerror = () => {
      if (source.readyState === EventSource.CONNECTING) {
        // The browser retries on its own (after the stream's `retry:`), sending Last-Event-ID.
        this.callbacks.onStatus("reconnecting");
        return;
      }
      // Closed for good (an HTTP error such as 401 or 503): back off and open a new stream. The
      // session may be what ended, which the session probe turns into a trip to /login.
      source.close();
      if (this.source !== source || !this.running) return;
      this.source = null;
      this.callbacks.onStatus("reconnecting");
      void this.queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
      const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** this.attempt);
      this.attempt += 1;
      this.retryTimer = setTimeout(() => this.connect(), delay);
    };

    for (const type of RealtimeEventType.options) {
      source.addEventListener(type, (event) => {
        if (this.source !== source) return;
        if (event.lastEventId) {
          this.lastEventId = event.lastEventId;
          sawEventId = true;
        }
        this.receive(type, event.data, event.lastEventId);
      });
    }
  }

  private receive(type: string, data: unknown, eventId: string): void {
    // Both failure paths below mean a frame this build can't read: refetching is always safe.
    let payload: unknown;
    try {
      payload = JSON.parse(String(data));
    } catch {
      this.refetchLive();
      return;
    }
    const parsed = parseRealtimeEvent(type, payload);
    if (!parsed.success) {
      this.refetchLive();
      return;
    }
    for (const effect of effectsOf(parsed.data)) this.apply(effect, eventId);
  }

  private apply(effect: CacheEffect, eventId: string): void {
    switch (effect.kind) {
      case "invalidate":
        this.scheduleInvalidate(effect.queryKey);
        return;
      case "upsertMessage":
        this.remember(effect.threadId, effect.message);
        this.queryClient.setQueryData<ChatMessageDto[]>(
          queryKeys.threads.messages(effect.threadId),
          (current) => (current ? upsertMessage(current, effect.message) : current),
        );
        return;
      case "patchPost":
        this.queryClient.setQueryData<PostDto>(
          queryKeys.posts.detail(effect.post.postId),
          (post) => (post ? patchPost(post, effect.post) : post),
        );
        this.queryClient.setQueriesData<PostListResponse>(
          { queryKey: queryKeys.posts.lists() },
          (current) =>
            current
              ? { items: current.items.map((post) => patchPost(post, effect.post)) }
              : current,
        );
        // The Command Center board moves the card to its new column at once.
        this.queryClient.setQueriesData<PipelineDto>(
          { queryKey: queryKeys.dashboard.pipelines() },
          (current) => (current ? patchPipeline(current, effect.post) : current),
        );
        return;
      case "setBudget":
        this.queryClient.setQueryData(queryKeys.budget, effect.budget);
        return;
      case "alert":
        this.alertSequence += 1;
        this.callbacks.onAlert({
          ...effect.alert,
          id: eventId || `local-${this.alertSequence}`,
          receivedAt: new Date().toISOString(),
        });
        return;
      case "resolveAlert":
        this.callbacks.onAlertResolved(effect.alert);
        return;
      case "agentStream": {
        const key = queryKeys.agentActivity.live(effect.frame.campaignId);
        let gap = false;
        // Nothing cached means no drawer is reading this campaign: the frame is not needed.
        this.queryClient.setQueryData<LiveAttempt[]>(key, (current) => {
          if (!current) return current;
          const folded = foldFrame(current, effect.frame, new Date().toISOString());
          gap = folded.gap;
          return folded.attempts as LiveAttempt[];
        });
        // A frame that doesn't follow on: read the buffer again (it holds everything so far).
        if (gap) this.scheduleInvalidate(key);
        return;
      }
      case "resync":
        void this.queryClient.invalidateQueries();
        return;
    }
  }

  /** Keeps a streamed message of the watched thread (the newest copy wins, as in upsertMessage). */
  private remember(threadId: string, message: ChatMessageDto): void {
    if (threadId !== this.threadId) return;
    const known = this.journal.get(message.id);
    if (known && known.updatedAt > message.updatedAt) return;
    this.journal.delete(message.id);
    this.journal.set(message.id, message);
    if (this.journal.size > JOURNAL_MAX) {
      const oldest = this.journal.keys().next().value;
      if (oldest !== undefined) this.journal.delete(oldest);
    }
  }

  /** A fetch of the watched thread landed: put back what the stream delivered that it may lack. */
  private onCacheEvent(event: QueryCacheNotifyEvent): void {
    // Our own merge below is a manual success; only fetched data needs it.
    if (event.type !== "updated" || event.action.type !== "success" || event.action.manual) return;
    const threadId = this.threadId;
    if (!threadId || this.journal.size === 0) return;
    const key = queryKeys.threads.messages(threadId);
    if (event.query.queryHash !== hashKey(key)) return;
    const streamed = [...this.journal.values()];
    this.queryClient.setQueryData<ChatMessageDto[]>(key, (current) =>
      current
        ? streamed.reduce((messages, message) => upsertMessage(messages, message), current)
        : current,
    );
  }

  private refetchLive(): void {
    for (const queryKey of LIVE_ROOTS) this.scheduleInvalidate(queryKey);
  }

  private hasLiveData(): boolean {
    const cache = this.queryClient.getQueryCache();
    const loaded = (query: Query) => query.state.data !== undefined;
    return LIVE_ROOTS.some((queryKey) => cache.findAll({ queryKey, predicate: loaded }).length > 0);
  }

  private scheduleInvalidate(queryKey: QueryKey): void {
    this.pending.set(queryKeyId(queryKey), queryKey);
    // The board's cards are PostDtos: whatever makes posts stale makes the board stale too.
    if (queryKeyId(queryKey) === POSTS_ROOT) {
      this.pending.set(
        queryKeyId(queryKeys.dashboard.pipelines()),
        queryKeys.dashboard.pipelines(),
      );
    }
    this.flushTimer ??= setTimeout(() => this.flush(), INVALIDATE_BATCH_MS);
  }

  private flush(): void {
    this.flushTimer = null;
    const keys = [...this.pending.values()];
    this.pending.clear();
    for (const queryKey of keys) {
      // A key that another one in the batch covers (the board's root under dashboard.all) would
      // cancel the refetch that one started and read the same query again.
      const covered = keys.some(
        (other) => other.length < queryKey.length && partialMatchKey(queryKey, other),
      );
      if (!covered) void this.refresh(queryKey);
    }
  }

  /**
   * Invalidates `queryKey`. A query still on its first load has nothing to refetch over, so
   * TanStack Query answers the invalidation with the load already in flight, whose read may
   * predate the event; those are read again once that load has landed.
   */
  private async refresh(queryKey: QueryKey): Promise<void> {
    const firstLoads = new Set(
      this.queryClient
        .getQueryCache()
        .findAll({ queryKey, predicate: isFirstLoad })
        .map((query) => query.queryHash),
    );
    await this.queryClient.invalidateQueries({ queryKey });
    if (firstLoads.size === 0 || !this.running) return;
    await this.queryClient.invalidateQueries({
      queryKey,
      predicate: (query) => firstLoads.has(query.queryHash),
    });
  }
}

interface RealtimeContextValue {
  status: RealtimeStatus;
  alerts: readonly LiveAlert[];
  dismissAlert: (id: string) => void;
  /** Adds the thread's channel to the stream; call the returned function to release it. */
  watchThread: (threadId: string) => () => void;
}

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  // Inside the AuthGate, which renders nothing before the session: no page query precedes it.
  const { lastEventId } = useSession();
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const [alerts, setAlerts] = useState<LiveAlert[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [stream] = useState(
    () =>
      new LiveStream(
        queryClient,
        {
          onStatus: setStatus,
          onAlert: (alert) =>
            setAlerts((current) =>
              [alert, ...current.filter((existing) => existing.id !== alert.id)].slice(
                0,
                MAX_ALERTS,
              ),
            ),
          onAlertResolved: (entity) =>
            setAlerts((current) =>
              current.filter(
                (alert) =>
                  alert.entityType !== entity.entityType || alert.entityId !== entity.entityId,
              ),
            ),
        },
        lastEventId ?? null,
      ),
  );

  useEffect(() => {
    stream.start();
    return () => stream.stop();
  }, [stream]);

  useEffect(() => stream.setThread(threadId), [stream, threadId]);

  const watchThread = useCallback((id: string) => {
    setThreadId(id);
    return () => setThreadId((current) => (current === id ? null : current));
  }, []);

  const dismissAlert = useCallback(
    (id: string) => setAlerts((current) => current.filter((alert) => alert.id !== id)),
    [],
  );

  const value = useMemo<RealtimeContextValue>(
    () => ({ status, alerts, dismissAlert, watchThread }),
    [status, alerts, dismissAlert, watchThread],
  );

  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

function useRealtime(): RealtimeContextValue {
  const context = useContext(RealtimeContext);
  if (!context) throw new Error("Realtime hooks must be used inside <RealtimeProvider>");
  return context;
}

/** Streams the thread's events while the calling component is mounted. */
export function useRealtimeThread(threadId: string | undefined): void {
  const { watchThread } = useRealtime();
  useEffect(() => (threadId ? watchThread(threadId) : undefined), [threadId, watchThread]);
}

export function useRealtimeStatus(): RealtimeStatus {
  return useRealtime().status;
}

/** Alerts received live this session (escalations, failures, budget), newest first. */
export function useLiveAlerts(): Pick<RealtimeContextValue, "alerts" | "dismissAlert"> {
  const { alerts, dismissAlert } = useRealtime();
  return { alerts, dismissAlert };
}
