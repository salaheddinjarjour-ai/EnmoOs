import type { CapabilitiesResponse } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { modeChips, modeSummary } from "./capabilities";

function capabilities(overrides: Partial<CapabilitiesResponse> = {}): CapabilitiesResponse {
  return {
    llm: { provider: "mock", model: "mock" },
    visual: { provider: "mock" },
    videoAssembly: "noop",
    publish: { mode: "dry-run" },
    tiktok: { configured: false, audited: false },
    design: { available: false, origin: null },
    storage: { driver: "local", footagePrivate: true },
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
});

describe("modeChips", () => {
  it("puts the simulated modes first, then what falls short", () => {
    expect(modeChips(capabilities()).map((chip) => [chip.kind, chip.label])).toEqual([
      ["simulated", "Test agents"],
      ["simulated", "Placeholder images"],
      ["simulated", "Dry run"],
      ["limited", "First clip only"],
      ["limited", "TikTok private"],
    ]);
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

describe("modeSummary", () => {
  it("says Simulated while anything is, else Limited, else nothing", () => {
    expect(modeSummary(modeChips(capabilities()))).toBe("Simulated");
    expect(modeSummary(modeChips({ ...LIVE, videoAssembly: "noop" }))).toBe("Limited");
    expect(modeSummary(modeChips(LIVE))).toBeNull();
    expect(modeSummary([])).toBeNull();
  });
});
