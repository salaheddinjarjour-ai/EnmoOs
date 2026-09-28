import { randomUUID } from "node:crypto";
import {
  RESPONSE_TEXT_CAP,
  THINKING_TEXT_CAP,
  type AgentRunObserver,
  type LlmDelta,
} from "@enmo/agents";
import {
  AgentLiveAttemptDto,
  threadChannel,
  type AgentName,
  type AgentStreamPayload,
  type AgentStreamPhase,
  type RealtimeChannel,
  type RunOutcome,
} from "@enmo/shared";
import type { Deps } from "../deps";

/*
 * What an agent is thinking and writing, live (DESIGN §G "activity drawer"). One stream per
 * runAgentFor call: the runner's observer collects the deltas and every AGENT_STREAM_FLUSH_MS sends
 * what arrived as one ephemeral agent.stream frame on the campaign's thread channel. Each frame's
 * text is also folded into a Redis key per attempt (with a TTL), and the campaign's set of live
 * attempts names them, so a page that opens mid-attempt reads the text so far from
 * GET /v1/campaigns/:id/agent-streams and continues from its `seq`. A finished attempt leaves the
 * set: its full text is the AgentRun row.
 *
 * Watching is best effort from start to end: no lookup, Redis write or PUBLISH failure reaches the
 * run, and a Redis that stops answering holds it up by AGENT_STREAM_WRITE_TIMEOUT_MS at most. Frames
 * of one stream go out in order (one promise chain on one connection).
 */

/** A live attempt's key, and the campaign's set, expire this long after their last write. */
export const AGENT_STREAM_TTL_MS = 10 * 60_000;
/** The longest one live write, or close(), waits on Redis. */
export const AGENT_STREAM_WRITE_TIMEOUT_MS = 2_000;

export interface AgentStreamSubject {
  agent: AgentName;
  action: string;
}

export interface AgentStreamContext {
  taskId: string | null;
  campaignId: string | null;
}

export interface AgentStream {
  observer: AgentRunObserver;
  /** Ends an attempt the runner left open (it threw before reporting one) and drains the writes. */
  close(): Promise<void>;
}

type StreamDeps = Pick<Deps, "config" | "prisma" | "redis" | "realtime" | "logger" | "clock">;

function keyPrefix(deps: Pick<Deps, "config">): string {
  return `${deps.config.BULLMQ_PREFIX}:agent-stream`;
}

export function liveAttemptKey(
  deps: Pick<Deps, "config">,
  streamId: string,
  attempt: number,
): string {
  return `${keyPrefix(deps)}:${streamId}:${attempt}`;
}

export function liveSetKey(deps: Pick<Deps, "config">, campaignId: string): string {
  return `${keyPrefix(deps)}:live:${campaignId}`;
}

/** The set's member for one attempt: `<streamId>:<attempt>`. */
function liveMember(streamId: string, attempt: number): string {
  return `${streamId}:${attempt}`;
}

