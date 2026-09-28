import type { AgentStreamPayload, RealtimeChannel } from "@enmo/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeClock } from "../lib/clock";
import { createLogger } from "../lib/logger";
import { createAgentStream, liveAttemptKey, liveSetKey } from "./agent-stream";
import { parseEnvelope } from "./hub";

const CHANNEL: RealtimeChannel = "thread:thr_1";
const FLUSH_MS = 50;

/** A Redis whose pipelines record their commands, and a publisher that records its frames. */
function fakes(options: { redisFails?: boolean; publishFails?: boolean } = {}) {
  const commands: string[][] = [];
  const frames: AgentStreamPayload[] = [];
  const pipeline = () => {
    const batch: string[][] = [];
    const chain = {
      set: (...args: unknown[]) => (batch.push(["set", ...args.map(String)]), chain),
      sadd: (...args: unknown[]) => (batch.push(["sadd", ...args.map(String)]), chain),
      pexpire: (...args: unknown[]) => (batch.push(["pexpire", ...args.map(String)]), chain),
      del: (...args: unknown[]) => (batch.push(["del", ...args.map(String)]), chain),
      srem: (...args: unknown[]) => (batch.push(["srem", ...args.map(String)]), chain),
      exec: () => {
        if (options.redisFails) return Promise.reject(new Error("redis down"));
        commands.push(...batch);
        return Promise.resolve([]);
      },
    };
    return chain;
  };
  const deps = {
    config: { BULLMQ_PREFIX: "t", AGENT_STREAM_FLUSH_MS: FLUSH_MS },
    redis: { pipeline },
    realtime: {
      publish: () => Promise.resolve(),
      publishEphemeral: (_channel: string, _type: string, payload: AgentStreamPayload) => {
        if (options.publishFails) return Promise.reject(new Error("publish down"));
        frames.push(payload);
        return Promise.resolve();
      },
    },
    logger: createLogger({ level: "silent", name: "agent-stream-test" }),
    clock: new FakeClock("2027-02-01T10:00:00Z"),
  } as unknown as Parameters<typeof createAgentStream>[0];
  const stream = createAgentStream(deps, {
    streamId: "st_1",
    channel: CHANNEL,
    flushMs: FLUSH_MS,
    base: {
      campaignId: "cmp_1",
      taskId: "task_1",
      agent: "COPYWRITER",
      action: "write",
      postRef: "p1",
    },
  });
  return { deps, stream, commands, frames };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createAgentStream", () => {
  it("batches deltas per flush, keeps seq running across attempts, and clears the buffer on end", async () => {
    vi.useFakeTimers();
    const { deps, stream, commands, frames } = fakes();
    const { observer } = stream;

    observer.attemptStarted(1);
    observer.delta(1, { kind: "thinking", text: "Checking " });
    observer.delta(1, { kind: "thinking", text: "the hook." });
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    observer.delta(1, { kind: "text", text: '{"cap' });
    observer.attemptEnded(1, "INVALID_OUTPUT");
    observer.attemptStarted(2);
    observer.delta(2, { kind: "text", text: "{}" });
    observer.attemptEnded(2, "OK");
    await stream.close();

    expect(frames.map((f) => [f.attempt, f.seq, f.phase, f.thinking, f.text, f.outcome])).toEqual([
      [1, 0, "start", "", "", null],
      [1, 1, "delta", "Checking the hook.", "", null],
      [1, 2, "end", "", '{"cap', "INVALID_OUTPUT"],
      [2, 3, "start", "", "", null],
      [2, 4, "end", "", "{}", "OK"],
    ]);
    expect(frames[0]).toMatchObject({ streamId: "st_1", taskId: "task_1", postRef: "p1" });

    const key1 = liveAttemptKey(deps, "st_1", 1);
    const setKey = liveSetKey(deps, "cmp_1");
    expect(commands.filter(([name]) => name !== "set")).toEqual([
      ["sadd", setKey, "st_1:1"],
      ["pexpire", setKey, String(10 * 60_000)],
      ["del", key1],
      ["srem", setKey, "st_1:1"],
      ["sadd", setKey, "st_1:2"],
      ["pexpire", setKey, String(10 * 60_000)],
      ["del", liveAttemptKey(deps, "st_1", 2)],
      ["srem", setKey, "st_1:2"],
    ]);
    // The buffer holds the whole attempt so far and the seq it covers.
    const buffered = commands.filter(([name, key]) => name === "set" && key === key1);
    expect(JSON.parse(buffered.at(-1)![2]!)).toMatchObject({
      seq: 1,
      thinking: "Checking the hook.",
      text: "",
      startedAt: "2027-02-01T10:00:00.000Z",
    });
  });

  it("ends an attempt the runner left open, with no outcome", async () => {
    const { stream, frames } = fakes();
    stream.observer.attemptStarted(1);
    stream.observer.delta(1, { kind: "text", text: "{" });
    await stream.close();
    expect(frames.at(-1)).toMatchObject({ phase: "end", text: "{", outcome: null });
  });

  it("ignores deltas of another attempt and never throws when Redis or PUBLISH fail", async () => {
    for (const failing of [{ redisFails: true }, { publishFails: true }]) {
      const { stream, frames } = fakes(failing);
      expect(() => {
        stream.observer.attemptStarted(1);
        stream.observer.delta(7, { kind: "text", text: "stray" });
        stream.observer.attemptEnded(1, "OK");
      }).not.toThrow();
      await expect(stream.close()).resolves.toBeUndefined();
      expect(frames.some((frame) => frame.text === "stray")).toBe(false);
    }
  });
});

describe("parseEnvelope", () => {
  const frame = {
    campaignId: "cmp_1",
    taskId: null,
    agent: "COPYWRITER",
    action: "write",
    postRef: null,
    streamId: "st_1",
    attempt: 1,
    seq: 0,
    phase: "start",
    thinking: "",
    text: "",
    outcome: null,
  };
  const envelope = (id: string, type: string, payload: unknown) =>
    JSON.stringify({ id, channel: CHANNEL, type, payload });

  it("takes ephemeral events with an empty id only, and stored ones with a row id only", () => {
    expect(parseEnvelope(envelope("", "agent.stream", frame))).toMatchObject({ id: "" });
    expect(parseEnvelope(envelope("12", "agent.stream", frame))).toBeNull();
    const plan = { campaignId: "cmp_1", threadId: "thr_1", graphId: "g1", version: 1 };
    expect(parseEnvelope(envelope("12", "plan.proposed", plan))).toMatchObject({ id: "12" });
    expect(parseEnvelope(envelope("", "plan.proposed", plan))).toBeNull();
  });
});
