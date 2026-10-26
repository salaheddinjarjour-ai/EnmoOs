import { describe, expect, it } from "vitest";
import { attachmentHeader, parseByteRange, safeDownloadName } from "./stored-file";

describe("parseByteRange", () => {
  it("asks for the whole object without a header, or with a unit it does not know", () => {
    expect(parseByteRange(undefined, 1000)).toEqual({ kind: "all" });
    expect(parseByteRange("items=0-5", 1000)).toEqual({ kind: "all" });
    expect(parseByteRange("", 1000)).toEqual({ kind: "all" });
  });

  it("reads one range: from-to, from-end, and the last n bytes", () => {
    expect(parseByteRange("bytes=0-99", 1000)).toEqual({ kind: "range", start: 0, end: 99 });
    expect(parseByteRange("bytes=100-", 1000)).toEqual({ kind: "range", start: 100, end: 999 });
    expect(parseByteRange("bytes=-500", 1000)).toEqual({ kind: "range", start: 500, end: 999 });
    expect(parseByteRange(" Bytes = 7-7 ", 1000)).toEqual({ kind: "range", start: 7, end: 7 });
  });

  it("cuts an end past the object's to it, and a suffix longer than the object to all of it", () => {
    expect(parseByteRange("bytes=990-99999999999999999999", 1000)).toEqual({
      kind: "range",
      start: 990,
      end: 999,
    });
    expect(parseByteRange("bytes=-5000", 1000)).toEqual({ kind: "range", start: 0, end: 999 });
  });

  it.each([
    "bytes=1000-",
    "bytes=1000-1500",
    "bytes=-0",
    "bytes=-",
    "bytes=",
    "bytes=a-b",
    "bytes=9-3",
    "bytes=0-1,4-5",
    "bytes=0-99-100",
    "bytes=0--5",
    "bytes=1.5-3",
  ])("calls %s unsatisfiable", (header) => {
    expect(parseByteRange(header, 1000)).toEqual({ kind: "unsatisfiable" });
  });

  it("calls every range of an empty object unsatisfiable", () => {
    expect(parseByteRange("bytes=0-", 0)).toEqual({ kind: "unsatisfiable" });
    expect(parseByteRange("bytes=-1", 0)).toEqual({ kind: "unsatisfiable" });
    expect(parseByteRange(undefined, 0)).toEqual({ kind: "all" });
  });
});

describe("safeDownloadName", () => {
  it("drops directories, quotes, semicolons, control characters and leading dots", () => {
    expect(safeDownloadName("C:\\clips\\take 1.mp4", "x")).toBe("take 1.mp4");
    expect(safeDownloadName("../../etc/passwd", "x")).toBe("passwd");
    expect(safeDownloadName('a"b;c\r\nd.mp4', "x")).toBe("abcd.mp4");
    expect(safeDownloadName("...hidden.mp4", "x")).toBe("hidden.mp4");
    expect(safeDownloadName("  spaced   out  .mp4", "x")).toBe("spaced out .mp4");
  });

  it("keeps non-ASCII names and shortens very long ones", () => {
    expect(safeDownloadName("مقابلة.mp4", "x")).toBe("مقابلة.mp4");
    expect(Array.from(safeDownloadName("a".repeat(400), "x"))).toHaveLength(150);
  });

  it("falls back when nothing usable is left", () => {
    expect(safeDownloadName("", "recording")).toBe("recording");
    expect(safeDownloadName('"/', "recording")).toBe("recording");
    expect(safeDownloadName("...", "recording")).toBe("recording");
  });
});

describe("attachmentHeader", () => {
  it("gives an ASCII fallback and the exact name, percent-encoded", () => {
    expect(attachmentHeader("take 1.mp4")).toBe(
      `attachment; filename="take 1.mp4"; filename*=UTF-8''take%201.mp4`,
    );
    const arabic = attachmentHeader("مقابلة 100%.mp4");
    expect(arabic).toMatch(/^attachment; filename="_+ 100_\.mp4"; filename\*=UTF-8''/);
    expect(arabic).toContain("%D9%85");
    expect(arabic).toContain("100%25.mp4");
  });

  it("escapes the characters a header parameter must not carry raw", () => {
    expect(attachmentHeader("it's (a) *test*.mp4")).toContain("it%27s%20%28a%29%20%2Atest%2A.mp4");
  });
});
