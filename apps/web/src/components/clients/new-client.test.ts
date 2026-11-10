import { defaultApprovalChain, defaultVisualStyle, type ClientDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { clientPath, createdNotice } from "./new-client";

const NOW = "2026-10-25T08:00:00.000Z";

function client(overrides: Partial<ClientDto> = {}): ClientDto {
  return {
    id: "c1",
    name: "ENMO",
    slug: "enmo",
    timezone: "UTC",
    brandVoice: "",
    visualStyle: defaultVisualStyle(),
    bannedWords: [],
    approvalChain: defaultApprovalChain(),
    enabledPlatforms: ["INSTAGRAM"],
    discovery: null,
    website: null,
    logoUrl: null,
    requireClientApproval: false,
    scheduleApproval: true,
    createdById: null,
    inSetup: false,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("after Create client", () => {
  it("opens the new client's page", () => {
    expect(clientPath("c1")).toBe("/clients/c1");
    expect(clientPath("a/b c")).toBe("/clients/a%2Fb%20c");
  });

  it("confirms it, and says the website is being read when one was given", () => {
    expect(createdNotice(client({ website: "https://www.enmo.marketing/" }))).toEqual({
      title: "ENMO added",
      description:
        "Reading enmo.marketing for a logo, colours and fonts. You review what it finds on the Profile tab before anything is applied.",
    });
    expect(createdNotice(client())).toEqual({
      title: "ENMO added",
      description: "Refine its voice, look and approval chain here.",
    });
  });
});
