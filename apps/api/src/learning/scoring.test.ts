import { describe, expect, it } from "vitest";
import { slotMeanAfter } from "./scoring";

describe("slotMeanAfter", () => {
  it("adds a newly scored variant to the slot's running mean", () => {
    let slot = { meanScore: 0, samples: 0 };
    for (const score of [1.2, 0.6, 3]) slot = slotMeanAfter(slot, score, null);
    expect(slot.samples).toBe(3);
    expect(slot.meanScore).toBeCloseTo((1.2 + 0.6 + 3) / 3, 12);
  });

  it("swaps a re-scored variant's old score for its new one, as one sample", () => {
    const slot = { meanScore: (1.2 + 0.6 + 3) / 3, samples: 3 };
    const rescored = slotMeanAfter(slot, 2.4, 0.6);
    expect(rescored.samples).toBe(3);
    expect(rescored.meanScore).toBeCloseTo((1.2 + 2.4 + 3) / 3, 12);
    // Re-scoring to the same value changes nothing.
    expect(slotMeanAfter(rescored, 2.4, 2.4)).toEqual(rescored);
  });

  it("counts a re-score as new when its slot has no samples (a slot row lost meanwhile)", () => {
    expect(slotMeanAfter({ meanScore: 0, samples: 0 }, 1.5, 0.9)).toEqual({
      meanScore: 1.5,
      samples: 1,
    });
  });
});
