import type { CapabilitiesResponse } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { developerTabOf, KEYS_NOTE, readinessCards, runtimeRows } from "./developer-model";

describe("developerTabOf", () => {
  it("reads the tab from the address and falls back to Status", () => {
    expect(developerTabOf("integrations")).toBe("integrations");
    expect(developerTabOf("usage")).toBe("usage");
    expect(developerTabOf("updates")).toBe("updates");
    expect(developerTabOf("nope")).toBe("status");
    expect(developerTabOf(null)).toBe("status");
  });
});

describe("readinessCards", () => {
  const capabilities = (fields: Record<string, unknown> = {}) =>
    ({
      llm: { provider: "mock", model: "mock" },
      visual: { provider: "mock" },
      videoAssembly: "noop",
      publish: { mode: "dry-run" },
      tiktok: { configured: false, audited: false },
      integrations: { anthropic: false, meta: false, tiktok: false, higgsfield: false, r2: false },
      ...fields,
    }) as unknown as CapabilitiesResponse;
  const badges = (fields?: Record<string, unknown>) =>
    readinessCards(capabilities(fields)).map((card) => [card.title, card.badge, card.readiness]);

  it("says what a test server only pretends to do, card by card", () => {
    expect(badges()).toEqual([
      ["Image generation", "Stand-in images", "stand-in"],
      ["Video generation", "First clip only", "limited"],
      ["Publishing", "Dry run", "stand-in"],
      ["Analytics", "Test numbers", "stand-in"],
    ]);
    expect(KEYS_NOTE).toBe(
      "Keys live in server settings; this page shows readiness, never credentials.",
    );
  });

  it("says Set up, not Ready, where the server is configured but nothing says it ran", () => {
    const live = {
      visual: { provider: "higgsfield" },
      videoAssembly: "ffmpeg",
      publish: { mode: "live" },
      tiktok: { configured: true, audited: true },
      integrations: { anthropic: true, meta: true, tiktok: true, higgsfield: true, r2: true },
    };
    expect(badges(live)).toEqual([
      ["Image generation", "Set up", "set-up"],
      ["Video generation", "Set up", "set-up"],
      ["Publishing", "Live", "set-up"],
      ["Analytics", "Set up", "set-up"],
    ]);
    const cards = readinessCards(capabilities(live));
    expect(cards[1]!.note).toBe(
      "Higgsfield makes the clips and ffmpeg is set up to join them; nothing here shows it has run.",
    );
    expect(cards[2]!.note).toBe(
      "Live on Instagram, Facebook and TikTok. A client's posts go out only where its account is connected.",
    );
    expect(cards[3]!.note).toBe(
      "The server has keys to read numbers from Meta and TikTok; a test run's numbers are still simulated.",
    );
  });

  it("says publishing per platform: one without its app keys still goes out as a test", () => {
    const metaOnly = readinessCards(
      capabilities({
        publish: { mode: "live" },
        integrations: { anthropic: true, meta: true, tiktok: false, higgsfield: false, r2: false },
      }),
    );
    expect(metaOnly[2]).toMatchObject({ badge: "Partly live", readiness: "partly" });
    expect(metaOnly[2]!.note).toMatch(/^Live on Instagram and Facebook; TikTok as a test\./);
    expect(metaOnly[3]!.note).toMatch(/^The server has keys to read numbers from Meta;/);
    const none = readinessCards(capabilities({ publish: { mode: "live" } }));
    expect(none[2]).toMatchObject({ badge: "Test runs only", readiness: "stand-in" });
    expect(none[3]).toMatchObject({ badge: "Not connected", readiness: "limited" });
  });

  it("names what is short of ready: stand-in clips, an unaudited TikTok", () => {
    expect(badges({ videoAssembly: "remotion" })[1]).toEqual([
      "Video generation",
      "Stand-in clips",
      "stand-in",
    ]);
    const unaudited = readinessCards(
      capabilities({
        publish: { mode: "live" },
        tiktok: { configured: true, audited: false },
        integrations: { anthropic: true, meta: true, tiktok: true, higgsfield: false, r2: false },
      }),
    );
    expect(unaudited[2]).toMatchObject({ badge: "Live", readiness: "partly" });
    expect(unaudited[2]!.note).toMatch(/TikTok shows posts only to the account/);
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
