import type { OnboardingFields, OnboardingProposalDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  chosenCount,
  draftErrors,
  draftToRequest,
  filledCount,
  isRunActive,
  keptWords,
  knowledgeFields,
  nextAction,
  proposalToReview,
  statusLine,
  summarizeSources,
  toReviewDraft,
} from "./onboarding-model";

const source = { kind: "file" as const, ref: "upload_guide", page: 1, quote: "Tone: warm" };

function fields(overrides: Partial<OnboardingFields> = {}): OnboardingFields {
  return {
    texts: [
      {
        key: "business",
        proposed: "Roasts coffee.",
        current: "",
        source,
        sourceLabel: "guide.pdf, p. 1",
        state: "new",
        keptReason: null,
      },
      {
        key: "audience",
        proposed: "",
        current: "",
        source: null,
        sourceLabel: null,
        state: "empty",
        keptReason: null,
      },
      {
        key: "voice",
        proposed: "Warm and short.",
        current: "",
        source,
        sourceLabel: "guide.pdf, p. 1",
        state: "new",
        keptReason: null,
      },
      {
        key: "imagery",
        proposed: "Hands at the roaster.",
        current: "Stock photos.",
        source,
        sourceLabel: "guide.pdf, p. 1",
        state: "update",
        keptReason: null,
      },
    ],
    lists: [
      {
        key: "products",
        proposed: ["Beans"],
        current: [],
        source,
        sourceLabel: "guide.pdf, p. 1",
        state: "new",
        keptReason: null,
      },
      {
        key: "goals",
        proposed: [],
        current: [],
        source: null,
        sourceLabel: null,
        state: "empty",
        keptReason: null,
      },
      {
        key: "bannedWords",
        proposed: [],
        current: ["cheap"],
        source: null,
        sourceLabel: null,
        state: "kept",
        keptReason: "Set by Moe on 2026-10-28",
      },
      {
        key: "keywords",
        proposed: ["warm"],
        current: [],
        source,
        sourceLabel: "guide.pdf, p. 1",
        state: "new",
        keptReason: null,
      },
      {
        key: "avoid",
        proposed: [],
        current: [],
        source: null,
        sourceLabel: null,
        state: "empty",
        keptReason: null,
      },
      {
        key: "themes",
        proposed: [],
        current: [],
        source: null,
        sourceLabel: null,
        state: "empty",
        keptReason: null,
      },
      {
        key: "competitors",
        proposed: [],
        current: [],
        source: null,
        sourceLabel: null,
        state: "empty",
        keptReason: null,
      },
    ],
    palette: {
      key: "palette",
      proposed: { primary: "#7A4B2A" },
      current: {
        primary: "#F5F5F4",
        secondary: "#8B8B90",
        accent: "#A8A29E",
        background: "#060606",
        text: "#F5F5F4",
      },
      source,
      sourceLabel: "guide.pdf, p. 1",
      state: "update",
      keptReason: null,
    },
    typography: {
      key: "typography",
      proposed: {},
      current: { display: "SPACE_GROTESK", body: "INTER" },
      source: null,
      sourceLabel: null,
      state: "empty",
      keptReason: null,
    },
    platforms: {
      key: "platforms",
      proposed: ["INSTAGRAM"],
      current: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
      source,
      sourceLabel: "guide.pdf, p. 1",
      state: "update",
      keptReason: null,
    },
    skillFile: { proposed: "# Qahwa Co", current: null, state: "new", keptReason: null },
    logo: {
      uploadId: "upload_logo",
      fileName: "logo.png",
      current: null,
      state: "new",
      keptReason: null,
    },
    ...overrides,
  };
}

function proposal(overrides: Partial<OnboardingProposalDto> = {}): OnboardingProposalDto {
  return {
    id: "p1",
    clientId: "c1",
    status: "READY",
    trigger: "create",
    sources: [
      {
        kind: "website",
        id: "https://qahwa.example/",
        label: "https://qahwa.example/",
        status: "read",
        detail: "",
        pages: 1,
      },
      { kind: "upload", id: "u1", label: "guide.pdf", status: "read", detail: "2 pages", pages: 2 },
      {
        kind: "upload",
        id: "u2",
        label: "broken.pdf",
        status: "unreadable",
        detail: "No pages",
        pages: 0,
      },
      { kind: "upload", id: "u3", label: "clip.mp4", status: "waiting", detail: "", pages: 0 },
    ],
    fields: fields(),
    questions: [
      { id: "q1", field: "goals", question: "What should the posts achieve?", answer: null },
      { id: "q2", field: "avoid", question: "Never show?", answer: "plastic" },
    ],
    error: null,
    createdBy: null,
    acceptedBy: null,
    acceptedAt: null,
    createdAt: "2026-10-28T10:00:00.000Z",
    updatedAt: "2026-10-28T10:00:00.000Z",
    ...overrides,
  };
}

