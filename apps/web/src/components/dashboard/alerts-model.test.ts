import type { AlertDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import type { LiveAlert } from "@/lib/realtime";
import {
  alertActionLabel,
  coveredLiveAlerts,
  liveAlertsToShow,
  openAlertsToShow,
} from "./alerts-model";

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
    action: null,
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

  it("shows a post held back at publish time once: the list's Held row covers the live alert", () => {
    // What the API sends when the guard holds a post (publishing/context.ts heldAlert).
    const hold = live({
      id: "47",
      kind: "held",
      entityType: "Post",
      entityId: "p7",
      campaignId: "c7",
      message: "Held back p7 on Instagram: the post's content changed after it was approved.",
    });
    const listed = open({
      id: "held:p7",
      kind: "held",
      entityType: "Post",
      entityId: "p7",
      campaignId: "c7",
      postId: "p7",
    });
    expect(liveAlertsToShow([hold], [], options)).toEqual([hold]);
    expect(liveAlertsToShow([hold], [listed], options)).toEqual([]);
    expect(coveredLiveAlerts([hold], [listed])).toEqual(["47"]);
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

describe("coveredLiveAlerts", () => {
  it("retires a live alert once the list carries it, so it can't come back once resolved", () => {
    const metrics = live({
      id: "46",
      entityType: "PostVariant",
      entityId: "v1",
      campaignId: "c1",
      message: "Metrics for p1 on Instagram can't be read",
    });
    const analysis = live({ id: "47", entityType: "Client", entityId: "cl1", campaignId: null });
    const listed = [
      open({ id: "metrics:v1", entityType: "PostVariant", entityId: "v1", postId: "p1" }),
      open({
        id: "analyst:cl1:2027-03-01",
        entityType: "Client",
        entityId: "cl1",
        campaignId: null,
      }),
    ];
    const options = { clientId: "cl1", showsBudget: false };

    // Before the list catches up, each has its own row.
    let session = [metrics, analysis];
    expect(liveAlertsToShow(session, [], options)).toEqual(session);
    expect(coveredLiveAlerts(session, [])).toEqual([]);

    // The list carries both: they are retired from the session…
    const retired = new Set(coveredLiveAlerts(session, listed));
    expect([...retired]).toEqual(["46", "47"]);
    session = session.filter((alert) => !retired.has(alert.id));
    expect(liveAlertsToShow(session, listed, options)).toEqual([]);

    // …so once the read succeeds and the week is analysed, nothing comes back.
    expect(liveAlertsToShow(session, [], options)).toEqual([]);
  });

  it("retires a task's alert its campaign's row carries, and keeps what the list doesn't", () => {
    const task = live({ id: "48", entityType: "AgentTask", entityId: "t9", campaignId: "c1" });
    const planning = live({});
    expect(coveredLiveAlerts([task, planning], [open({})])).toEqual(["48"]);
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
    expect(alertActionLabel("/results?client=cl1")).toBe("Open results");
    expect(alertActionLabel("/lab?asset=a1")).toBe("Open ENMO Lab");
    expect(alertActionLabel("/vault?asset=a1")).toBe("Open ENMO Lab");
    expect(alertActionLabel("/somewhere")).toBe("Open");
  });
});
