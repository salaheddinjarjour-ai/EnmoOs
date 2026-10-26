import { describe, expect, it } from "vitest";
import { ANALYST_SECTION, mergeAnalystWeek, type AnalystWeek } from "./client-skill-model";

const week = (weekOf: string, ...takeaways: string[]): AnalystWeek => ({
  clientName: "Qahwa Co",
  weekOf,
  takeaways,
});

const MAX = 20_000;

describe("mergeAnalystWeek", () => {
  it("starts a skill file when the client has none", () => {
    expect(
      mergeAnalystWeek("", week("2026-10-05", "Hooks under 1.2s scored 3.1x the rest"), MAX),
    ).toBe(
      [
        "# Qahwa Co",
        "",
        ANALYST_SECTION,
        "",
        "### Week of 2026-10-05",
        "- Hooks under 1.2s scored 3.1x the rest",
        "",
      ].join("\n"),
    );
  });

  it("adds the section at the end of a file that has none, leaving the team's text alone", () => {
    const mine = "# Qahwa Co\n\n## How it sounds\nWarm.\n\n## Open questions\n- Opening hours?\n";
    const merged = mergeAnalystWeek(mine, week("2026-10-05", "Reels beat statics"), MAX);
    expect(merged?.startsWith(mine.trimEnd())).toBe(true);
    expect(merged).toContain(
      `${ANALYST_SECTION}\n\n### Week of 2026-10-05\n- Reels beat statics\n`,
    );
  });

  it("adds a week to the section where it is, even with sections after it", () => {
    const mine = [
      "# Qahwa Co",
      "",
      ANALYST_SECTION,
      "",
      "### Week of 2026-09-28",
      "- Old finding",
      "",
      "## Open questions",
      "- Opening hours?",
      "",
    ].join("\n");
    const merged = mergeAnalystWeek(mine, week("2026-10-05", "New finding"), MAX) ?? "";
    expect(merged).toBe(
      [
        "# Qahwa Co",
        "",
        ANALYST_SECTION,
        "",
        "### Week of 2026-09-28",
        "- Old finding",
        "",
        "### Week of 2026-10-05",
        "- New finding",
        "",
        "## Open questions",
        "- Opening hours?",
        "",
      ].join("\n"),
    );
  });

  it("replaces a week that is already there instead of repeating it", () => {
    const first = mergeAnalystWeek("", week("2026-10-05", "First reading"), MAX) ?? "";
    const second = mergeAnalystWeek(first, week("2026-10-05", "Second reading"), MAX) ?? "";
    expect(second.match(/### Week of 2026-10-05/g)).toHaveLength(1);
    expect(second).toContain("Second reading");
    expect(second).not.toContain("First reading");
  });

  it("changes nothing when the same week is read again with the same result", () => {
    const first = mergeAnalystWeek("", week("2026-10-05", "Same"), MAX) ?? "";
    expect(mergeAnalystWeek(first, week("2026-10-05", "Same"), MAX)).toBeNull();
  });

  it("adds nothing for a week without learnings", () => {
    expect(mergeAnalystWeek("# Qahwa Co", week("2026-10-05"), MAX)).toBeNull();
  });

  it("keeps a learning on one line", () => {
    const merged = mergeAnalystWeek(
      "",
      week("2026-10-05", "Line one\n## sneaky heading\n  line two"),
      MAX,
    );
    expect(merged).toContain("- Line one ## sneaky heading line two\n");
    expect(merged?.split("\n").filter((line) => line.startsWith("## "))).toEqual([ANALYST_SECTION]);
  });

  it("drops the oldest weeks first when the file would pass its limit", () => {
    let content = "";
    for (let i = 1; i <= 6; i++) {
      content =
        mergeAnalystWeek(content, week(`2026-0${i}-01`, `Finding ${i} ${"x".repeat(100)}`), 400) ??
        content;
    }
    expect(content.length).toBeLessThanOrEqual(400);
    expect(content).toContain("Finding 6");
    expect(content).not.toContain("Finding 1 ");
    expect(content).toContain(ANALYST_SECTION);
  });

  it("gives up when even the newest week does not fit", () => {
    expect(mergeAnalystWeek("", week("2026-10-05", "y".repeat(500)), 100)).toBeNull();
  });
});
