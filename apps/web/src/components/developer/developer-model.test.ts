import type { CapabilitiesResponse } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { developerTabOf, runtimeRows } from "./developer-model";

describe("developerTabOf", () => {
  it("reads the tab from the address and falls back to Status", () => {
    expect(developerTabOf("integrations")).toBe("integrations");
    expect(developerTabOf("usage")).toBe("usage");
    expect(developerTabOf("updates")).toBe("updates");
    expect(developerTabOf("nope")).toBe("status");
    expect(developerTabOf(null)).toBe("status");
  });
});

describe("runtimeRows", () => {
  const base = {
    llm: { provider: "mock", model: "mock" },
    visual: { provider: "mock" },
    publish: { mode: "dry-run" },
    storage: { driver: "local", footagePrivate: true },
    transcription: { provider: "mock" },
  } as unknown as CapabilitiesResponse;

  it("says plainly what is a stand-in, a dry run and private", () => {
    const rows = Object.fromEntries(runtimeRows(base).map((row) => [row.label, row.value]));
    expect(rows["Model"]).toContain("stand-in");
    expect(rows["Images"]).toContain("stand-in");
    expect(rows["Transcripts"]).toBe("A stand-in (sample text, not what was said)");
    expect(rows["Publishing"]).toContain("Dry run");
    expect(rows["File storage"]).toBe("local");
    expect(rows["Recordings private"]).toBe("Yes");
  });

  it("names the live providers and warns when recordings are not private", () => {
    const live = {
      llm: { provider: "anthropic", model: "claude-x" },
      visual: { provider: "higgsfield" },
      publish: { mode: "live" },
      storage: { driver: "r2", footagePrivate: false },
      transcription: { provider: "openai" },
    } as unknown as CapabilitiesResponse;
    const rows = Object.fromEntries(runtimeRows(live).map((row) => [row.label, row.value]));
    expect(rows["Model"]).toBe("anthropic · claude-x");
    expect(rows["Images"]).toBe("higgsfield");
    expect(rows["Transcripts"]).toBe("OpenAI-compatible service");
    expect(rows["Publishing"]).toContain("Live");
    expect(rows["Recordings private"]).toContain("No");
  });

  it("says when an older API doesn't report its transcripts", () => {
    const { transcription: _, ...older } = base;
    const rows = Object.fromEntries(runtimeRows(older).map((row) => [row.label, row.value]));
    expect(rows["Transcripts"]).toBe("Not reported (the API runs an older version)");
  });
});
