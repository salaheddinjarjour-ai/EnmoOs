import { describe, expect, it } from "vitest";
import { labCount } from "./lab-count";

describe("labCount", () => {
  // The shelf holds every upload kind (voice notes, brand files, references), not only footage.
  it("adds a client's takes and Footage shelf files, and names both", () => {
    expect(labCount({ takes: 0, uploads: 20 })).toEqual({
      value: 20,
      label: "0 takes and 20 files on the Footage shelf",
    });
    expect(labCount({ takes: 1, uploads: 1 })).toEqual({
      value: 2,
      label: "1 take and 1 file on the Footage shelf",
    });
  });
});
