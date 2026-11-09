import { describe, expect, it } from "vitest";
import { designFitsAspect } from "../src";

/* The one rule for whether a design fits a shot: the Lab's picker and the API both use it. */

describe("designFitsAspect", () => {
  it("takes the shot's shape, give or take one percent", () => {
    expect(designFitsAspect(1080, 1920, "9:16")).toBe(true);
    expect(designFitsAspect(1088, 1920, "9:16")).toBe(true);
    expect(designFitsAspect(1024, 1792, "9:16")).toBe(false);
    expect(designFitsAspect(1080, 1350, "4:5")).toBe(true);
    expect(designFitsAspect(1080, 1080, "9:16")).toBe(false);
    expect(designFitsAspect(1080, 1080, "1:1")).toBe(true);
  });
});
