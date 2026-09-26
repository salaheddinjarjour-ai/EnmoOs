import { describe, expect, it } from "vitest";
import { clampSlide, slideForKey, slidePosition, swipeStep } from "./carousel";

describe("clampSlide", () => {
  it("keeps the index on a slide", () => {
    expect(clampSlide(2, 5)).toBe(2);
    expect(clampSlide(-1, 5)).toBe(0);
    expect(clampSlide(9, 5)).toBe(4);
    expect(clampSlide(1.7, 5)).toBe(1);
  });

  it("has nowhere to go without slides", () => {
    expect(clampSlide(3, 0)).toBe(0);
    expect(clampSlide(Number.NaN, 4)).toBe(0);
  });
});

describe("slidePosition", () => {
  it("reads 1-based, as 'n / N'", () => {
    expect(slidePosition(0, 5)).toBe("1 / 5");
    expect(slidePosition(4, 5)).toBe("5 / 5");
    expect(slidePosition(7, 5)).toBe("5 / 5");
    expect(slidePosition(0, 0)).toBe("0 / 0");
  });
});

describe("slideForKey", () => {
  it("moves one slide per arrow and stops at the ends", () => {
    expect(slideForKey("ArrowRight", 0, 3)).toBe(1);
    expect(slideForKey("ArrowRight", 2, 3)).toBe(2);
    expect(slideForKey("ArrowLeft", 1, 3)).toBe(0);
    expect(slideForKey("ArrowLeft", 0, 3)).toBe(0);
  });

  it("jumps to the ends with Home and End", () => {
    expect(slideForKey("Home", 2, 4)).toBe(0);
    expect(slideForKey("End", 0, 4)).toBe(3);
  });

  it("leaves other keys alone", () => {
    expect(slideForKey("Enter", 1, 4)).toBeNull();
    expect(slideForKey("ArrowDown", 1, 4)).toBeNull();
  });
});

describe("swipeStep", () => {
  it("turns a swipe left into the next slide and a swipe right into the previous one", () => {
    expect(swipeStep(-80, 10)).toBe(1);
    expect(swipeStep(80, -10)).toBe(-1);
  });

  it("ignores short and mostly vertical gestures", () => {
    expect(swipeStep(-20, 0)).toBe(0);
    expect(swipeStep(-60, 90)).toBe(0);
    expect(swipeStep(-60, 60)).toBe(0);
  });
});
