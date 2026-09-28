import { describe, expect, it } from "vitest";
import { OffsetClock } from "../lib/clock";
import { e2eClock, e2eHooksEnabled } from "./e2e-hooks";

describe("e2eHooksEnabled", () => {
  it("opens the hooks only for a browser-test server", () => {
    expect(e2eHooksEnabled({ ENMO_E2E: "1" }, { NODE_ENV: "development" })).toBe(true);
    expect(e2eHooksEnabled({ ENMO_E2E: "1" }, { NODE_ENV: "test" })).toBe(true);
  });

  it("keeps them shut everywhere else, production above all", () => {
    expect(e2eHooksEnabled({}, { NODE_ENV: "development" })).toBe(false);
    expect(e2eHooksEnabled({ ENMO_E2E: "true" }, { NODE_ENV: "development" })).toBe(false);
    expect(e2eHooksEnabled({ ENMO_E2E: "1" }, { NODE_ENV: "production" })).toBe(false);
  });
});

describe("e2eClock", () => {
  it("gives a browser-test server a clock the hooks can move", () => {
    expect(e2eClock({ ENMO_E2E: "1" }, { NODE_ENV: "development" })).toBeInstanceOf(OffsetClock);
  });

  it("leaves every other server on the system clock, production above all", () => {
    expect(e2eClock({}, { NODE_ENV: "development" })).toBeUndefined();
    expect(e2eClock({ ENMO_E2E: "1" }, { NODE_ENV: "production" })).toBeUndefined();
  });
});