export function newStreamId(): string {
  return `st_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

/** The post a run is about: its task's post, else the `post.ref` its input names. */
function postRefOfInput(input: unknown): string | null {
  if (typeof input !== "object" || input === null || !("post" in input)) return null;
  const post = (input as { post: unknown }).post;
  if (typeof post !== "object" || post === null || !("ref" in post)) return null;
  const ref = (post as { ref: unknown }).ref;
  return typeof ref === "string" ? ref : null;
}

/**
 * Opens a stream for one run, or null when there is nothing to show it on: streaming is off
 * (AGENT_STREAM_FLUSH_MS=0), the run has no campaign (the weekly Analyst) or its thread can't be
 * read.
 */
export async function openAgentStream(
  deps: StreamDeps,
  subject: AgentStreamSubject,
  context: AgentStreamContext,
  input: unknown,
): Promise<AgentStream | null> {
  const flushMs = deps.config.AGENT_STREAM_FLUSH_MS;
  const { campaignId } = context;
  if (flushMs === 0 || campaignId === null) return null;

  let threadId: string;
  let postRef: string | null;
  try {
    const [thread, task] = await Promise.all([
      deps.prisma.chatThread.findUnique({ where: { campaignId }, select: { id: true } }),
      context.taskId
        ? deps.prisma.agentTask.findUnique({
            where: { id: context.taskId },
            select: { post: { select: { ref: true } } },
          })
        : null,
    ]);
    if (!thread) return null;
    threadId = thread.id;
    postRef = task?.post?.ref ?? postRefOfInput(input);
  } catch (error) {
    deps.logger.warn({ err: error, campaignId }, "agent stream: could not read its thread");
    return null;
  }

  return createAgentStream(deps, {
    streamId: newStreamId(),
    channel: threadChannel(threadId),
    flushMs,
    base: { campaignId, taskId: context.taskId, ...subject, postRef },
  });
}

interface StreamSetup {
  streamId: string;
  channel: RealtimeChannel;
  flushMs: number;
  base: Pick<AgentStreamPayload, "campaignId" | "taskId" | "agent" | "action" | "postRef">;
}

interface OpenAttempt {
  attempt: number;
  startedAt: string;
  thinking: string;
  text: string;
  /** Arrived since the last frame. */
  pendingThinking: string;
  pendingText: string;
  timer: NodeJS.Timeout | null;
}

/** Appends `piece` to `current` without passing `cap`; returns what fitted. */
function fit(current: string, piece: string, cap: number): string {
  return piece.slice(0, Math.max(0, cap - current.length));
}

export function createAgentStream(deps: StreamDeps, setup: StreamSetup): AgentStream {
  const { streamId, channel, flushMs, base } = setup;
  const campaignId = base.campaignId;
  const setKey = liveSetKey(deps, campaignId);
  let seq = 0;
  let open: OpenAttempt | null = null;
  let chain: Promise<void> = Promise.resolve();
  let warned = false;

  const enqueue = (work: () => Promise<unknown>) => {
    chain = chain
      .then(() => within(work(), AGENT_STREAM_WRITE_TIMEOUT_MS))
      .then(
        () => undefined,
        (error: unknown) => {
          if (warned) return;
          warned = true;
          deps.logger.warn({ err: error, streamId }, "agent stream: a live write failed");
        },
      );
  };

  const frame = (
    attempt: OpenAttempt,
    phase: AgentStreamPhase,
    outcome: RunOutcome | null,
  ): AgentStreamPayload => {
    const payload: AgentStreamPayload = {
      ...base,
      streamId,
      attempt: attempt.attempt,
      seq,
      phase,
      thinking: attempt.pendingThinking,
      text: attempt.pendingText,
      outcome,
    };
    seq += 1;
    attempt.pendingThinking = "";
    attempt.pendingText = "";
    return payload;
  };

  const snapshot = (attempt: OpenAttempt, lastSeq: number): AgentLiveAttemptDto => ({
    ...base,
    streamId,
    attempt: attempt.attempt,
    seq: lastSeq,
    thinking: attempt.thinking,
    text: attempt.text,
    startedAt: attempt.startedAt,
  });

  /** Folds the pending text into the attempt's key, then publishes it, in that order. */
  const sendDelta = (attempt: OpenAttempt, phase: "start" | "delta") => {
    if (attempt.timer) clearTimeout(attempt.timer);
    attempt.timer = null;
    const payload = frame(attempt, phase, null);
    const stored = JSON.stringify(snapshot(attempt, payload.seq));
    const key = liveAttemptKey(deps, streamId, attempt.attempt);
    const member = liveMember(streamId, attempt.attempt);
    enqueue(async () => {
      const writes = deps.redis.pipeline().set(key, stored, "PX", AGENT_STREAM_TTL_MS);
      if (phase === "start") writes.sadd(setKey, member).pexpire(setKey, AGENT_STREAM_TTL_MS);
      await writes.exec();
      await deps.realtime.publishEphemeral(channel, "agent.stream", payload);
    });
  };

  const end = (attempt: OpenAttempt, outcome: RunOutcome | null) => {
    if (attempt.timer) clearTimeout(attempt.timer);
    attempt.timer = null;
    open = null;
    const payload = frame(attempt, "end", outcome);
    const key = liveAttemptKey(deps, streamId, attempt.attempt);
    const member = liveMember(streamId, attempt.attempt);
    enqueue(async () => {
      await deps.redis.pipeline().del(key).srem(setKey, member).exec();
      await deps.realtime.publishEphemeral(channel, "agent.stream", payload);
    });
  };

  const observer: AgentRunObserver = {
    streamId,
    attemptStarted(attempt) {
      if (open) end(open, null);
      open = {
        attempt,
        startedAt: deps.clock.now().toISOString(),
        thinking: "",
        text: "",
        pendingThinking: "",
        pendingText: "",
        timer: null,
      };
      sendDelta(open, "start");
    },
    delta(attempt, delta: LlmDelta) {
      const current = open;
      if (!current || current.attempt !== attempt || !delta.text) return;
      if (delta.kind === "thinking") {
        const piece = fit(current.thinking, delta.text, THINKING_TEXT_CAP);
        current.thinking += piece;
        current.pendingThinking += piece;
      } else {
        const piece = fit(current.text, delta.text, RESPONSE_TEXT_CAP);
        current.text += piece;
        current.pendingText += piece;
      }
      if (current.timer || (!current.pendingThinking && !current.pendingText)) return;
      current.timer = setTimeout(() => {
        if (open === current) sendDelta(current, "delta");
      }, flushMs);
      current.timer.unref();
    },
    attemptEnded(attempt, outcome) {
      if (open?.attempt === attempt) end(open, outcome);
    },
  };

  return {
    observer,
    async close() {
      if (open) end(open, null);
      await within(chain, AGENT_STREAM_WRITE_TIMEOUT_MS).catch(() => undefined);
    },
  };
}

/** GET /v1/campaigns/:id/agent-streams: the campaign's attempts in flight, oldest first. */
export async function listLiveAttempts(
  deps: Pick<Deps, "config" | "redis">,
  campaignId: string,
): Promise<AgentLiveAttemptDto[]> {
  const setKey = liveSetKey(deps, campaignId);
  const members = await deps.redis.smembers(setKey);
  if (members.length === 0) return [];
  const keys = members.map((member) => {
    const at = member.lastIndexOf(":");
    return liveAttemptKey(deps, member.slice(0, at), Number(member.slice(at + 1)));
  });
  const values = await deps.redis.mget(...keys);
  const live: AgentLiveAttemptDto[] = [];
  const gone: string[] = [];
  values.forEach((value, index) => {
    const parsed = value === null ? null : AgentLiveAttemptDto.safeParse(safeJson(value));
    if (parsed?.success && parsed.data.campaignId === campaignId) live.push(parsed.data);
    else gone.push(members[index]!);
  });
  // Attempts whose key expired (a worker died mid-call) leave the set here.
  if (gone.length > 0) await deps.redis.srem(setKey, ...gone);
  return live.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

/** Rejects when `promise` hasn't settled within `ms`; the promise itself runs on regardless. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer from Redis within ${ms}ms`)), ms);
  });
  promise.catch(() => undefined);
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
