import type { CampaignDto, MediaPlanDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  applyGroups,
  budgetProblem,
  budgetText,
  canPlanMedia,
  csvDownload,
  csvFileName,
  draftIsStale,
  formatDay,
  nextRequestDefaults,
  parseBudget,
  planView,
  statusLabel,
  statusTone,
} from "./media-plan-model";

function plan(overrides: Partial<MediaPlanDto> = {}): MediaPlanDto {
  return {
    id: "m1",
    client: { id: "c1", name: "Qahwa Co" },
    campaign: { id: "k1", name: "Ramadan: iced line" },
    version: 1,
    status: "PROPOSED",
    currency: "AED",
    totalBudgetMinor: 500_000,
    request: "",
    summary: "Most goes to Instagram.",
    plan: {
      goal: "AWARENESS",
      objective: "Get the iced line seen.",
      platforms: [
        {
          platform: "INSTAGRAM",
          budgetMinor: 500_000,
          reason: "Strongest posts.",
          audiences: [{ name: "Broad", kind: "BROAD", description: "Adults in Dubai." }],
          placements: ["Instagram Reels"],
          flightStart: "2027-03-01",
          flightEnd: "2027-03-30",
          kpi: { metric: "REACH", target: 70_000 },
        },
      ],
      boostedPosts: [],
      tests: [],
      adCopy: [],
      assumptions: [],
    },
    error: null,
    requestedBy: { id: "u1", name: "Sara" },
    approvedBy: null,
    approvedAt: null,
    applyIn: [],
    createdAt: "2026-10-11T08:00:00.000Z",
    updatedAt: "2026-10-11T08:00:00.000Z",
    ...overrides,
  };
}

describe("canPlanMedia", () => {
  const campaign = (status: CampaignDto["status"], client: CampaignDto["client"]) => ({
    status,
    client,
  });

  it("needs a client and a campaign whose plan is approved", () => {
    const client = { id: "c1", name: "Qahwa Co" };
    for (const status of ["PRODUCING", "ACTIVE", "COMPLETED"] as const) {
      expect(canPlanMedia(campaign(status, client))).toBe(true);
    }
    for (const status of ["BRIEFING", "PLANNING", "ARCHIVED"] as const) {
      expect(canPlanMedia(campaign(status, client))).toBe(false);
    }
    expect(canPlanMedia(campaign("PRODUCING", null))).toBe(false);
  });
});

describe("parseBudget", () => {
  it("turns what a person types into whole cents", () => {
    expect(parseBudget("5000")).toBe(500_000);
    expect(parseBudget(" 5,000.50 ")).toBe(500_050);
    expect(parseBudget("5 000")).toBe(500_000);
    expect(parseBudget("0.5")).toBe(50);
    expect(parseBudget("0.05")).toBe(5);
    expect(parseBudget("19.99")).toBe(1_999);
    expect(parseBudget("10000000")).toBe(1_000_000_000);
  });

  it("refuses anything a plan can't be made for", () => {
    for (const text of ["", "0", "0.00", "-5", "12.345", "1e5", "abc", "5000 USD", "1.", ".5"]) {
      expect(parseBudget(text), text).toBeNull();
    }
    expect(parseBudget("10000000.01")).toBeNull();
    expect(parseBudget("99999999999999999999")).toBeNull();
  });

  it("explains a bad amount, and stays quiet about an empty or good one", () => {
    expect(budgetProblem("")).toBeNull();
    expect(budgetProblem("5000")).toBeNull();
    expect(budgetProblem("12.345")).toBe(
      "Use an amount above zero with at most two decimals, up to 10,000,000.",
    );
  });

  it("writes a budget back the way it was typed", () => {
    expect(budgetText(500_000)).toBe("5000.00");
    expect(parseBudget(budgetText(123_457))).toBe(123_457);
  });
});

