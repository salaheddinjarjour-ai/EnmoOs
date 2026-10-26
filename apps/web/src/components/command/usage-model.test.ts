import type { ProviderUsageLine } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { billedEstimateUsd, costLabel, countsLine, usageNote } from "./usage-model";

const line = (overrides: Partial<ProviderUsageLine>): ProviderUsageLine => ({
  area: "agents",
  provider: "claude-sonnet-5-5",
  simulated: false,
  counts: [],
  estimatedUsd: null,
  ...overrides,
});

describe("provider usage", () => {
  it("words the counts that aren't zero, the first three", () => {
    expect(
      countsLine([
        { label: "runs", value: 412 },
        { label: "input tokens", value: 0 },
        { label: "output tokens", value: 1_204_331 },
        { label: "cached tokens read", value: 90_000 },
        { label: "extra", value: 5 },
      ]),
    ).toBe("412 runs · 1.2M output tokens · 90K cached tokens read");
    expect(countsLine([{ label: "runs", value: 0 }])).toBe("Nothing yet");
  });

  it("labels the estimate, or has none where there is no price", () => {
    expect(costLabel(line({ estimatedUsd: 4.2 }))).toBe("$4.20");
    expect(costLabel(line({ estimatedUsd: 0.004 }))).toBe("under $0.01");
    expect(costLabel(line({ estimatedUsd: 0 }))).toBe("$0.00");
    expect(costLabel(line({ estimatedUsd: null }))).toBeNull();
  });

  it("adds up only what was really billed", () => {
    expect(
      billedEstimateUsd([
        line({ estimatedUsd: 3 }),
        line({ estimatedUsd: 10, simulated: true }),
        line({ area: "visuals", estimatedUsd: null }),
        line({ estimatedUsd: 1.5 }),
      ]),
    ).toBe(4.5);
  });

  it("says one transcript, not one transcripts", () => {
    expect(
      countsLine([
        { label: "transcripts", value: 1 },
        { label: "minutes of audio", value: 1 },
        { label: "posts published", value: 8 },
      ]),
    ).toBe("1 transcript · 1 minute of audio · 8 posts published");
    expect(countsLine([{ label: "seconds of video", value: 1 }])).toBe("1 second of video");
  });

  it("explains a total that leaves the test runs out, only when there are some", () => {
    const withTest = usageNote([
      line({ estimatedUsd: 0.63, simulated: true }),
      line({ estimatedUsd: 2 }),
    ]);
    expect(withTest).toContain("About $2.00 billed for agent runs at list prices.");
    expect(withTest).toContain("Test runs, in brackets, bill nothing and are left out.");
    expect(usageNote([line({ estimatedUsd: 2 })])).not.toContain("Test runs");
  });
});
