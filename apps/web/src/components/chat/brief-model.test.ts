import type { CampaignDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { groupByClient, UNASSIGNED } from "./brief-model";

function campaign(id: string, client: { id: string; name: string } | null, createdAt: string) {
  return { id, name: id, client, createdAt } as unknown as CampaignDto;
}

const bayt = { id: "c-bayt", name: "Bayt Coffee" };
const atlas = { id: "c-atlas", name: "Atlas Gym" };
const campaigns = [
  campaign("old-bayt", bayt, "2027-01-01T00:00:00.000Z"),
  campaign("new-bayt", bayt, "2027-02-01T00:00:00.000Z"),
  campaign("loose", null, "2027-01-15T00:00:00.000Z"),
  campaign("atlas-1", atlas, "2027-01-10T00:00:00.000Z"),
];

describe("groupByClient", () => {
  it("groups clients A–Z with the unresolved last, newest brief first", () => {
    expect(
      groupByClient(campaigns).map((group) => [group.id, group.campaigns.map((c) => c.id)]),
    ).toEqual([
      ["c-atlas", ["atlas-1"]],
      ["c-bayt", ["new-bayt", "old-bayt"]],
      [UNASSIGNED, ["loose"]],
    ]);
  });

  it("has no unresolved group when every campaign has a client", () => {
    expect(groupByClient(campaigns.slice(0, 2)).map((group) => group.id)).toEqual(["c-bayt"]);
  });
});
