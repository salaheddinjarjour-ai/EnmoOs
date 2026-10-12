import { describe, expect, it } from "vitest";
import { LAB_PAGE_STEP, nextShown, tabOf, tileLine, visibleTabs, withTab } from "./lab-model";

describe("tabOf", () => {
  it("reads the tab from the address and falls back to Assets", () => {
    expect(tabOf("footage")).toBe("footage");
    expect(tabOf("rendering")).toBe("rendering");
    expect(tabOf("nope")).toBe("assets");
    expect(tabOf(null)).toBe("assets");
  });
});

describe("withTab", () => {
  it("leaves Assets out of the address and keeps the other parameters", () => {
    expect(withTab("?clientId=c1", "assets")).toBe("?clientId=c1");
    expect(withTab("", "assets")).toBe("");
    expect(withTab("?clientId=c1&asset=a1", "footage")).toBe("?clientId=c1&asset=a1&tab=footage");
    expect(withTab("", "rendering")).toBe("?tab=rendering");
  });
});

describe("visibleTabs", () => {
  it("shows Rendering now only while something renders or it is the open tab", () => {
    expect(visibleTabs("assets", 0).map((tab) => tab.id)).toEqual(["assets", "footage"]);
    expect(visibleTabs("assets", 2).map((tab) => tab.id)).toEqual([
      "assets",
      "footage",
      "rendering",
    ]);
    expect(visibleTabs("rendering", 0).map((tab) => tab.id)).toContain("rendering");
  });
});

describe("tileLine", () => {
  it("names the campaign unless one is already picked", () => {
    expect(tileLine("p2 · s4", "Launch", false)).toBe("p2 · s4 · Launch");
    expect(tileLine("p2 · s4", "Launch", true)).toBe("p2 · s4");
    expect(tileLine("p2 · s4", null, false)).toBe("p2 · s4");
  });
});

describe("nextShown", () => {
  it("shows another step, and fetches only when it would run past what is loaded", () => {
    // In steps, whatever a step is: three steps are loaded.
    const step = LAB_PAGE_STEP;
    const loaded = step * 3;
    expect(nextShown(step, loaded, true)).toEqual({ shown: step * 2, fetch: false });
    expect(nextShown(loaded, loaded, true)).toEqual({ shown: step * 4, fetch: true });
    expect(nextShown(loaded, loaded, false)).toEqual({ shown: step * 4, fetch: false });
  });
});
