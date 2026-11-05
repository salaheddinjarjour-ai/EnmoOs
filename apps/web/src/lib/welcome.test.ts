import { describe, expect, it } from "vitest";
import { afterWelcomePath, isWelcomeFlowPath, setupPath, welcomeRedirect } from "./welcome";

const ORIGIN = "https://app.enmo.test";

describe("welcomeRedirect", () => {
  it("sends someone who still owes the prompt to it, keeping where they were going", () => {
    expect(welcomeRedirect(true, "/calendar", "/calendar?month=2026-12")).toBe(
      "/welcome?next=%2Fcalendar%3Fmonth%3D2026-12",
    );
    expect(welcomeRedirect(true, "/brief/cm1", "/brief/cm1")).toBe("/welcome?next=%2Fbrief%2Fcm1");
  });

  it("keeps the address clean when they were only going to the landing page", () => {
    expect(welcomeRedirect(true, "/home", "/home")).toBe("/welcome");
    expect(welcomeRedirect(true, "/", "/")).toBe("/welcome");
  });

  it("leaves the prompt's own pages alone", () => {
    for (const pathname of ["/welcome", "/clients/new", "/clients/cl1/setup"]) {
      expect(welcomeRedirect(true, pathname, pathname)).toBeNull();
    }
  });

  it("does nothing for someone who has been through it", () => {
    expect(welcomeRedirect(false, "/calendar", "/calendar")).toBeNull();
  });
});

describe("isWelcomeFlowPath", () => {
  it("knows a setup page from the client's other pages", () => {
    expect(isWelcomeFlowPath("/clients/cl1/setup")).toBe(true);
    expect(isWelcomeFlowPath("/clients/cl1")).toBe(false);
    expect(isWelcomeFlowPath("/clients/cl1/setup/more")).toBe(false);
    expect(isWelcomeFlowPath("/clients")).toBe(false);
  });
});

describe("afterWelcomePath", () => {
  it("goes where the person was going", () => {
    expect(afterWelcomePath("/calendar?month=2026-12", ORIGIN)).toBe("/calendar?month=2026-12");
  });

  it("goes Home when there is nowhere, somewhere unsafe, or back into the prompt", () => {
    expect(afterWelcomePath(null, ORIGIN)).toBe("/home");
    expect(afterWelcomePath("https://evil.example/x", ORIGIN)).toBe("/home");
    expect(afterWelcomePath("//evil.example", ORIGIN)).toBe("/home");
    expect(afterWelcomePath("/welcome", ORIGIN)).toBe("/home");
    expect(afterWelcomePath("/clients/new", ORIGIN)).toBe("/home");
  });
});

describe("setupPath", () => {
  it("is the client's setup page", () => {
    expect(setupPath("cl 1")).toBe("/clients/cl%201/setup");
  });
});
