import { describe, expect, it } from "vitest";
import {
  clientIdFromParams,
  clientIdFromPathname,
  clientSearch,
  LEGACY_CLIENT_PARAM,
  withClient,
} from "./client-param";

describe("clientIdFromParams", () => {
  it("reads ?client=, falls back to the older ?clientId=, and treats blank as none", () => {
    expect(clientIdFromParams(new URLSearchParams("client=cl1"))).toBe("cl1");
    expect(clientIdFromParams(new URLSearchParams("clientId=cl2"))).toBe("cl2");
    expect(clientIdFromParams(new URLSearchParams("client=cl1&clientId=cl2"))).toBe("cl1");
    expect(clientIdFromParams(new URLSearchParams("client="))).toBeNull();
    expect(clientIdFromParams(new URLSearchParams("month=2027-02"))).toBeNull();
  });
});

describe("clientIdFromPathname", () => {
  it("names the client of its own page and nothing else", () => {
    expect(clientIdFromPathname("/clients/cl1")).toBe("cl1");
    expect(clientIdFromPathname("/clients/cl1?tab=accounts")).toBe("cl1");
    expect(clientIdFromPathname("/clients")).toBeNull();
    expect(clientIdFromPathname("/clients/")).toBeNull();
    expect(clientIdFromPathname("/brief/c1")).toBeNull();
  });
});

describe("withClient", () => {
  it("adds the client to a bare or filtered address and leaves one without a client alone", () => {
    expect(withClient("/calendar", "cl1")).toBe("/calendar?client=cl1");
    expect(withClient("/calendar?month=2027-02", "cl1")).toBe("/calendar?month=2027-02&client=cl1");
    expect(withClient("/calendar", null)).toBe("/calendar");
    expect(withClient("/calendar?month=2027-02", undefined)).toBe("/calendar?month=2027-02");
  });

  it("replaces a client the address already names, under either name, and keeps the hash", () => {
    expect(withClient("/brief?clientId=old", "new")).toBe("/brief?client=new");
    expect(withClient("/results?client=old&from=2027-02-01#posts", "new")).toBe(
      "/results?from=2027-02-01&client=new#posts",
    );
  });

  it("can write the older name for a screen that still reads only that", () => {
    expect(withClient("/approvals", "cl1", LEGACY_CLIENT_PARAM)).toBe("/approvals?clientId=cl1");
  });

  it("escapes the id", () => {
    expect(withClient("/lab", "a b")).toBe("/lab?client=a+b");
    expect(clientSearch("a/b")).toBe("?client=a%2Fb");
    expect(clientSearch(null)).toBe("");
  });
});
