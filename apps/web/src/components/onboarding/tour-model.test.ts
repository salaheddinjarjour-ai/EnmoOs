import { describe, expect, it } from "vitest";
import {
  HIGGSFIELD_TOUR_STORAGE_KEY,
  higgsfieldTourSteps,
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

const text = (steps: { title: string; body: string }[]) =>
  steps.map((step) => `${step.title} ${step.body}`).join(" ");

describe("higgsfieldTourSteps", () => {
  it("promises a dry run only when the API publishes as a dry run", () => {
    const dryRun = text(higgsfieldTourSteps({ publishMode: "dry-run", canApprovePlans: true }));
    expect(dryRun).toContain("publishing stays a dry run");

    const live = text(higgsfieldTourSteps({ publishMode: "live", canApprovePlans: true }));
    expect(live).not.toContain("dry run");
    expect(live).toContain("published to the client's connected accounts");
  });

  it("tells only people who can approve plans to press Approve plan", () => {
    const manager = text(higgsfieldTourSteps({ publishMode: "dry-run", canApprovePlans: true }));
    expect(manager).toContain("until you press Approve plan");

    const editor = text(higgsfieldTourSteps({ publishMode: "dry-run", canApprovePlans: false }));
    expect(editor).not.toContain("press Approve plan");
    expect(editor).toContain("a manager on your team approves it");
  });

  it("leaves step numbers to the dialog's step counter", () => {
    const steps = higgsfieldTourSteps({ publishMode: "dry-run", canApprovePlans: true });
    expect(steps).toHaveLength(5);
    for (const step of steps) expect(step.title).not.toMatch(/^\d/);
  });
});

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
    expect(readTourSeen(() => storage)).toBe(false);
    markTourSeen(() => storage);
    expect(storage.getItem(HIGGSFIELD_TOUR_STORAGE_KEY)).toBe("done");
    expect(readTourSeen(() => storage)).toBe(true);
  });

  it("counts storage that can't be reached as seen, so the tour never repeats on every page", () => {
    // Where site data is blocked, reading window.localStorage itself throws a SecurityError.
    const blockedGetter = () => {
      throw new Error("SecurityError");
    };
    expect(readTourSeen(blockedGetter)).toBe(true);
    expect(() => markTourSeen(blockedGetter)).not.toThrow();

    const failingStorage = () => ({
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
    });
    expect(readTourSeen(failingStorage)).toBe(true);
    expect(() => markTourSeen(failingStorage)).not.toThrow();

    // Storage switched off (window.localStorage is null).
    expect(readTourSeen(() => null)).toBe(true);
    expect(() => markTourSeen(() => null)).not.toThrow();
  });
});
