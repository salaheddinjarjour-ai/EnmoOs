import { describe, expect, it } from "vitest";
import { CHANGELOG } from "./changelog";

const KINDS = ["new", "improved", "fixed", "security"];

describe("CHANGELOG", () => {
  it("is newest first, with real dates", () => {
    const dates = CHANGELOG.map((entry) => entry.date);
    for (const date of dates) expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(new Set(dates).size).toBe(dates.length);
  });

  it("has no empty entry", () => {
    expect(CHANGELOG.length).toBeGreaterThan(0);
    for (const entry of CHANGELOG) {
      expect(entry.title.trim()).not.toBe("");
      expect(entry.items.length).toBeGreaterThan(0);
      for (const item of entry.items) {
        expect(KINDS).toContain(item.kind);
        expect(item.text.trim()).not.toBe("");
      }
    }
  });
});
