import { describe, expect, it } from "vitest";
import { foldKey, foldOf } from "./conversation-fold";

describe("a campaign's conversation fold", () => {
  it("is kept per campaign", () => {
    expect(foldKey("c1")).toBe("enmo.campaign.conversation.c1");
    expect(foldKey("c1")).not.toBe(foldKey("c2"));
  });

  it("is open unless the person folded it", () => {
    expect(foldOf(null)).toBe("open");
    expect(foldOf(undefined)).toBe("open");
    expect(foldOf("open")).toBe("open");
    expect(foldOf("folded")).toBe("folded");
    // Anything else in storage (an older value, someone's edit) leaves it open.
    expect(foldOf("closed")).toBe("open");
    expect(foldOf("")).toBe("open");
  });
});
