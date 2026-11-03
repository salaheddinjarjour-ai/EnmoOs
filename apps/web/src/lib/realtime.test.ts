import {
  KANBAN_COLUMN_LABEL,
  KanbanColumn,
  type ChatMessageDto,
  type PipelineDto,
  type PostDto,
} from "@enmo/shared";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "../hooks/query-keys";
import { API_URL } from "./api";
import { LiveStream, type RealtimeStatus } from "./realtime";

/* The stream outside React, against a scripted EventSource. */

class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readonly url: URL;
  readonly withCredentials: boolean;
  readyState = FakeEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly listeners = new Map<string, Array<(event: MessageEvent) => void>>();

  constructor(url: string | URL, init?: EventSourceInit) {
    this.url = new URL(String(url));
    this.withCredentials = init?.withCredentials ?? false;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  open(): void {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.();
  }

  emit(type: string, payload: unknown, id: string): void {
    const event = { data: JSON.stringify(payload), lastEventId: id } as MessageEvent;
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  fail(readyState: number): void {
    this.readyState = readyState;
    this.onerror?.();
  }
}

const AT = "2027-02-01T10:00:00.000Z";
const message: ChatMessageDto = {
  id: "m2",
  threadId: "t1",
  role: "AGENT",
  agent: "MANAGER",
  author: null,
  content: "Which platforms?",
  createdAt: AT,
  updatedAt: AT,
  kind: "TEXT",
  payload: null,
};

function latest(): FakeEventSource {
  const source = FakeEventSource.instances.at(-1);
  if (!source) throw new Error("No stream was opened");
  return source;
}

describe("LiveStream", () => {
  let queryClient: QueryClient;
  let statuses: RealtimeStatus[];
  let resolved: { entityType: string; entityId: string | null }[];
  let stream: LiveStream;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeEventSource);
    FakeEventSource.instances = [];
    queryClient = new QueryClient();
    statuses = [];
    resolved = [];
    stream = new LiveStream(queryClient, {
      onStatus: (status) => statuses.push(status),
      onAlert: () => undefined,
      onAlertResolved: (entity) => resolved.push(entity),
    });
  });

  afterEach(() => {
    stream.stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("opens one credentialed stream on the global channel", () => {
    stream.start();
    const source = latest();
    expect(source.url.toString()).toBe(`${API_URL}/v1/events`);
    expect(source.withCredentials).toBe(true);
    source.open();
    expect(statuses).toEqual(["connecting", "open"]);
  });

  it("refetches the live queries when a stream opens with nothing to replay from", () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    stream.start();
    latest().open();
    vi.advanceTimersByTime(200);
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toEqual(
      expect.arrayContaining([
        JSON.stringify(queryKeys.threads.all),
        JSON.stringify(queryKeys.posts.all),
        JSON.stringify(queryKeys.budget),
      ]),
    );
  });

  it("reads the board once when that refetch makes both the posts and the dashboard stale", async () => {
    const reads: AbortSignal[] = [];
    const observer = new QueryObserver(queryClient, {
      queryKey: queryKeys.dashboard.pipeline({}),
      queryFn: ({ signal }) => {
        reads.push(signal);
        return Promise.resolve({ columns: [], total: 0, needsAttention: 0 });
      },
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveLength(1);

    stream.start();
    latest().open();
    await vi.advanceTimersByTimeAsync(200);
    // dashboard.all and the board's own root (which the posts bring along) cover the same query:
    // one read, not one that the second invalidation cancels and starts again.
    expect(reads).toHaveLength(2);
    expect(reads.every((signal) => !signal.aborted)).toBe(true);
    unsubscribe();
  });

  it("starts from the session's cursor, so the API replays what the page's reads missed", () => {
    const seeded = new LiveStream(
      queryClient,
      { onStatus: () => undefined, onAlert: () => undefined, onAlertResolved: () => undefined },
      "37",
    );
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    seeded.start();
    expect(latest().url.searchParams.get("lastEventId")).toBe("37");
    latest().open();
    vi.advanceTimersByTime(200);
    expect(invalidate).not.toHaveBeenCalled();

    // What the reads missed comes as the replay, and makes its queries stale like any event.
    latest().emit(
      "approval.created",
      { requestId: "r1", postId: "p1", campaignId: "c1", clientId: "cl1", round: 1 },
      "38",
    );
    vi.advanceTimersByTime(200);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(
      queryKeys.approvals.all,
    );

    // A stream refused and opened again starts from the newest event it saw.
    latest().fail(FakeEventSource.CLOSED);
    vi.advanceTimersByTime(2_000);
    expect(latest().url.searchParams.get("lastEventId")).toBe("38");
    seeded.stop();
  });

  it("refetches instead when live data was cached before the session's cursor was read", () => {
    // The shell mounted again over earlier reads: the cursor doesn't cover what changed since them.
    queryClient.setQueryData(queryKeys.posts.list({ status: "APPROVED" }), { items: [] });
    const seeded = new LiveStream(
      queryClient,
      { onStatus: () => undefined, onAlert: () => undefined, onAlertResolved: () => undefined },
      "37",
    );
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    seeded.start();
    expect(latest().url.searchParams.has("lastEventId")).toBe(false);
    latest().open();
    vi.advanceTimersByTime(200);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(
      queryKeys.posts.all,
    );
    seeded.stop();
  });

  it("patches the thread and carries the newest event id into the next thread's stream", () => {
    queryClient.setQueryData(queryKeys.threads.messages("t1"), [
      { ...message, id: "m1", content: "Brief" },
    ]);
    stream.setThread("t1");
    stream.start();
    const first = latest();
    expect(first.url.searchParams.get("threadId")).toBe("t1");
    first.open();
    // The opening refetch (threads.all among it) goes first, so only the switch's keys follow.
    vi.advanceTimersByTime(200);
    first.emit("message.created", { threadId: "t1", message }, "41");
    expect(
      queryClient
        .getQueryData<ChatMessageDto[]>(queryKeys.threads.messages("t1"))
        ?.map((m) => m.id),
    ).toEqual(["m1", "m2"]);

    stream.setThread("t2");
    const second = latest();
    expect(first.readyState).toBe(FakeEventSource.CLOSED);
    expect(second.url.searchParams.get("threadId")).toBe("t2");
    expect(second.url.searchParams.get("lastEventId")).toBe("41");

    // The new thread's history predates the cursor, so it is read afresh on open.
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    second.open();
    vi.advanceTimersByTime(200);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.threads.messages("t2") });
  });

  it("hands on a resolved alert's entity and refetches the open alerts", () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    stream.start();
    latest().open();
    vi.advanceTimersByTime(200);
    invalidate.mockClear();
    latest().emit(
      "alert.resolved",
      { entityType: "Client", entityId: "cl1", clientId: "cl1" },
      "52",
    );
    expect(resolved).toEqual([{ entityType: "Client", entityId: "cl1", clientId: "cl1" }]);
    vi.advanceTimersByTime(200);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(
      queryKeys.dashboard.alertLists(),
    );
  });

  it("stores budget snapshots as they arrive", () => {
    stream.start();
    latest().open();
    const budget = {
      day: "2027-02-01",
      used: 4200,
      cap: 2_000_000,
      remaining: 1_995_800,
      blockedTasks: 0,
      resetsAt: "2027-02-02T00:00:00.000Z",
    };
    latest().emit("budget.updated", budget, "7");
    expect(queryClient.getQueryData(queryKeys.budget)).toEqual(budget);
  });

  it("backs off and reopens after the stream is refused", () => {
    stream.start();
    latest().open();
    latest().fail(FakeEventSource.CLOSED);
    expect(statuses.at(-1)).toBe("reconnecting");
    expect(FakeEventSource.instances).toHaveLength(1);
    vi.advanceTimersByTime(2_000);
    expect(FakeEventSource.instances).toHaveLength(2);
    latest().fail(FakeEventSource.CLOSED);
    vi.advanceTimersByTime(2_000);
    expect(FakeEventSource.instances).toHaveLength(2);
    vi.advanceTimersByTime(2_000);
    expect(FakeEventSource.instances).toHaveLength(3);
    latest().open();
    expect(statuses.at(-1)).toBe("open");
  });

  it("lets the browser retry a dropped stream by itself", () => {
    stream.start();
    latest().open();
    latest().fail(FakeEventSource.CONNECTING);
    expect(statuses.at(-1)).toBe("reconnecting");
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});

