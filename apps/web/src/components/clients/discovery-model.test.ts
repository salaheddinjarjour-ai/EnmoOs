import {
  defaultApprovalChain,
  defaultVisualStyle,
  profileFromDiscovery,
  type ClientDiscovery,
  type ClientDto,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  discoveryNotes,
  filledFields,
  importNote,
  paletteColorNote,
  paletteIsGuessed,
  startingPalette,
} from "./discovery-model";

const NOW = "2026-10-25T08:00:00.000Z";

// The answers the notes are about, from the agency's own questionnaire (its first client).
const DISCOVERY: ClientDiscovery = {
  source: "ENMO discovery.csv",
  importedAt: NOW,
  answers: [
    {
      section: "Brand Overview",
      question: "What is the official brand name?",
      answer: "ENMO - إنمو",
    },
    {
      section: "Visual Identity",
      question: "What are the official brand colors?",
      answer: "Green, Almost Black, White",
    },
    {
      section: "Visual Identity",
      question: "What fonts/typefaces should be used?",
      answer: "TAJAWAL, POPPINS",
    },
    {
      section: "Social Media Design",
      question: "Which platforms require creative assets?",
      answer: "Instagram, Facebook, LinkedIn, X/Twitter, Behance, and YouTube",
    },
  ],
};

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
    enabledPlatforms: ["INSTAGRAM", "FACEBOOK"],
    discovery: DISCOVERY,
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

describe("the New client dialog's import note", () => {
  it("names the platforms EnmoOS doesn't post to instead of dropping them", () => {
    const profile = profileFromDiscovery(DISCOVERY.answers);
    expect(filledFields(profile)).toEqual(["name", "fonts", "platforms"]);
    expect(importNote(DISCOVERY, profile)).toBe(
      "4 answers from ENMO discovery.csv. Filled in: name, fonts, platforms. Also asked for LinkedIn, X, Behance and YouTube, which EnmoOS doesn't post to yet. All answers are kept with the client for the agents.",
    );
  });

  it("offers a starting palette from the colour names, marked as guesses", () => {
    const profile = profileFromDiscovery(DISCOVERY.answers);
    expect(paletteIsGuessed(profile)).toBe(true);
    const palette = startingPalette(profile);
    expect(Object.keys(palette)).toEqual(["primary", "background", "text"]);
    expect(palette.text).toBe("#FFFFFF");
    expect(startingPalette({})).toEqual({});
  });

  it("says 'to read on the background' only of the text colour it picked, not of the client's codes", () => {
    expect(paletteColorNote("text", { hex: "#111111", name: null, guessed: true })).toBe(
      "to read on the background (a guess)",
    );
    expect(paletteColorNote("primary", { hex: "#0A3E9E", name: null, guessed: false })).toBe("");
    expect(paletteColorNote("text", { hex: "#FFFFFF", name: null, guessed: false })).toBe("");
    expect(paletteColorNote("primary", { hex: "#2E7D32", name: "Green", guessed: true })).toBe(
      "Green (a guess)",
    );
    expect(paletteColorNote("accent", { hex: "#FF5A00", name: "Orange", guessed: false })).toBe(
      "Orange",
    );
  });
});

describe("the Discovery tab's notes", () => {
  it("names the other platforms, and asks for the colours while the palette is the default", () => {
    expect(discoveryNotes(client())).toEqual([
      "Also asked for LinkedIn, X, Behance and YouTube. EnmoOS doesn't post there yet, so plan those by hand.",
      "Colours named: “Green, Almost Black, White”. The palette is still the default greys: set it on the Visual style tab, or read the website on the Profile tab.",
    ]);
  });

  it("stops asking for colours once the palette is set, and says nothing without a questionnaire", () => {
    const style = defaultVisualStyle();
    style.palette.primary = "#4ADE80";
    expect(discoveryNotes(client({ visualStyle: style }))).toHaveLength(1);
    expect(discoveryNotes(client({ discovery: null }))).toEqual([]);
  });
});