describe("planView", () => {
  it("shows the newest version first and the approved one beside it", () => {
    const v1 = plan({ id: "a", version: 1, status: "APPROVED" });
    const v2 = plan({ id: "b", version: 2, status: "PROPOSED" });
    const v0 = plan({ id: "z", version: 0, status: "SUPERSEDED" });
    const view = planView([v1, v2, v0]);
    expect(view.latest?.id).toBe("b");
    expect(view.inForce?.id).toBe("a");
    expect(view.earlier.map((entry) => entry.id)).toEqual(["a", "z"]);
  });

  it("does not repeat the newest version as the one in force", () => {
    const only = plan({ id: "a", status: "APPROVED" });
    expect(planView([only])).toEqual({ latest: only, inForce: null, earlier: [] });
    expect(planView([])).toEqual({ latest: null, inForce: null, earlier: [] });
  });

  it("starts the next request from the newest version's budget", () => {
    expect(nextRequestDefaults([])).toEqual({ budget: "", currency: "USD" });
    expect(
      nextRequestDefaults([plan({ version: 1 }), plan({ version: 2, totalBudgetMinor: 123_400 })]),
    ).toEqual({ budget: "1234.00", currency: "AED" });
  });
});

describe("labels", () => {
  it("names each state in plain words", () => {
    expect(
      (["DRAFTING", "PROPOSED", "APPROVED", "SUPERSEDED", "FAILED"] as const).map((status) =>
        statusLabel({ status }),
      ),
    ).toEqual(["Drafting", "Waiting for approval", "Approved", "Replaced", "Failed"]);
    expect(statusTone({ status: "APPROVED" })).toBe("positive");
    expect(statusTone({ status: "FAILED" })).toBe("negative");
  });

  it("notices a version whose job was lost", () => {
    const drafting = plan({ status: "DRAFTING", createdAt: "2026-10-11T08:00:00.000Z" });
    const at = Date.parse("2026-10-11T08:00:00.000Z");
    expect(draftIsStale(drafting, at + 14 * 60_000)).toBe(false);
    expect(draftIsStale(drafting, at + 16 * 60_000)).toBe(true);
    expect(draftIsStale(plan({ status: "PROPOSED" }), at + 60 * 60_000)).toBe(false);
  });
});

describe("csv download", () => {
  it("names the file after the client, the campaign and the version", () => {
    expect(csvFileName(plan({ version: 2 }))).toBe("qahwa-co-ramadan-iced-line-media-plan-v2.csv");
    expect(
      csvFileName(plan({ client: { id: "c", name: "مقهى" }, campaign: { id: "k", name: "؟" } })),
    ).toBe("campaign-media-plan-v1.csv");
  });

  it("starts with a byte-order mark and carries the plan, and is empty for a plan not written yet", () => {
    const file = csvDownload(plan());
    expect(file?.name).toBe("qahwa-co-ramadan-iced-line-media-plan-v1.csv");
    expect(file?.content.startsWith("﻿Section,Platform,Item,Budget,Currency")).toBe(true);
    expect(file?.content).toContain("5000.00,AED");
    expect(csvDownload(plan({ plan: null, status: "DRAFTING" }))).toBeNull();
  });
});

describe("applyGroups", () => {
  it("lists each saved ad account once, with the platforms that run in it", () => {
    expect(
      applyGroups([
        { platform: "INSTAGRAM", service: "Meta ad account", accountId: "act_1" },
        { platform: "FACEBOOK", service: "Meta ad account", accountId: "act_1" },
        { platform: "TIKTOK", service: "TikTok advertiser", accountId: "12345678" },
      ]),
    ).toEqual([
      { service: "Meta ad account", accountId: "act_1", platforms: ["INSTAGRAM", "FACEBOOK"] },
      { service: "TikTok advertiser", accountId: "12345678", platforms: ["TIKTOK"] },
    ]);
    expect(applyGroups([])).toEqual([]);
  });
});

describe("formatDay", () => {
  it("writes a calendar day the same way in every time zone", () => {
    expect(formatDay("2027-03-01")).toBe("1 Mar 2027");
    expect(formatDay("2026-12-31")).toBe("31 Dec 2026");
  });
});
