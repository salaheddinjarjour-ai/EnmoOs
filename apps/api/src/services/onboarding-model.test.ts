import { NO_SOURCE, type ManagerOnboardOutput, type OnboardingSource } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  answersAsDiscovery,
  applyAnswers,
  buildFields,
  composeSkillFile,
  lockedFields,
  questionsMessage,
  questionsOf,
  sourceKeyOf,
  splitAnswer,
  stillAsWritten,
  type ClientProfileNow,
} from "./onboarding-model";

const client: ClientProfileNow = {
  name: "Qahwa Co",
  brandVoice: "",
  bannedWords: [],
  visualStyle: {
    palette: {
      primary: "#F5F5F4",
      secondary: "#8B8B90",
      accent: "#A8A29E",
      background: "#060606",
      text: "#F5F5F4",
    },
    typography: { display: "SPACE_GROTESK", body: "INTER" },
    keywords: [],
    lighting: "",
    imagery: "",
    avoid: [],
    overlay: { position: "BOTTOM", scrim: true },
  },
  enabledPlatforms: ["INSTAGRAM", "FACEBOOK", "TIKTOK"],
  logoUrl: null,
  skillFile: null,
};

const guide = (page: number, quote: string): OnboardingSource => ({
  kind: "file",
  ref: "upload_guide",
  page,
  quote,
});

function output(): ManagerOnboardOutput {
  const none = { ...NO_SOURCE };
  return {
    business: { value: "Roasts coffee in Dubai.", source: guide(1, "About us") },
    products: { items: ["Espresso beans", "Cold brew"], source: guide(1, "Products") },
    audience: { value: "Office workers in Dubai.", source: guide(1, "Audience") },
    goals: { items: [], source: none },
    voice: { value: "Warm and short.", source: guide(1, "Tone") },
    bannedWords: { items: ["cheap", "discount"], source: guide(2, "Never say") },
    palette: {
      primary: "#7A4B2A",
      secondary: "",
      accent: "#D9822B",
      background: "",
      text: "",
      source: guide(2, "Colours"),
    },
    typography: { display: "POPPINS", body: "NONE", source: guide(2, "Fonts") },
    keywords: { items: [], source: none },
    imagery: { value: "", source: none },
    avoid: { items: [], source: none },
    themes: { items: [], source: none },
    competitors: { items: [], source: none },
    platforms: { items: ["INSTAGRAM"], source: guide(2, "Platforms") },
    questions: [
      { field: "goals", question: "What should the posts achieve?" },
      { field: "themes", question: "Which topics come back?" },
    ],
  };
}

const labelOf = (source: OnboardingSource) =>
  source.kind === "file" ? `brand-guide.pdf, p. ${source.page}` : source.ref;

function build(overrides: Partial<Parameters<typeof buildFields>[0]> = {}) {
  const out = output();
  return buildFields({
    output: out,
    client,
    locks: new Map(),
    logo: null,
    labelOf,
    questions: questionsOf(out),
    ...overrides,
  });
}

describe("stillAsWritten", () => {
  it("compares strings as written, lists as sets, objects slot by slot", () => {
    expect(stillAsWritten("Warm. ", "Warm.")).toBe(true);
    expect(stillAsWritten("Warmer.", "Warm.")).toBe(false);
    expect(stillAsWritten(["b", "A"], ["a", "b"])).toBe(true);
    expect(stillAsWritten(["a"], ["a", "b"])).toBe(false);
    expect(stillAsWritten({ primary: "#7A4B2A", accent: "#000000" }, { primary: "#7A4B2A" })).toBe(
      true,
    );
    expect(stillAsWritten({ primary: "#111111" }, { primary: "#7A4B2A" })).toBe(false);
    expect(stillAsWritten(null, "x")).toBe(false);
  });
});

