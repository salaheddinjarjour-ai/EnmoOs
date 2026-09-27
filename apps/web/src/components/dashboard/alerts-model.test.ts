import type { AlertDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import type { LiveAlert } from "@/lib/realtime";
import { alertActionLabel, liveAlertsToShow, openAlertsToShow } from "./alerts-model";

const AT = "2027-03-01T10:00:00.000Z";

function open(overrides: Partial<AlertDto>): AlertDto {
  return {
    id: "task:t1",
    kind: "escalated",
    entityType: "AgentTask",
    entityId: "t1",
    message: "p3's copy escalated",
    clientId: "cl1",
    campaignId: "c1",
    postId: "p3",
    href: "/brief/c1",
    createdAt: AT,
    ...overrides,
  };
}

function live(overrides: Partial<LiveAlert>): LiveAlert {
  return {
    id: "41",
    kind: "failed",
    entityType: "Campaign",
    entityId: "c9",
    message: "The Manager couldn't plan the campaign",
    clientId: "cl1",
    campaignId: "c9",
    receivedAt: AT,
    ...overrides,
  };
}

describe("liveAlertsToShow", () => {
  const options = { clientId: "cl1", showsBudget: false };

  it("keeps live alerts about something the API's list doesn't carry", () => {
    const alerts = [live({})];
    expect(liveAlertsToShow(alerts, [open({})], options)).toEqual(alerts);
  });

  it("drops the ones the list already has, by entity or by campaign", () => {
    const sameEntity = live({
      id: "42",
      entityType: "AgentTask",
      entityId: "t1",
      campaignId: "c1",
    });
    const sameCampaign = live({ id: "43", entityType: "Post", entityId: "p4", campaignId: "c1" });
    expect(liveAlertsToShow([sameEntity, sameCampaign], [open({})], options)).toEqual([]);
  });

  it("keeps to the tab's client, and leaves budget alerts to the budget line", () => {
    const otherClient = live({ id: "44", clientId: "cl2" });
    const budget = live({ id: "45", kind: "budget", entityType: "Budget", entityId: null });
    expect(
      liveAlertsToShow([otherClient, budget], [], { clientId: "cl1", showsBudget: true }),
    ).toEqual([]);
    expect(
      liveAlertsToShow([otherClient], [], { clientId: undefined, showsBudget: false }),
    ).toEqual([otherClient]);
  });
});

describe("openAlertsToShow", () => {
  it("hides the API's budget rows while the budget line shows", () => {
    const budget = open({
      id: "budget:t2",
      kind: "budget",
      entityType: "AgentTask",
      entityId: "t2",
    });
    const escalated = open({});
    expect(openAlertsToShow([budget, escalated], { showsBudget: true })).toEqual([escalated]);
    expect(openAlertsToShow([budget, escalated], { showsBudget: false })).toEqual([
      budget,
      escalated,
    ]);
  });
});

describe("alertActionLabel", () => {
  it("names the way out by the route it opens", () => {
    expect(alertActionLabel("/brief/c1")).toBe("Open thread");
    expect(alertActionLabel("/calendar?client=cl1")).toBe("Open calendar");
    expect(alertActionLabel("/clients/cl1?tab=accounts")).toBe("Open client");
    expect(alertActionLabel("/somewhere")).toBe("Open");
  });
});
