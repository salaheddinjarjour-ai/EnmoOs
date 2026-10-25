import type { CampaignDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { followUpBrief, planRows } from "./plans-model";

function campaign(
  id: string,
  overrides: Partial<CampaignDto> & { graph?: CampaignDto["latestGraph"] } = {},
): CampaignDto {
  const { graph, ...rest } = overrides;
  return {
    id,
    name: id,
    client: { id: "bayt", name: "Bayt Coffee" },
    status: "PRODUCING",
    latestGraph: graph === undefined ? { id: `g-${id}`, version: 1, status: "APPROVED" } : graph,
    updatedAt: "2027-02-01T00:00:00.000Z",
    ...rest,
  } as CampaignDto;
}

describe("planRows", () => {
  it("puts plans waiting for a decision first, then the newest", () => {
    const rows = planRows(
      [
        campaign("old", { updatedAt: "2027-01-01T00:00:00.000Z" }),
        campaign("waiting", {
          status: "PLANNING",
          graph: { id: "g", version: 2, status: "PROPOSED" },
          updatedAt: "2026-12-01T00:00:00.000Z",
        }),
        campaign("new", { updatedAt: "2027-03-01T00:00:00.000Z" }),
      ],
      null,
    );
    expect(rows.map((row) => [row.campaign.id, row.waiting])).toEqual([
      ["waiting", true],
      ["new", false],
      ["old", false],
    ]);
  });

  it("leaves out briefs without a plan, archived campaigns and other clients", () => {
    const rows = planRows(
      [
        campaign("briefing", { status: "BRIEFING", graph: null }),
        campaign("archived", { status: "ARCHIVED" }),
        campaign("atlas", { client: { id: "atlas", name: "Atlas Gym" } }),
        campaign("mine"),
      ],
      "bayt",
    );
    expect(rows.map((row) => row.campaign.id)).toEqual(["mine"]);
  });
});

describe("followUpBrief", () => {
  it("names the plan it builds on and keeps the ask as typed", () => {
    expect(followUpBrief("Ramadan — Iced Line", "Make it three months, more reels.")).toBe(
      'Follow-up to the approved plan "Ramadan — Iced Line": Make it three months, more reels.',
    );
  });
});