describe("lockedFields", () => {
  it("locks nothing before the first accept", () => {
    expect(lockedFields(client, null).size).toBe(0);
  });

  it("locks what the person edited at accept, and what changed by hand since", () => {
    const locks = lockedFields(
      { ...client, brandVoice: "Warm and short.", bannedWords: ["cheap", "discount", "deal"] },
      {
        acceptedAt: new Date("2026-10-28T10:00:00Z"),
        acceptedBy: "Moe",
        applied: {
          voice: { value: "Warm and short.", edited: true },
          bannedWords: { value: ["cheap", "discount"], edited: false },
          palette: { value: { primary: "#F5F5F4" }, edited: false },
          skillFile: { value: "# Qahwa Co", edited: false },
        },
      },
    );
    expect(locks.get("voice")).toBe("Set by Moe on 2026-10-28");
    expect(locks.get("bannedWords")).toBe("Changed by hand since 2026-10-28");
    // The palette still holds what was written: free to propose again.
    expect(locks.has("palette")).toBe(false);
    // The skill file was never saved (null now): changed by hand, and the knowledge fields with it.
    expect(locks.get("skillFile")).toBe("Changed by hand since 2026-10-28");
    expect(locks.get("business")).toBe("Changed by hand since 2026-10-28");
  });
});

describe("buildFields", () => {
  it("states each field against the client, with its source in words", () => {
    const fields = build();
    const voice = fields.texts.find((field) => field.key === "voice")!;
    expect(voice).toMatchObject({
      proposed: "Warm and short.",
      current: "",
      state: "new",
      sourceLabel: "brand-guide.pdf, p. 1",
      keptReason: null,
    });
    expect(fields.texts.find((field) => field.key === "imagery")).toMatchObject({
      state: "empty",
      source: null,
      sourceLabel: null,
    });
    expect(fields.palette).toMatchObject({
      proposed: { primary: "#7A4B2A", accent: "#D9822B" },
      state: "update",
      sourceLabel: "brand-guide.pdf, p. 2",
    });
    expect(fields.typography.proposed).toEqual({ display: "POPPINS" });
    expect(fields.platforms).toMatchObject({ proposed: ["INSTAGRAM"], state: "update" });
    expect(fields.skillFile.state).toBe("new");
    expect(fields.skillFile.proposed).toContain("# Qahwa Co");
    expect(fields.logo).toMatchObject({ uploadId: null, state: "empty" });
  });

  it("marks a client's own value as an update, never pre-empting it", () => {
    const fields = build({ client: { ...client, brandVoice: "Typed at creation." } });
    expect(fields.texts.find((field) => field.key === "voice")).toMatchObject({
      current: "Typed at creation.",
      state: "update",
    });
  });

  it("keeps locked fields: no proposal, no source, the reason given", () => {
    const fields = build({
      locks: new Map([
        ["voice", "Set by Moe on 2026-10-28"],
        ["skillFile", "Changed by hand since 2026-10-28"],
      ]),
      logo: { uploadId: "upload_logo", fileName: "logo.png" },
    });
    expect(fields.texts.find((field) => field.key === "voice")).toMatchObject({
      proposed: "",
      source: null,
      state: "kept",
      keptReason: "Set by Moe on 2026-10-28",
    });
    expect(fields.skillFile).toMatchObject({ proposed: "", state: "kept" });
    expect(fields.logo).toMatchObject({ uploadId: "upload_logo", state: "new" });
  });
});

describe("composeSkillFile", () => {
  it("writes only the sections with something to say, each line with its source, then the open questions", () => {
    const fields = build();
    const text = composeSkillFile("Qahwa Co", fields, questionsOf(output()));
    expect(text).toBe(
      [
        "# Qahwa Co",
        "",
        "## What the business does",
        "Roasts coffee in Dubai. (from brand-guide.pdf, p. 1)",
        "Products and services: Espresso beans, Cold brew (from brand-guide.pdf, p. 1)",
        "",
        "## Who it serves",
        "Office workers in Dubai. (from brand-guide.pdf, p. 1)",
        "",
        "## How it sounds",
        "Warm and short. (from brand-guide.pdf, p. 1)",
        "",
        "## Words and claims",
        "Never say: cheap, discount (from brand-guide.pdf, p. 2)",
        "",
        "## Visual identity",
        "Colours: primary #7A4B2A, accent #D9822B (from brand-guide.pdf, p. 2)",
        "Fonts: display POPPINS (from brand-guide.pdf, p. 2)",
        "",
        "## Platforms",
        "INSTAGRAM (from brand-guide.pdf, p. 2)",
        "",
        "## Open questions",
        "- What should the posts achieve?",
        "- Which topics come back?",
        "",
      ].join("\n"),
    );
    expect(text).not.toContain("—");
  });
});

