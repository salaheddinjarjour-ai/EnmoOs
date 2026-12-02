import { CapabilitiesResponse } from "@enmo/shared";
import { focusManager, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import {
  fetchRuntimeCapabilities,
  modeChips,
  modeSummary,
  runtimeProblem,
  runtimeView,
  RUNTIME_QUERY_KEY,
} from "./capabilities";
import { makeQueryClient } from "./query-client";

function capabilities(overrides: Partial<CapabilitiesResponse> = {}): CapabilitiesResponse {
  return {
    llm: { provider: "mock", model: "mock" },
    visual: { provider: "mock" },
    videoAssembly: "noop",
    publish: { mode: "dry-run" },
    tiktok: { configured: false, audited: false },
    design: { available: false, origin: null },
    storage: { driver: "local", footagePrivate: true },
    transcription: { provider: "mock" },
    pipelineActions: ["write", "direct", "adapt", "qa"],
    integrations: { anthropic: false, meta: false, tiktok: false, higgsfield: false, r2: false },
    dailyTokenCap: 2_000_000,
    ...overrides,
  };
}

const LIVE = capabilities({
  llm: { provider: "anthropic", model: "claude-sonnet-5" },
  visual: { provider: "higgsfield" },
  videoAssembly: "ffmpeg",
  publish: { mode: "live" },
  tiktok: { configured: true, audited: true },
  transcription: { provider: "openai" },
});

describe("modeChips", () => {
  it("puts the simulated modes first, then what falls short", () => {
    expect(modeChips(capabilities()).map((chip) => [chip.kind, chip.label])).toEqual([
      ["simulated", "Test agents"],
      ["simulated", "Placeholder images"],
      ["simulated", "Dry run"],
      ["simulated", "Sample transcripts"],
      ["limited", "First clip only"],
      ["limited", "TikTok private"],
    ]);
  });

  it("says transcripts are samples until a transcription service is set", () => {
    const sample = modeChips(capabilities()).find((chip) => chip.id === "transcription");
    expect(sample?.description).toContain("TRANSCRIPTION_PROVIDER");
    expect(sample?.description).toContain("not what was said");
    expect(modeChips(LIVE).map((chip) => chip.id)).not.toContain("transcription");
    // Everything else real, the transcripts alone still make the runtime Simulated.
    expect(modeSummary(modeChips({ ...LIVE, transcription: { provider: "mock" } }))).toBe(
      "simulated",
    );
  });

  it("names the real visual provider, and drops the limits once they are lifted", () => {
    expect(modeChips(LIVE).map((chip) => [chip.kind, chip.label])).toEqual([
      ["provider", "Higgsfield"],
    ]);
  });

  it("names Remotion when it renders the reels, and drops the first-clip limit", () => {
    const chips = modeChips({ ...LIVE, videoAssembly: "remotion" });
    expect(chips.map((chip) => [chip.id, chip.kind, chip.label])).toEqual([
      ["visual", "provider", "Higgsfield"],
      ["video", "provider", "Motion · Remotion"],
    ]);
    expect(modeSummary(chips)).toBeNull();
    const mocked = modeChips(capabilities({ videoAssembly: "remotion" }));
    expect(mocked.map((chip) => chip.label)).toContain("Motion · Remotion");
    expect(mocked.map((chip) => chip.label)).not.toContain("First clip only");
  });

  it("flags TikTok until the app is audited, whether or not it is configured", () => {
    const chips = modeChips({ ...LIVE, tiktok: { configured: true, audited: false } });
    expect(chips.map((chip) => chip.id)).toEqual(["visual", "tiktok"]);
  });
});

describe("runtimeView", () => {
  afterEach(() => focusManager.setFocused(undefined));

  it("calls a failed first attempt a failure while its retry waits, which a hidden tab holds", async () => {
    // Developer > Status kept its skeletons for as long as TanStack Query held the retry.
    focusManager.setFocused(false);
    const client = makeQueryClient();
    const observer = new QueryObserver(client, {
      queryKey: RUNTIME_QUERY_KEY,
      queryFn: () => Promise.reject(new ApiError(503, "UNAVAILABLE", "Try again shortly")),
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 1300));
    const result = observer.getCurrentResult();
    unsubscribe();
    client.clear();
    expect(result.isPending).toBe(true);
    expect(result.fetchStatus).toBe("paused");
    expect(runtimeView(result)).toBe("failed");
  });

  it("is loading before the first answer, and ready once there is one", () => {
    const idle = { fetchStatus: "idle" } as const;
    expect(runtimeView({ data: undefined, isError: false, failureCount: 0, ...idle })).toBe(
      "loading",
    );
    expect(runtimeView({ data: undefined, isError: true, failureCount: 1, ...idle })).toBe(
      "failed",
    );
    // A refetch that fails later keeps what was read.
    expect(runtimeView({ data: capabilities(), isError: true, failureCount: 1, ...idle })).toBe(
      "ready",
    );
  });

  it("waits out an automatic retry that is running, so one dropped request isn't an outage", () => {
    // A visible tab retries a second later: no amber line on the Command Center for that second.
    const retrying = { data: undefined, isError: false, failureCount: 1 } as const;
    expect(runtimeView({ ...retrying, fetchStatus: "fetching" })).toBe("loading");
    expect(runtimeView({ ...retrying, fetchStatus: "paused" })).toBe("failed");
  });
});

describe("an older API", () => {
  it("still reads its answer, which says nothing of transcripts", () => {
    const { transcription: _, ...older } = capabilities();
    const parsed = CapabilitiesResponse.parse(older);
    expect(modeChips(parsed).map((chip) => chip.id)).not.toContain("transcription");
  });
});

describe("fetchRuntimeCapabilities", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives up on an answer that never comes, so the cards can say so and try again", async () => {
    // A request held behind the web app's proxy (the API restarting, say) never settles by itself,
    // and every card shares that one request.
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      });
    });
    await expect(fetchRuntimeCapabilities(undefined, 50)).rejects.toMatchObject({
      code: "NETWORK",
    });
  });

  it("still lets the query cancel it", async () => {
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error));
      });
    });
    const query = new AbortController();
    const pending = fetchRuntimeCapabilities(query.signal, 60_000);
    query.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("runtimeProblem", () => {
  it("says what went wrong, and that an answer it can't read may be a version mismatch", () => {
    const drift = CapabilitiesResponse.safeParse({ llm: { provider: "mock", model: "mock" } });
    expect(drift.success).toBe(false);
    expect(runtimeProblem(drift.error)).toBe(
      "The API answered in a form this version of the web app can't read. The two may be on different versions: deploy them together.",
    );
    expect(runtimeProblem(new ApiError(0, "NETWORK", "Can't reach the API."))).toBe(
      "Can't reach the API.",
    );
    expect(runtimeProblem(new ApiError(503, "UNAVAILABLE", "Try again shortly"))).toBe(
      "The API didn't say how it runs (it answered 503).",
    );
    expect(runtimeProblem(null)).toBe("The API didn't say how it runs.");
  });
});

describe("modeSummary", () => {
  it("says Simulated while anything is, else Limited, else nothing", () => {
    expect(modeSummary(modeChips(capabilities()))).toBe("simulated");
    expect(modeSummary(modeChips({ ...LIVE, videoAssembly: "noop" }))).toBe("limited");
    expect(modeSummary(modeChips(LIVE))).toBeNull();
    expect(modeSummary([])).toBeNull();
  });
});
