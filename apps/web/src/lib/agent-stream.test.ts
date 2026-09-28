import type { AgentStreamPayload } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  ENDED_ATTEMPTS_KEPT,
  foldFrame,
  fromDto,
  mergeRead,
  type LiveAttempt,
} from "./agent-stream";

const NOW = "2027-02-01T10:00:00.000Z";

function frame(overrides: Partial<AgentStreamPayload> = {}): AgentStreamPayload {
  return {
    campaignId: "c1",
    taskId: "k1",
    agent: "COPYWRITER",
    action: "write",
    postRef: "p1",
    streamId: "st_1",
    attempt: 1,
    seq: 0,
    phase: "start",
    thinking: "",
    text: "",
    outcome: null,
    ...overrides,
  };
}

function fold(frames: readonly AgentStreamPayload[], from: readonly LiveAttempt[] = []) {
  let attempts = from;
  const gaps: number[] = [];
  for (const next of frames) {
    const folded = foldFrame(attempts, next, NOW);
    attempts = folded.attempts;
    if (folded.gap) gaps.push(next.seq);
  }
  return { attempts, gaps };
}

describe("foldFrame", () => {
  it("builds an attempt from start, deltas and end, in seq order", () => {
    const { attempts, gaps } = fold([
      frame(),
      frame({ seq: 1, phase: "delta", thinking: "Writing p1. " }),
      frame({ seq: 2, phase: "delta", thinking: "Hook first.", text: '{"cap' }),
      frame({ seq: 3, phase: "end", text: 'tion":"x"}', outcome: "OK" }),
    ]);
    expect(gaps).toEqual([]);
    expect(attempts).toEqual([
      expect.objectContaining({
        streamId: "st_1",
        attempt: 1,
        seq: 3,
        thinking: "Writing p1. Hook first.",
        text: '{"caption":"x"}',
        startedAt: NOW,
        ended: true,
        outcome: "OK",
      }),
    ]);
  });

  it("drops duplicates, and reports a gap for a skipped seq or an unknown attempt", () => {
    const started = fold([frame(), frame({ seq: 1, phase: "delta", text: "a" })]).attempts;
    const duplicate = foldFrame(started, frame({ seq: 1, phase: "delta", text: "a" }), NOW);
    expect(duplicate).toEqual({ attempts: started, gap: false });

    const skipped = foldFrame(started, frame({ seq: 3, phase: "delta", text: "c" }), NOW);
    expect(skipped).toEqual({ attempts: started, gap: true });

    const unknown = foldFrame(started, frame({ streamId: "st_2", seq: 5, phase: "delta" }), NOW);
    expect(unknown.gap).toBe(true);
  });

  it("keeps seq running across a stream's attempts", () => {
    const { attempts, gaps } = fold([
      frame(),
      frame({ seq: 1, phase: "end", text: "{}", outcome: "INVALID_OUTPUT" }),
      frame({ seq: 2, attempt: 2 }),
      frame({ seq: 3, attempt: 2, phase: "delta", text: "{" }),
    ]);
    expect(gaps).toEqual([]);
    expect(attempts.map((a) => [a.attempt, a.ended, a.outcome, a.text])).toEqual([
      [1, true, "INVALID_OUTPUT", "{}"],
      [2, false, null, "{"],
    ]);
  });

  it("keeps only the newest ended attempts", () => {
    const frames = Array.from({ length: ENDED_ATTEMPTS_KEPT + 3 }, (_, index) => [
      frame({ streamId: `st_${index}` }),
      frame({ streamId: `st_${index}`, seq: 1, phase: "end", outcome: "OK" }),
    ]).flat();
    const { attempts } = fold(frames);
    expect(attempts).toHaveLength(ENDED_ATTEMPTS_KEPT);
    expect(attempts[0]!.streamId).toBe("st_3");
  });
});

describe("mergeRead", () => {
  const dto = (seq: number, text: string) =>
    fromDto({
      streamId: "st_1",
      campaignId: "c1",
      taskId: "k1",
      agent: "COPYWRITER",
      action: "write",
      postRef: "p1",
      attempt: 1,
      seq,
      thinking: "",
      text,
      startedAt: NOW,
    });

  it("never rolls back frames the page already folded, and keeps ended attempts", () => {
    const held = [dto(5, "abcde")];
    expect(mergeRead(held, [dto(3, "abc")])).toEqual(held);
    expect(mergeRead(held, [dto(7, "abcdefg")])).toEqual([dto(7, "abcdefg")]);

    const ended: LiveAttempt = { ...dto(9, "{}"), streamId: "st_0", ended: true, outcome: "OK" };
    expect(mergeRead([ended], [dto(1, "a")])).toEqual([ended, dto(1, "a")]);
    expect(mergeRead(undefined, [dto(1, "a")])).toEqual([dto(1, "a")]);
  });
});