describe("applyAnswers", () => {
  it("fills a list, a text and the palette from answers, sourced as the answer, and recomposes the file", () => {
    const fields = build();
    const questions = [
      ...questionsOf(output()),
      { id: "q3", field: "palette" as const, question: "Which colours?", answer: null },
      { id: "q4", field: "imagery" as const, question: "What to show?", answer: null },
    ];
    const applied = applyAnswers(
      fields,
      questions,
      [
        { id: "q1", answer: "Sell out the Thursday roast; grow the subscription" },
        { id: "q3", answer: "Brown #7A4B2A and cream #F5E6D3" },
        { id: "q4", answer: "Hands at the roaster." },
        { id: "q9", answer: "nothing" },
      ],
      client,
    );
    expect(applied.unknown).toEqual(["q9"]);
    expect(applied.filled).toEqual(["goals", "palette", "imagery"]);
    expect(applied.fields.lists.find((field) => field.key === "goals")).toMatchObject({
      proposed: ["Sell out the Thursday roast", "grow the subscription"],
      state: "new",
      sourceLabel: "your answer",
      source: { kind: "answer", ref: "q1" },
    });
    expect(applied.fields.palette.proposed).toEqual({ primary: "#7A4B2A", secondary: "#F5E6D3" });
    expect(applied.fields.texts.find((field) => field.key === "imagery")).toMatchObject({
      proposed: "Hands at the roaster.",
      state: "new",
    });
    expect(applied.questions.find((question) => question.id === "q1")?.answer).toBe(
      "Sell out the Thursday roast; grow the subscription",
    );
    expect(applied.fields.skillFile.proposed).toContain("## Goals");
    expect(applied.fields.skillFile.proposed).not.toContain("What should the posts achieve?");
    // The original is untouched.
    expect(fields.lists.find((field) => field.key === "goals")?.proposed).toEqual([]);
    expect(answersAsDiscovery(applied.questions)).toEqual([
      {
        section: "Onboarding",
        question: "What should the posts achieve?",
        answer: "Sell out the Thursday roast; grow the subscription",
      },
      {
        section: "Onboarding",
        question: "Which colours?",
        answer: "Brown #7A4B2A and cream #F5E6D3",
      },
      { section: "Onboarding", question: "What to show?", answer: "Hands at the roaster." },
    ]);
  });

  it("splits an answer into items", () => {
    expect(splitAnswer("Beans, pods and brewing gear; beans.")).toEqual([
      "Beans",
      "pods",
      "brewing gear",
    ]);
  });
});

describe("runs", () => {
  it("keys a run by what it read, in a stable order", () => {
    expect(sourceKeyOf("https://qahwa.example/", ["b", "a"])).toBe("https://qahwa.example/|a|b");
    expect(sourceKeyOf(null, [])).toBe("");
  });

  it("writes the thread message in a few lines", () => {
    const message = questionsMessage(
      "Qahwa Co",
      { files: 3, website: true },
      questionsOf(output()),
    );
    expect(message.split("\n")).toEqual([
      "I read 3 files and the website for Qahwa Co and proposed its profile; it waits on the Profile tab. 2 things the material does not say:",
      "1. What should the posts achieve?",
      "2. Which topics come back?",
      "Answer on the Profile tab and the profile fills itself.",
    ]);
    expect(questionsMessage("Qahwa Co", { files: 0, website: false }, [])).toBe(
      "There is nothing on Qahwa Co's shelf yet, so the profile is open. Nothing is left to ask.",
    );
  });
});
