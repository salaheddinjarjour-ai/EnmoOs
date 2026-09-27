import { afterEach, describe, expect, it, vi } from "vitest";
import type { Deps } from "../../deps";
import { checkAccountTokens } from "../../publishing/tokens";
import { refreshTikTokTokens } from "../../publishing/tiktok-tokens";
import { tickTokensProcessor } from "./tick-tokens";

vi.mock("../../publishing/tokens", () => ({ checkAccountTokens: vi.fn() }));
vi.mock("../../publishing/tiktok-tokens", () => ({ refreshTikTokTokens: vi.fn() }));

/*
 * tick.tokens runs the Meta check and the TikTok refresh side by side: one failing never keeps the
 * other from running, and no failure goes unseen, even when both fail.
 */

const job = { name: "tick.tokens", data: {}, attemptsMade: 0, opts: { attempts: 1 } };

function depsWithLogger() {
  const error = vi.fn();
  return { deps: { logger: { error } } as unknown as Deps, error };
}

afterEach(() => {
  vi.mocked(checkAccountTokens).mockReset();
  vi.mocked(refreshTikTokTokens).mockReset();
});

describe("tickTokensProcessor", () => {
  it("reports both parts when they succeed", async () => {
    vi.mocked(checkAccountTokens).mockResolvedValue({ checked: 2 } as never);
    vi.mocked(refreshTikTokTokens).mockResolvedValue({ refreshed: 1 } as never);
    const { deps, error } = depsWithLogger();
    await expect(tickTokensProcessor(job, deps)).resolves.toEqual({
      meta: { checked: 2 },
      tiktok: { refreshed: 1 },
    });
    expect(error).not.toHaveBeenCalled();
  });

  it("still refreshes TikTok when the Meta check fails, and fails with the Meta error", async () => {
    const metaDown = new Error("Graph API unreachable");
    vi.mocked(checkAccountTokens).mockRejectedValue(metaDown);
    vi.mocked(refreshTikTokTokens).mockResolvedValue({ refreshed: 1 } as never);
    const { deps, error } = depsWithLogger();
    await expect(tickTokensProcessor(job, deps)).rejects.toBe(metaDown);
    expect(refreshTikTokTokens).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith({ err: metaDown }, expect.stringContaining("Meta"));
  });

  it("logs and throws both errors when both parts fail", async () => {
    const metaDown = new Error("Graph API unreachable");
    const tiktokDown = new Error("deadlock detected in renewLocked");
    vi.mocked(checkAccountTokens).mockRejectedValue(metaDown);
    vi.mocked(refreshTikTokTokens).mockRejectedValue(tiktokDown);
    const { deps, error } = depsWithLogger();
    const failure = await tickTokensProcessor(job, deps).then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(failure).toBeInstanceOf(AggregateError);
    expect((failure as AggregateError).errors).toEqual([metaDown, tiktokDown]);
    expect(error).toHaveBeenCalledWith({ err: tiktokDown }, expect.stringContaining("TikTok"));
    expect(error).toHaveBeenCalledWith({ err: metaDown }, expect.stringContaining("Meta"));
  });
});
