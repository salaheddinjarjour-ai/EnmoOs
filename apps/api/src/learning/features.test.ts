import { describe, expect, it } from "vitest";
import { HOUR_MS } from "../lib/clock";
import { analysisRange, localWeekRange, postCountOf } from "./features";

describe("localWeekRange", () => {
  it("runs from the client's local Monday midnight for the lookback's days", () => {
    expect(localWeekRange("2027-03-01", "Asia/Riyadh", 7)).toEqual({
      start: new Date("2027-02-28T21:00:00.000Z"),
      end: new Date("2027-03-07T21:00:00.000Z"),
    });
    expect(localWeekRange("2027-03-01", "UTC", 3)).toEqual({
      start: new Date("2027-03-01T00:00:00.000Z"),
      end: new Date("2027-03-04T00:00:00.000Z"),
    });
  });

  it("is an hour short across a spring-forward change, from local midnight to local midnight", () => {
    // New York moves its clocks forward on Sunday 14 March 2027.
    const { start, end } = localWeekRange("2027-03-08", "America/New_York", 7);
    expect(start.toISOString()).toBe("2027-03-08T05:00:00.000Z");
    expect(end.toISOString()).toBe("2027-03-15T04:00:00.000Z");
    expect(end.getTime() - start.getTime()).toBe(7 * 24 * HOUR_MS - HOUR_MS);
  });
});

describe("analysisRange", () => {
  it("looks back from the week's Sunday: the week itself by default, never the week after", () => {
    expect(analysisRange("2027-03-01", "Asia/Riyadh", 7)).toEqual(
      localWeekRange("2027-03-01", "Asia/Riyadh", 7),
    );
    expect(analysisRange("2027-03-08", "UTC", 14)).toEqual({
      start: new Date("2027-03-01T00:00:00.000Z"),
      end: new Date("2027-03-15T00:00:00.000Z"),
    });
    expect(analysisRange("2027-03-08", "UTC", 3)).toEqual({
      start: new Date("2027-03-12T00:00:00.000Z"),
      end: new Date("2027-03-15T00:00:00.000Z"),
    });
  });
});

describe("postCountOf", () => {
  it("counts a post on several platforms once", () => {
    expect(postCountOf([{ postId: "a" }, { postId: "a" }, { postId: "b" }])).toBe(2);
    expect(postCountOf([])).toBe(0);
  });
});
