import { describe, expect, it } from "vitest";
import { diffLines, diffSummary } from "./diff";

describe("the note diff", () => {
  it("keeps common lines and marks what was added or removed", () => {
    const before = "- Shape: a first line that earns the tap.\n- Ask for one thing.";
    const after =
      "- Shape: a first line that earns the tap.\n- Put the offer in the first line.\n- Ask for one thing.";
    expect(diffLines(before, after)).toEqual([
      { kind: "same", text: "- Shape: a first line that earns the tap." },
      { kind: "added", text: "- Put the offer in the first line." },
      { kind: "same", text: "- Ask for one thing." },
    ]);
    expect(diffSummary(diffLines(before, after))).toBe("+1 line");
  });

  it("reads a replaced line as one removed and one added", () => {
    const lines = diffLines("- Old.\n- Kept.", "- New.\n- Kept.");
    expect(lines.map((line) => line.kind)).toEqual(["removed", "added", "same"]);
    expect(diffSummary(lines)).toBe("+1 line, -1 line");
  });

  it("is empty for the same text, whitespace aside", () => {
    const lines = diffLines("- A.\n\n- B.  ", "  - A.\n- B.");
    expect(lines.every((line) => line.kind === "same")).toBe(true);
    expect(diffSummary(lines)).toBe("");
  });
});
