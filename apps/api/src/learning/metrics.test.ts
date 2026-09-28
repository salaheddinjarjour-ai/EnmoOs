import { describe, expect, it } from "vitest";
import { DAY_MS, HOUR_MS } from "../lib/clock";
import {
  CAPTURE_GRACE_MS,
  CAPTURE_RETRY_TOKENS,
  captureWindow,
  nextCaptureTry,
  type CaptureJobState,
} from "./metrics";

/** A lookup answering each try's state from `states` (the plain id first, then each token). */
function lookup(states: readonly CaptureJobState[]) {
  const asked: (string | null)[] = [];
  const stateOf = (requeue: string | null) => {
    asked.push(requeue);
    return Promise.resolve(states[asked.length - 1] ?? null);
  };
  return { asked, stateOf };
}

describe("nextCaptureTry", () => {
  it("queues a checkpoint never queued under its plain id", async () => {
    const { asked, stateOf } = lookup([null]);
    expect(await nextCaptureTry(stateOf)).toEqual({ kind: "queue", requeue: null });
    expect(asked).toEqual([null]);
  });

  it("leaves a try that is waiting or running alone", async () => {
    for (const state of ["waiting", "active", "delayed", "prioritized"]) {
      expect(await nextCaptureTry(lookup([state]).stateOf)).toEqual({ kind: "pending" });
      expect(await nextCaptureTry(lookup(["failed", state]).stateOf)).toEqual({
        kind: "pending",
      });
    }
  });

  it("queues the next token after tries that failed or ended without a capture", async () => {
    expect(await nextCaptureTry(lookup(["failed"]).stateOf)).toEqual({
      kind: "queue",
      requeue: CAPTURE_RETRY_TOKENS[0],
    });
    expect(await nextCaptureTry(lookup(["completed", "failed"]).stateOf)).toEqual({
      kind: "queue",
      requeue: CAPTURE_RETRY_TOKENS[1],
    });
  });

  it("gives up once every token has been tried", async () => {
    const tries = CAPTURE_RETRY_TOKENS.length + 1;
    const { asked, stateOf } = lookup(Array.from({ length: tries }, () => "failed"));
    expect(await nextCaptureTry(stateOf)).toEqual({ kind: "exhausted" });
    expect(asked).toEqual([null, ...CAPTURE_RETRY_TOKENS]);
  });
});

describe("captureWindow", () => {
  it("spans from the youngest checkpoint (a story's 20h) back past the oldest plus the grace", () => {
    const now = new Date("2027-03-20T00:00:00Z");
    const window = captureWindow([24, 72, 168], now);
    expect(window.to).toEqual(new Date(now.getTime() - 20 * HOUR_MS));
    expect(window.from).toEqual(new Date(now.getTime() - 168 * HOUR_MS - CAPTURE_GRACE_MS));
    expect(CAPTURE_GRACE_MS).toBe(7 * DAY_MS);
  });

  it("follows a longer configured checkpoint", () => {
    const now = new Date("2027-03-20T00:00:00Z");
    expect(captureWindow([24, 72, 168, 720], now).from).toEqual(
      new Date(now.getTime() - 720 * HOUR_MS - CAPTURE_GRACE_MS),
    );
  });
});
