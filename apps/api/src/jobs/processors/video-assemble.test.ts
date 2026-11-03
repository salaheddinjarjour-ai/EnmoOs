import { DelayedError } from "bullmq";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Deps } from "../../deps";
import { assembleVariantVideo } from "../../orchestrator/variant-video";
import { JOB } from "../queues";
import type { QueuedJob } from "../types";
import { videoAssembleProcessor } from "./video-assemble";

vi.mock("../../orchestrator/variant-video", () => ({ assembleVariantVideo: vi.fn() }));

const assemble = vi.mocked(assembleVariantVideo);

function queued(variantId: string) {
  const moveToDelayed = vi.fn(() => Promise.resolve());
  const job: QueuedJob = {
    name: JOB.videoAssemble,
    data: { variantId, version: 1 },
    attemptsMade: 0,
    opts: { attempts: 3 },
    token: "lock",
    moveToDelayed,
  };
  return { job, moveToDelayed };
}

const ID_A = "cmvnqk3tm0006xv7r75w83791";
const ID_B = "cmvfgb6c70000mn7r7kes8lf5";

describe("videoAssembleProcessor", () => {
  beforeEach(() => assemble.mockReset());

  it("runs one ffmpeg assembly at a time and hands the next back to the queue", async () => {
    const deps = { videoAssembler: { name: "ffmpeg" } } as unknown as Deps;
    let finish = () => {};
    assemble.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const first = videoAssembleProcessor(queued(ID_A).job, deps);

    const second = queued(ID_B);
    await expect(videoAssembleProcessor(second.job, deps)).rejects.toBeInstanceOf(DelayedError);
    expect(second.moveToDelayed).toHaveBeenCalledOnce();
    expect(assemble).toHaveBeenCalledOnce();

    finish();
    await first;
    assemble.mockResolvedValueOnce();
    await videoAssembleProcessor(second.job, deps);
    expect(assemble).toHaveBeenCalledTimes(2);
  });

  it("frees the slot when an assembly fails", async () => {
    const deps = { videoAssembler: { name: "ffmpeg" } } as unknown as Deps;
    assemble.mockRejectedValueOnce(new Error("killed"));
    await expect(videoAssembleProcessor(queued(ID_A).job, deps)).rejects.toThrow("killed");
    assemble.mockResolvedValueOnce();
    await videoAssembleProcessor(queued(ID_B).job, deps);
    expect(assemble).toHaveBeenCalledTimes(2);
  });

  it("leaves another engine's jobs running side by side", async () => {
    const deps = { videoAssembler: { name: "remotion" } } as unknown as Deps;
    let finish = () => {};
    assemble.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const first = videoAssembleProcessor(queued(ID_A).job, deps);
    assemble.mockResolvedValueOnce();
    const other = queued(ID_B);
    await videoAssembleProcessor(other.job, deps);
    expect(other.moveToDelayed).not.toHaveBeenCalled();
    finish();
    await first;
  });
});
