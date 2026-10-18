import { describe, expect, it } from "vitest";
import { hexTypingError, parseHex } from "./visual-style-model";

describe("parseHex", () => {
  it("reads six hex digits with or without the hash, in any case", () => {
    expect(parseHex("#C8A165")).toBe("#C8A165");
    expect(parseHex("c8a165")).toBe("#C8A165");
    expect(parseHex("  #7a4e2d ")).toBe("#7A4E2D");
  });

  it("is null for anything else", () => {
    for (const typed of ["", "zzz", "#C8A16", "#C8A1655", "#C8A16G", "rgb(1,2,3)"]) {
      expect(parseHex(typed), typed).toBeNull();
    }
  });
});

describe("hexTypingError", () => {
  it("says nothing for an empty box or a colour", () => {
    expect(hexTypingError("")).toBeNull();
    expect(hexTypingError("#C8A165")).toBeNull();
    expect(hexTypingError("c8a165")).toBeNull();
  });

  it("says what a colour box expects while the text isn't one", () => {
    expect(hexTypingError("zzz")).toBe("Use a hex colour: # and six digits, like #C8A165.");
    expect(hexTypingError("#C8A16")).toBe("Use a hex colour: # and six digits, like #C8A165.");
  });
});