/* ── A thread coming on screen (the "Manager is thinking" race) ─────────────────────────────── */

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const turn = (id: string, overrides: Partial<ChatMessageDto> = {}): ChatMessageDto =>
  ({
    ...message,
    id,
    createdAt: `2027-02-01T10:00:0${id.slice(1)}.000Z`,
    ...overrides,
  }) as ChatMessageDto;

describe("LiveStream on a thread that just opened", () => {
  let queryClient: QueryClient;
  let stream: LiveStream;
  let reads: Deferred<ChatMessageDto[]>[];
  let unmount: () => void;

  /** The thread page: one observer on the thread's messages, each read answered by the test. */
  function mountThread(threadId: string) {
    const observer = new QueryObserver(queryClient, {
      queryKey: queryKeys.threads.messages(threadId),
      queryFn: () => {
        const read = deferred<ChatMessageDto[]>();
        reads.push(read);
        return read.promise;
      },
      staleTime: Infinity,
    });
    unmount = observer.subscribe(() => undefined);
  }

  const cached = (threadId = "t1") =>
    queryClient
      .getQueryData<ChatMessageDto[]>(queryKeys.threads.messages(threadId))
      ?.map((m) => m.id);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeEventSource);
    FakeEventSource.instances = [];
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    reads = [];
    unmount = () => undefined;
    stream = new LiveStream(queryClient, {
      onStatus: () => undefined,
      onAlert: () => undefined,
      onAlertResolved: () => undefined,
    });
  });

  afterEach(() => {
    unmount();
    stream.stop();
    queryClient.clear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("reads the new brief's thread again after the switch, so a Manager turn it missed shows up", async () => {
    // On /brief, the global stream has seen events up to 52.
    stream.start();
    latest().open();
    latest().emit(
      "budget.updated",
      {
        day: "2027-02-01",
        used: 1,
        cap: 2,
        remaining: 1,
        blockedTasks: 0,
        resetsAt: "2027-02-02T00:00:00.000Z",
      },
      "52",
    );
    await vi.advanceTimersByTimeAsync(200);

    // POST /campaigns answered; the thread page mounts and starts its first read (which the
    // database answers before the Manager's reply, event 51 on the thread channel, lands)…
    mountThread("t1");
    expect(reads).toHaveLength(1);
    // …and the stream switches to the thread with the global cursor, which is past event 51.
    stream.setThread("t1");
    const threadStream = latest();
    expect(threadStream.url.searchParams.get("lastEventId")).toBe("52");
    threadStream.open();
    await vi.advanceTimersByTimeAsync(200);

    // The first read lands without the Manager's reply. Once it has, the thread is read again:
    // that read started after the stream was open, so it has the reply.
    reads[0]!.resolve([turn("m1", { role: "USER", agent: null })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toHaveLength(2);
    reads[1]!.resolve([turn("m1", { role: "USER", agent: null }), turn("m2")]);
    await vi.advanceTimersByTimeAsync(0);
    expect(cached()).toEqual(["m1", "m2"]);
  });

  it("keeps a turn the stream delivered while the thread's first read was in flight", async () => {
    stream.setThread("t1");
    stream.start();
    mountThread("t1");
    latest().open();
    // Nothing is cached yet, so there is nothing to patch: the turn must not be dropped.
    latest().emit("message.created", { threadId: "t1", message: turn("m2") }, "61");
    reads[0]!.resolve([turn("m1", { role: "USER", agent: null })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(cached()).toEqual(["m1", "m2"]);
  });

  it("keeps streamed turns when a refetch that predates them lands, and never an older copy", async () => {
    stream.setThread("t1");
    stream.start();
    mountThread("t1");
    reads[0]!.resolve([turn("m1", { role: "USER", agent: null })]);
    await vi.advanceTimersByTimeAsync(0);
    latest().open();
    await vi.advanceTimersByTimeAsync(200);
    expect(reads).toHaveLength(2);

    // The refetch is in flight when the Manager's plan and an update to it stream in.
    latest().emit(
      "message.created",
      { threadId: "t1", message: turn("m3", { content: "v1" }) },
      "70",
    );
    latest().emit(
      "message.updated",
      {
        threadId: "t1",
        message: turn("m3", { content: "v2", updatedAt: "2027-02-01T10:05:00.000Z" }),
      },
      "71",
    );
    reads[1]!.resolve([turn("m1", { role: "USER", agent: null }), turn("m2")]);
    await vi.advanceTimersByTimeAsync(0);
    const messages = queryClient.getQueryData<ChatMessageDto[]>(queryKeys.threads.messages("t1"));
    expect(messages?.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
    expect(messages?.at(-1)?.content).toBe("v2");

    // Leaving the thread forgets its turns: a later read of it is taken as the server says.
    stream.setThread(null);
    void queryClient.refetchQueries({ queryKey: queryKeys.threads.messages("t1") });
    reads.at(-1)!.resolve([turn("m1", { role: "USER", agent: null })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(cached()).toEqual(["m1"]);
  });
});

/* ── The Command Center board ───────────────────────────────────────────────────────────────── */

function card(id: string, overrides: Partial<PostDto> = {}): PostDto {
  return {
    id,
    campaignId: "c1",
    clientId: "cl1",
    ref: id,
    type: "REEL",
    platforms: ["INSTAGRAM"],
    status: "PENDING_APPROVAL",
    column: "APPROVAL",
    pill: "PENDING_APPROVAL",
    approved: false,
    failed: false,
    targetDate: null,
    pillar: null,
    angle: null,
    hook: null,
    copy: null,
    currentAssets: [],
    placeholderVisuals: false,
    humanEditCount: 0,
    editable: false,
    revision: 0,
    needsAttention: false,
    attentionReason: null,
    qaNotes: null,
    approvedAt: null,
    liveAt: null,
    publishing: [],
    variants: [],
    currentApproval: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

describe("LiveStream and the Command Center board", () => {
  let queryClient: QueryClient;
  let stream: LiveStream;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeEventSource);
    FakeEventSource.instances = [];
    queryClient = new QueryClient();
    stream = new LiveStream(queryClient, {
      onStatus: () => undefined,
      onAlert: () => undefined,
      onAlertResolved: () => undefined,
    });
    stream.start();
    latest().open();
  });

  afterEach(() => {
    stream.stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("moves an approved card to Scheduled at once", () => {
    const board: PipelineDto = {
      columns: KanbanColumn.options.map((column) => ({
        column,
        label: KANBAN_COLUMN_LABEL[column],
        count: column === "APPROVAL" ? 1 : 0,
        cards: column === "APPROVAL" ? [card("p1")] : [],
      })),
      total: 1,
      needsAttention: 0,
    };
    queryClient.setQueryData(queryKeys.dashboard.pipeline({ clientId: "cl1" }), board);
    latest().emit(
      "post.updated",
      {
        postId: "p1",
        campaignId: "c1",
        clientId: "cl1",
        status: "SCHEDULED",
        column: "SCHEDULED",
        pill: "SCHEDULED",
        needsAttention: false,
      },
      "90",
    );
    const patched = queryClient.getQueryData<PipelineDto>(
      queryKeys.dashboard.pipeline({ clientId: "cl1" }),
    );
    const scheduled = patched?.columns.find((column) => column.column === "SCHEDULED");
    expect(scheduled?.cards.map((post) => post.id)).toEqual(["p1"]);
    expect(scheduled?.count).toBe(1);
  });

  it("refreshes the board whenever the posts go stale (a take finished rendering)", () => {
    // The opening refetch (dashboard.all among it) goes first, so only the event's keys follow.
    vi.advanceTimersByTime(200);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    latest().emit(
      "asset.updated",
      {
        assetId: "a1",
        clientId: "cl1",
        campaignId: "c1",
        postId: "p1",
        status: "READY",
        version: 1,
        isCurrent: true,
      },
      "91",
    );
    vi.advanceTimersByTime(200);
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toContain(JSON.stringify(queryKeys.dashboard.pipelines()));
  });
});
