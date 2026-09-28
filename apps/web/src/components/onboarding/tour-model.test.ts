import { describe, expect, it } from "vitest";
import {
  HIGGSFIELD_TOUR_STORAGE_KEY,
  markTourSeen,
  readTourSeen,
  shouldShowHiggsfieldTour,
} from "./tour-model";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("shouldShowHiggsfieldTour", () => {
  it("shows once the API renders with Higgsfield, until it has been seen", () => {
    expect(shouldShowHiggsfieldTour({ visual: { provider: "higgsfield" } }, false)).toBe(true);
    expect(shouldShowHiggsfieldTour({ visual: { provider: "higgsfield" } }, true)).toBe(false);
  });

  it("stays hidden on mock visuals and while capabilities load", () => {
    expect(shouldShowHiggsfieldTour({ visual: { provider: "mock" } }, false)).toBe(false);
    expect(shouldShowHiggsfieldTour(undefined, false)).toBe(false);
  });
});

describe("tour storage", () => {
  it("remembers the tour per browser", () => {
    const storage = memoryStorage();
    expect(readTourSeen(storage)).toBe(false);
    markTourSeen(storage);
    expect(storage.getItem(HIGGSFIELD_TOUR_STORAGE_KEY)).toBe("done");
    expect(readTourSeen(storage)).toBe(true);
  });

  it("counts blocked storage as seen, so the tour never repeats on every page", () => {
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(readTourSeen(blocked)).toBe(true);
    expect(() => markTourSeen(blocked)).not.toThrow();
  });
});
