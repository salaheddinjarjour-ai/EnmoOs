import type { CampaignDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  briefProjects,
  firstBriefText,
  groupByClient,
  openCampaignId,
  UNASSIGNED,
} from "./brief-model";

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
});

describe("briefProjects", () => {
  it("lists every client, briefs or not, and the unresolved briefs last", () => {
    const projects = briefProjects(
      [bayt, { id: "c-cedar", name: "Cedar Clinic" }, atlas],
      campaigns,
    );
    expect(projects.map((project) => [project.name, project.campaigns.length])).toEqual([
      ["Atlas Gym", 1],
      ["Bayt Coffee", 2],
      ["Cedar Clinic", 0],
      ["Client to be confirmed", 1],
    ]);
  });

  it("keeps the briefs of an archived client, after the active ones", () => {
    const projects = briefProjects([atlas], campaigns);
    expect(projects.map((project) => project.name)).toEqual([
      "Atlas Gym",
      "Bayt Coffee",
      "Client to be confirmed",
    ]);
  });

  it("has no unresolved group when every brief has a client", () => {
    expect(briefProjects([bayt], campaigns.slice(0, 2)).map((p) => p.id)).toEqual(["c-bayt"]);
  });
});

describe("firstBriefText", () => {
  it("starts the brief with the notes, then the folder link", () => {
    expect(
      firstBriefText({
        notes: " Iced line launch in March. ",
        folderUrl: "https://drive.example/f",
      }),
    ).toBe("Iced line launch in March.\n\nBrand files: https://drive.example/f");
    expect(firstBriefText({ notes: "", folderUrl: null })).toBe("");
  });
});

describe("openCampaignId", () => {
  it("reads the thread from the address", () => {
    expect(openCampaignId("/brief/cm%20123")).toBe("cm 123");
    expect(openCampaignId("/brief")).toBeNull();
    expect(openCampaignId("/briefing/x")).toBeNull();
  });
});
