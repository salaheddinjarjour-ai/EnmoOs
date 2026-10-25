import { describe, expect, it } from "vitest";
import { filtersFromSearchParams as approvalFilters } from "@/components/approvals/approvals-model";
import { filtersFromSearchParams as labFilters } from "@/components/vault/vault-model";
import {
  activeClientId,
  clientCheck,
  clientIdFromParams,
  clientIdFromPathname,
  clientSearch,
  withClient,
  withoutClient,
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

  it("escapes the id", () => {
    expect(withClient("/lab", "a b")).toBe("/lab?client=a+b");
    expect(clientSearch("a/b")).toBe("?client=a%2Fb");
    expect(clientSearch(null)).toBe("");
  });
});

describe("a client the address names that isn't an active client", () => {
  const active = [{ id: "cl1" }, { id: "cl2" }];

  it("names none once the active clients are known: archived or gone, it isn't carried on", () => {
    expect(activeClientId("cl1", active)).toBe("cl1");
    expect(activeClientId("archived", active)).toBeNull();
    expect(activeClientId("archived", [])).toBeNull();
    expect(activeClientId(null, active)).toBeNull();
    // Still loading: the address is taken at its word until the list says otherwise.
    expect(activeClientId("cl1", undefined)).toBe("cl1");
    expect(activeClientId("archived", null)).toBe("archived");
  });

  it("is checked against the clients list fetched again once before it is dropped", () => {
    // The list is cached for a while: a client made a moment ago may not be on it yet.
    expect(clientCheck("cl1", active, null)).toBe("keep");
    expect(clientCheck("new", active, null)).toBe("recheck");
    // Fetched again and still missing: archived or gone.
    expect(clientCheck("new", active, "new")).toBe("drop");
    // Fetched again for another address: this one gets its own check.
    expect(clientCheck("other", active, "new")).toBe("recheck");
    expect(clientCheck(null, active, null)).toBe("keep");
    expect(clientCheck("new", undefined, null)).toBe("keep");
  });

  it("is dropped from the address, which keeps everything else", () => {
    expect(withoutClient("client=old&tab=plans")).toBe("?tab=plans");
    expect(withoutClient("clientId=old&from=2027-02-01&to=2027-02-07")).toBe(
      "?from=2027-02-01&to=2027-02-07",
    );
    expect(withoutClient("client=old")).toBe("");
  });
});

describe("the screens' own address readers", () => {
  // The Calendar, Results, Brainstorm and the Brief read the address with clientIdFromParams
  // directly; Approvals and the Lab parse theirs in a model, checked here.
  it("open on the client the navigation carries, under the new name or the old", () => {
    for (const search of ["client=cl1", "clientId=cl1"]) {
      const params = new URLSearchParams(`${search}&platform=INSTAGRAM`);
      expect(approvalFilters(params)).toMatchObject({ clientId: "cl1", platform: "INSTAGRAM" });
      expect(labFilters(params).clientId).toBe("cl1");
    }
    expect(approvalFilters(new URLSearchParams("")).clientId).toBeNull();
  });
});
