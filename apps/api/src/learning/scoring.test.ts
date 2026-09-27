import { describe, expect, it } from "vitest";
import { countedPlace, slotMeanAfter, slotMeanWithout } from "./scoring";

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

describe("slotMeanWithout", () => {
  it("takes a variant that moved to another slot out of the running mean", () => {
    const slot = { meanScore: (1.2 + 0.6 + 3) / 3, samples: 3 };
    const left = slotMeanWithout(slot, 0.6);
    expect(left.samples).toBe(2);
    expect(left.meanScore).toBeCloseTo((1.2 + 3) / 2, 12);
    // Adding it back restores the slot.
    const back = slotMeanAfter(left, 0.6, null);
    expect(back.samples).toBe(3);
    expect(back.meanScore).toBeCloseTo(slot.meanScore, 12);
  });

  it("empties the slot when its last sample leaves", () => {
    expect(slotMeanWithout({ meanScore: 2.1, samples: 1 }, 2.1)).toEqual({
      meanScore: 0,
      samples: 0,
    });
    expect(slotMeanWithout({ meanScore: 0, samples: 0 }, 2.1)).toEqual({
      meanScore: 0,
      samples: 0,
    });
  });
});

describe("countedPlace", () => {
  const now = { dayOfWeek: 2, hourBucket: 1 };

  it("is the slot the variant recorded, wherever its publish time falls now", () => {
    expect(countedPlace({ score: 1.4, slotDayOfWeek: 2, slotHourBucket: 4 }, now)).toEqual({
      dayOfWeek: 2,
      hourBucket: 4,
    });
  });

  it("reads a variant scored before slots were recorded as counted where it falls", () => {
    expect(countedPlace({ score: 1.4, slotDayOfWeek: null, slotHourBucket: null }, now)).toBe(now);
    expect(
      countedPlace({ score: null, slotDayOfWeek: null, slotHourBucket: null }, now),
    ).toBeNull();
  });
});
