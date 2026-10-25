import { describe, expect, it } from "vitest";
import { withRef } from "./alerts";

/* How a post's alert names it: the reason as it is when it already starts with the post's ref. */

describe("withRef", () => {
  it("names the post once", () => {
    expect(withRef("p2", "p2 was taken off the schedule.")).toBe("p2 was taken off the schedule.");
    expect(withRef("p2", "Publishing failed")).toBe("p2: Publishing failed");
    // Another post whose ref starts with the same letters is not this one.
    expect(withRef("p2", "p21 was taken off the schedule.")).toBe(
      "p2: p21 was taken off the schedule.",
    );
  });

  it("reads the ref as text, never as a pattern", () => {
    expect(withRef("p(1", "Publishing failed")).toBe("p(1: Publishing failed");
    expect(withRef("p.1", "px1 was held")).toBe("p.1: px1 was held");
    expect(withRef("p+1", "p+1 was held")).toBe("p+1 was held");
  });
});
