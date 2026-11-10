import {
  ApplyBrandKitRequest,
  SKILL_MAX_CHARS,
  defaultApprovalChain,
  defaultVisualStyle,
  guessColor,
  type BrandKitProposalDto,
  type ClientDto,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  brandKitNotice,
  chosenCount,
  currentNote,
  draftErrors,
  draftToRequest,
  guessedPaletteSlots,
  isScanActive,
  paletteSlotIsSet,
  proposalToReview,
  skillIsDirty,
  toReviewDraft,
  typeSlotIsSet,
  VOICE_MAX_CHARS,
} from "./profile-model";

const NOW = "2026-10-11T08:00:00.000Z";

function client(overrides: Partial<ClientDto> = {}): ClientDto {
  return {
    id: "c1",
    name: "Qahwa Co",
    slug: "qahwa-co",
    timezone: "Asia/Dubai",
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

function proposal(overrides: Partial<BrandKitProposalDto> = {}): BrandKitProposalDto {
  return {
    id: "p1",
    clientId: "c1",
    url: "https://qahwa.example/",
    status: "READY",
    findings: {
      pageUrl: "https://qahwa.example/",
      title: "Qahwa Co",
      siteName: "Qahwa Co",
      description: null,
      language: "en",
      colors: [{ hex: "#7A4B2A", uses: 5, role: "primary", source: "css-variable" }],
      fonts: [{ family: "Poppins", uses: 2, brandFont: "POPPINS" }],
      logos: [
        { url: "https://qahwa.example/logo.svg", kind: "page-logo", alt: null },
        { url: "https://qahwa.example/favicon.ico", kind: "icon", alt: null },
      ],
      images: [],
      headings: [],
      paragraphs: [],
      stylesheetsRead: 1,
      suggestion: {
        voiceSummary: "Warm and plain.",
        skillFile: "# Qahwa Co\n\n## Open questions\n- Hours?",
        palette: {
          primary: "#7A4B2A",
          secondary: null,
          accent: "#D9822B",
          background: null,
          text: null,
        },
        typography: { display: "POPPINS", body: null },
        keywords: ["warm"],
      },
    },
    voiceSummary: "Warm and plain.",
    error: null,
    createdBy: null,
    createdAt: NOW,
    updatedAt: NOW,
    appliedAt: null,
    ...overrides,
  };
}

describe("toReviewDraft", () => {
  it("ticks what the proposal offers that the client does not already have", () => {
    const draft = toReviewDraft(proposal(), client(), null);
    expect(draft.website).toBe(true);
    expect(draft.logo).toEqual({ use: true, url: "https://qahwa.example/logo.svg" });
    expect(draft.palette.primary).toEqual({ use: true, hex: "#7A4B2A" });
    expect(draft.palette.accent).toEqual({ use: true, hex: "#D9822B" });
    // Where the model offered nothing, the box shows what the client has and stays unticked.
    expect(draft.palette.secondary.use).toBe(false);
    expect(draft.palette.secondary.hex).toBe(defaultVisualStyle().palette.secondary);
    expect(draft.typography.display).toEqual({ use: true, font: "POPPINS" });
    expect(draft.typography.body).toEqual({
      use: false,
      font: defaultVisualStyle().typography.body,
    });
    expect(draft.voice).toEqual({ use: true, text: "Warm and plain." });
    expect(draft.skill.use).toBe(true);
    expect(chosenCount(draft)).toBe(6);
  });

  it("leaves unticked what the client already has", () => {
    const style = defaultVisualStyle();
    style.palette.primary = "#7a4b2a";
    style.typography.display = "POPPINS";
    const draft = toReviewDraft(
      proposal(),
      client({
        website: "https://qahwa.example/",
        logoUrl: "https://qahwa.example/old.png",
        brandVoice: "Warm and plain.",
        visualStyle: style,
      }),
      "# Qahwa Co\n\n## Open questions\n- Hours?",
    );
    expect(draft.website).toBe(false);
    expect(draft.logo.use).toBe(false);
    expect(draft.palette.primary.use).toBe(false);
    expect(draft.typography.display.use).toBe(false);
    expect(draft.voice.use).toBe(false);
    expect(draft.skill.use).toBe(false);
    expect(draft.palette.accent.use).toBe(true);
    expect(chosenCount(draft)).toBe(1);
  });

  it("keeps what the client already set: a hand-set colour, its fonts, its skill file and site", () => {
    // Barada's hand-set blue must not give way to the site's orange because Apply was pressed.
    const style = defaultVisualStyle();
    style.palette.primary = "#0A3E9E";
    style.typography.display = "TAJAWAL";
    const offer = proposal();
    offer.findings!.suggestion!.palette.primary = "#FF5A00";
    const draft = toReviewDraft(
      offer,
      client({ visualStyle: style, website: "https://www.qahwa.example/" }),
      "# Qahwa Co\n\nWritten by the team.",
    );
    expect(draft.palette.primary).toEqual({ use: false, hex: "#FF5A00" });
    expect(draft.typography.display).toEqual({ use: false, font: "POPPINS" });
    expect(draft.skill.use).toBe(false);
    expect(draft.website).toBe(false);
    // A slot still on the default greys is empty: the site's colour is ticked there.
    expect(draft.palette.accent).toEqual({ use: true, hex: "#D9822B" });
    expect(chosenCount(draft)).toBe(3);
    // Ticking the site's colour still replaces the current one.
    draft.palette.primary.use = true;
    expect(draftToRequest(draft).palette).toEqual({ primary: "#FF5A00", accent: "#D9822B" });
  });

  it("treats colours guessed from the questionnaire's names like empty slots", () => {
    // Created from the questionnaire with no website: its guesses were saved as the palette.
    const discovery = {
      source: "discovery.csv",
      importedAt: NOW,
      answers: [
        {
          section: "Visual Identity",
          question: "What are the official brand colors?",
          answer: "Green, Almost Black, #FF5A00",
        },
      ],
    };
    const style = defaultVisualStyle();
    style.palette.primary = guessColor("Green")!;
    style.palette.background = guessColor("Almost Black")!;
    style.palette.text = "#FFFFFF";
    // A code the client wrote is theirs: kept like any colour set by hand.
    style.palette.secondary = "#FF5A00";
    const offer = proposal();
    offer.findings!.suggestion!.palette = {
      primary: "#4ADE80",
      secondary: "#D9822B",
      accent: null,
      background: "#0B0B0C",
      text: "#F5F5F5",
    };
    const draft = toReviewDraft(offer, client({ discovery, visualStyle: style }), null);
    expect([...guessedPaletteSlots(client({ discovery, visualStyle: style }))]).toEqual([
      "primary",
      "background",
      "text",
    ]);
    expect(draft.palette.primary).toEqual({ use: true, hex: "#4ADE80" });
    expect(draft.palette.background).toEqual({ use: true, hex: "#0B0B0C" });
    expect(draft.palette.text).toEqual({ use: true, hex: "#F5F5F5" });
    expect(draft.palette.secondary).toEqual({ use: false, hex: "#D9822B" });
    // Once someone changes a guessed colour by hand, it is theirs too.
    style.palette.primary = "#22C55E";
    expect(
      toReviewDraft(offer, client({ discovery, visualStyle: style }), null).palette.primary.use,
    ).toBe(false);
  });

  it("says what each row does: keep the current value, replace it, or fill the default", () => {
    expect(currentNote(false, true)).toBe("Keep current");
    expect(currentNote(true, true)).toBe("Replaces");
    expect(currentNote(true, false)).toBe("Default");
    const style = defaultVisualStyle();
    expect(paletteSlotIsSet(style, "primary")).toBe(false);
    style.palette.primary = "#0a3e9e";
    expect(paletteSlotIsSet(style, "primary")).toBe(true);
    expect(typeSlotIsSet(style, "body")).toBe(false);
    style.typography.body = "POPPINS";
    expect(typeSlotIsSet(style, "body")).toBe(true);
  });

  it("offers the website's voice but never pre-ticks it over a voice the team already wrote", () => {
    // The voice has no earlier versions to go back to: one click must not replace written words.
    const draft = toReviewDraft(
      proposal(),
      client({ brandVoice: "Plain, short, never salesy. Written by the account manager." }),
      null,
    );
    expect(draft.voice).toEqual({ use: false, text: "Warm and plain." });
    expect(draft.skill.use).toBe(true);
  });

  it("copes with a proposal that has no findings", () => {
    const draft = toReviewDraft(proposal({ findings: null }), client(), null);
    expect(draft.logo).toEqual({ use: false, url: null });
    expect(draft.voice).toEqual({ use: false, text: "" });
    expect(draft.skill).toEqual({ use: false, text: "" });
    expect(chosenCount(draft)).toBe(1);
  });
});

describe("draftToRequest", () => {
  it("asks for exactly the ticked parts, with the person's edits", () => {
    const draft = toReviewDraft(proposal(), client(), null);
    draft.palette.accent.hex = " #112233 ";
    draft.palette.primary.use = false;
    draft.voice.text = "  Edited voice.  ";
    draft.logo.url = "https://qahwa.example/favicon.ico";
    draft.skill.use = false;
    const request = draftToRequest(draft);
    expect(request).toEqual({
      website: true,
      logoUrl: "https://qahwa.example/favicon.ico",
      palette: { accent: "#112233" },
      typography: { display: "POPPINS" },
      voice: "Edited voice.",
      skill: null,
    });
    // The API accepts what the draft builds.
    expect(ApplyBrandKitRequest.safeParse(request).success).toBe(true);
  });

  it("sends null for every part that is not ticked", () => {
    const draft = toReviewDraft(proposal({ findings: null }), client(), null);
    expect(draftToRequest(draft)).toEqual({
      website: true,
      logoUrl: null,
      palette: null,
      typography: null,
      voice: null,
      skill: null,
    });
  });
});

describe("draftErrors", () => {
  it("passes a draft built from a proposal", () => {
    expect(draftErrors(toReviewDraft(proposal(), client(), null))).toEqual({});
  });

  it("catches a bad colour, an empty or over-long text and a missing logo, only when ticked", () => {
    const draft = toReviewDraft(proposal(), client(), null);
    draft.palette.accent.hex = "orange";
    draft.palette.secondary = { use: false, hex: "nonsense" };
    draft.voice.text = " ";
    draft.skill.text = "x".repeat(SKILL_MAX_CHARS + 1);
    draft.logo.url = null;
    expect(draftErrors(draft)).toEqual({
      logo: "Pick a logo",
      "palette.accent": "Use a colour like #7A4B2A",
      voice: "Write the voice, or untick it",
      skill: "Keep it under 20,000 characters",
    });
    draft.voice.text = "v".repeat(VOICE_MAX_CHARS + 1);
    expect(draftErrors(draft).voice).toBe("Keep it under 10,000 characters");
    draft.voice.use = false;
    draft.skill.use = false;
    draft.logo.use = false;
    draft.palette.accent.use = false;
    expect(draftErrors(draft)).toEqual({});
  });
});

describe("scans", () => {
  it("knows when one is still going, and which proposal to review", () => {
    const ready = proposal({ id: "new" });
    const older = proposal({ id: "old" });
    expect(isScanActive([ready])).toBe(false);
    expect(isScanActive([proposal({ status: "QUEUED" }), ready])).toBe(true);
    expect(isScanActive([proposal({ status: "RUNNING" })])).toBe(true);
    expect(proposalToReview([proposal({ status: "APPLIED" }), ready, older])?.id).toBe("new");
    expect(proposalToReview([proposal({ status: "FAILED" })])).toBeNull();
    expect(proposalToReview([])).toBeNull();
  });

  it("announces a scan on the client page while it reads the site, and once it is ready", () => {
    expect(brandKitNotice([proposal({ status: "RUNNING" })])).toEqual({
      kind: "reading",
      text: "Reading qahwa.example for a logo, colours and fonts. The proposal appears on the Profile tab.",
    });
    expect(brandKitNotice([proposal()])).toEqual({
      kind: "ready",
      text: "A brand kit from qahwa.example is ready to review on the Profile tab. Nothing changes until you apply it.",
    });
    expect(brandKitNotice([proposal({ status: "APPLIED" })])).toBeNull();
    expect(brandKitNotice([])).toBeNull();
  });
});

describe("skillIsDirty", () => {
  it("ignores line endings and trailing space, but not words", () => {
    expect(skillIsDirty("a\nb\n", "a\r\nb")).toBe(false);
    expect(skillIsDirty("a\nb  \n\n", "a\nb")).toBe(false);
    expect(skillIsDirty("a\nb", "a\nc")).toBe(true);
    expect(skillIsDirty(" a", "a")).toBe(true);
    expect(skillIsDirty("", "")).toBe(false);
  });
});