describe("the status line", () => {
  it("says what was read, what could not be, and how many questions are open", () => {
    expect(statusLine([proposal()])).toBe(
      "Proposed 7 fields from 1 file and the website · 1 file unreadable · 1 transcript still coming · 1 question.",
    );
    expect(nextAction([proposal()])).toBe("Answer the questions, then accept or edit each field.");
    expect(statusLine([proposal({ status: "RUNNING" })])).toBe(
      "Reading the client's files and website…",
    );
    expect(isRunActive([proposal({ status: "QUEUED" })])).toBe(true);
    expect(statusLine([])).toBe("Nothing read yet.");
    expect(nextAction([])).toBe("Add files or a website, then read the material.");
    expect(
      statusLine([proposal({ status: "ACCEPTED", acceptedBy: { id: "u", name: "Moe" } })]),
    ).toBe("Accepted by Moe.");
    expect(statusLine([proposal({ status: "FAILED", error: "The PDF is encrypted." })])).toBe(
      "Could not read the material: The PDF is encrypted.",
    );
  });

  it("reviews the newest READY proposal and counts its sources", () => {
    const older = proposal({ id: "p0", status: "ACCEPTED" });
    expect(proposalToReview([proposal(), older])?.id).toBe("p1");
    expect(proposalToReview([older])).toBeNull();
    expect(summarizeSources(proposal().sources)).toEqual({
      files: 3,
      read: 1,
      unreadable: 1,
      waiting: 1,
      website: "read",
    });
    expect(filledCount(fields())).toBe(7);
  });
});

describe("the review draft", () => {
  it("ticks what the client has nothing for, leaves updates and kept fields alone", () => {
    const draft = toReviewDraft(fields());
    expect(draft.texts.voice).toEqual({ use: true, text: "Warm and short." });
    expect(draft.texts.imagery).toEqual({ use: false, text: "Hands at the roaster." });
    expect(draft.lists.bannedWords).toEqual({ use: false, items: [] });
    expect(draft.lists.keywords).toEqual({ use: true, items: ["warm"] });
    expect(draft.palette).toEqual({ use: false, hex: { primary: "#7A4B2A" } });
    expect(draft.typography).toEqual({ use: false, fonts: {} });
    expect(draft.platforms).toEqual({ use: false, items: ["INSTAGRAM"] });
    expect(draft.skill).toEqual({ use: true, text: "# Qahwa Co" });
    expect(draft.logo).toEqual({ use: true });
    expect(chosenCount(draft)).toBe(4);
    expect(knowledgeFields(fields()).map((field) => field.key)).toEqual(["business", "products"]);
  });

  it("finds the problems with ticked parts", () => {
    const draft = toReviewDraft(fields());
    expect(draftErrors(draft)).toEqual({});
    draft.texts.voice.text = "  ";
    draft.lists.keywords.items = [];
    draft.palette = { use: true, hex: { primary: "brown" } };
    draft.skill.text = "";
    expect(draftErrors(draft)).toEqual({
      voice: "Write it, or untick it",
      keywords: "Add one, or untick it",
      palette: "Use colours like #7A4B2A",
      skill: "Write it, or untick it",
    });
  });

  it("sends exactly the ticked parts, as edited", () => {
    const draft = toReviewDraft(fields());
    draft.texts.voice.text = " Warm, short, ours. ";
    draft.palette.use = true;
    draft.palette.hex.primary = "#7a4b2a";
    draft.platforms.use = true;
    expect(draftToRequest(draft, fields())).toEqual({
      brandVoice: "Warm, short, ours.",
      imagery: null,
      bannedWords: null,
      keywords: ["warm"],
      avoid: null,
      palette: { primary: "#7A4B2A" },
      typography: null,
      enabledPlatforms: ["INSTAGRAM"],
      logoUploadId: "upload_logo",
      skillFile: "# Qahwa Co",
    });
    expect(keptWords("Set by Moe on 2026-10-28")).toBe("Kept · Set by Moe on 2026-10-28");
  });
});
