import { describe, expect, it } from "vitest";
import { firstClipLabel } from "@/components/post/VariantPreview";
import { deliverableTitle } from "./lab-model";

describe("what a Lab card says", () => {
  it("names a piece by what it says, so two p1s can be told apart", () => {
    // The card says its kind already: the title doesn't repeat it.
    expect(deliverableTitle({ ref: "p1", hook: "Rolls made here" }, "Video")).toBe(
      "Rolls made here",
    );
    expect(deliverableTitle({ ref: "p1", hook: null }, "Video")).toBe("p1 · Video");
  });

  it("says one length for a video without an engine: what the file really is", () => {
    expect(firstClipLabel(3.5)).toBe("Preview. The file is only the first 4 s");
    expect(firstClipLabel(null)).toBe("Preview. The file is only the first clip");
    expect(firstClipLabel(3.5, false)).toBe("Preview. The file is only the first 4 s");
  });

  it("gives no length to a stand-in: the file is a picture, not a clip", () => {
    for (const duration of [3.5, null, undefined]) {
      expect(firstClipLabel(duration, true)).toBe(
        "Preview. The file is a stand-in picture, not a video",
      );
    }
  });
});
