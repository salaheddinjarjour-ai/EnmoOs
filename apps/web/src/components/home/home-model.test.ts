import type { ApprovalRequestDto, CampaignDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { nextStep, recentWork, reviewTitle } from "./home-model";

const approval = (clientId: string, canDecide = true): ApprovalRequestDto =>
  ({
    id: `a-${clientId}`,
    canDecide,
    client: { id: clientId, name: `Client ${clientId}` },
    campaign: { id: "c1", name: "Summer" },
  }) as unknown as ApprovalRequestDto;

const campaign = (
  id: string,
  clientId: string | null,
  graph: "PROPOSED" | "APPROVED" | null,
  status: CampaignDto["status"] = "PLANNING",
): CampaignDto =>
  ({
    id,
    name: `Campaign ${id}`,
    status,
    client: clientId ? { id: clientId, name: `Client ${clientId}` } : null,
    latestGraph: graph ? { id: `g-${id}`, version: 2, status: graph } : null,
  }) as unknown as CampaignDto;

describe("nextStep", () => {
  it("puts posts waiting on the viewer first", () => {
    const step = nextStep({
      approvals: [approval("x", false), approval("a"), approval("b")],
      campaigns: [campaign("1", "a", "PROPOSED")],
      clientId: null,
      canApprovePlan: true,
    });
    expect(step).toEqual({
      kind: "review",
      count: 2,
      context: "Client a · Summer",
      href: "/approvals",
    });
  });

  it("counts only the client Home is on", () => {
    const step = nextStep({
      approvals: [approval("a"), approval("b")],
      campaigns: [],
      clientId: "b",
      canApprovePlan: true,
    });
    expect(step).toMatchObject({ kind: "review", count: 1, href: "/approvals?client=b" });
  });

  it("offers a plan waiting to be started when nothing waits for review", () => {
    const step = nextStep({
      approvals: [approval("a", false)],
      campaigns: [campaign("1", "a", "APPROVED"), campaign("2", "a", "PROPOSED")],
      clientId: null,
      canApprovePlan: true,
    });
    expect(step).toEqual({
      kind: "plan",
      campaignName: "Campaign 2",
      context: "Client a · plan v2",
      href: "/brief/2",
      mine: true,
    });
  });

  it("says a plan waits on a manager when the viewer may not start it", () => {
    const step = nextStep({
      approvals: [],
      campaigns: [campaign("2", "a", "PROPOSED")],
      clientId: null,
      canApprovePlan: false,
    });
    expect(step).toMatchObject({ kind: "plan", mine: false });
  });

  it("skips archived campaigns and other clients' plans", () => {
    const campaigns = [campaign("1", "a", "PROPOSED", "ARCHIVED"), campaign("2", "b", "PROPOSED")];
    expect(nextStep({ approvals: [], campaigns, clientId: "a", canApprovePlan: true })).toEqual({
      kind: "clear",
      href: "/lab?client=a",
    });
  });

  it("says so when nothing is waiting", () => {
    expect(
      nextStep({ approvals: [], campaigns: [], clientId: null, canApprovePlan: true }),
    ).toEqual({
      kind: "clear",
      href: "/lab",
    });
  });
});

describe("reviewTitle", () => {
  it("counts in plain words", () => {
    expect(reviewTitle(1)).toBe("1 post needs your review");
    expect(reviewTitle(4)).toBe("4 posts need your review");
  });
});

describe("recentWork", () => {
  it("keeps the newest few, without archived ones, for the client Home is on", () => {
    const campaigns = [
      campaign("1", "a", null),
      campaign("2", "b", null),
      campaign("3", "a", null, "ARCHIVED"),
      campaign("4", "a", null),
    ];
    expect(recentWork(campaigns, null, 2).map((item) => item.id)).toEqual(["1", "2"]);
    expect(recentWork(campaigns, "a").map((item) => item.id)).toEqual(["1", "4"]);
  });
});
