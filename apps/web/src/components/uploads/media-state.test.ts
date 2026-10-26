import { describe, expect, it } from "vitest";
import {
  initialMediaPhase,
  mediaLoadingMessage,
  mediaUnavailableMessage,
  nextMediaPhase,
  type MediaEvent,
  type MediaPhase,
} from "./media-state";

describe("nextMediaPhase", () => {
  it("shows loading from play, waiting and seeking, and ready once it can play", () => {
    expect(nextMediaPhase("idle", "play")).toBe("loading");
    expect(nextMediaPhase("ready", "waiting")).toBe("loading");
    expect(nextMediaPhase("ready", "seeking")).toBe("loading");
    expect(nextMediaPhase("loading", "canplay")).toBe("ready");
    expect(nextMediaPhase("loading", "playing")).toBe("ready");
    expect(nextMediaPhase("loading", "seeked")).toBe("ready");
    // Pausing while it was still starting doesn't leave a loading note hanging.
    expect(nextMediaPhase("loading", "pause")).toBe("ready");
  });

  it("fails on an error from any phase, and stays failed whatever follows", () => {
    for (const phase of ["idle", "loading", "ready", "failed"] as MediaPhase[]) {
      expect(nextMediaPhase(phase, "error")).toBe("failed");
    }
    const events: MediaEvent[] = [
      "play",
      "waiting",
      "seeking",
      "canplay",
      "playing",
      "seeked",
      "pause",
    ];
    for (const event of events) expect(nextMediaPhase("failed", event)).toBe("failed");
  });

  it("starts loading when the player plays by itself, quiet otherwise", () => {
    expect(initialMediaPhase(true)).toBe("loading");
    expect(initialMediaPhase(false)).toBe("idle");
  });
});

describe("the sentences", () => {
  it("say plainly that the file can't be opened and may have been removed", () => {
    expect(mediaUnavailableMessage("recording")).toBe(
      "This recording can't be opened. It may have been removed.",
    );
    expect(mediaUnavailableMessage("clip")).toBe(
      "This clip can't be opened. It may have been removed.",
    );
    expect(mediaLoadingMessage("recording")).toBe("Loading the recording…");
  });
});
