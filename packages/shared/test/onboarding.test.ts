import { describe, expect, it } from "vitest";
import {
  AcceptOnboardingRequest,
  AnswerOnboardingRequest,
  ManagerOnboardOutput,
  NO_SOURCE,
  ONBOARDING_FIELD_KEYS,
  ONBOARDING_FIELD_LABEL,
  ONBOARDING_FIELD_TARGET,
  ONBOARDING_LIMITS,
  onboardingFieldFilled,
  validateOnboarding,
  type BrandContext,
  type ManagerOnboardInput,
  type OnboardingSource,
} from "../src";

const brand: BrandContext = {
  clientId: "client_qahwa",
  name: "Qahwa Co",
  timezone: "Asia/Dubai",
  brandVoice: "",
  bannedWords: ["cheap"],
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
  platforms: ["INSTAGRAM"],
  discovery: [{ section: "Brand", question: "Who is the audience?", answer: "Parents in Dubai" }],
};

const DOC = "upload_guide";
const SITE = "https://qahwa.example/";

function input(overrides: Partial<ManagerOnboardInput> = {}): ManagerOnboardInput {
  return {
    brand,
    website: {
      pageUrl: SITE,
      title: "Qahwa Co",
      siteName: "Qahwa Co",
      description: "Coffee.",
      language: "en",
      colors: [],
      fonts: [],
      logos: [],
      images: [],
      headings: [],
      paragraphs: [],
      stylesheetsRead: 0,
    },
    documents: [
      {
        id: DOC,
        fileName: "brand-guide.pdf",
        kind: "pdf",
        note: "",
        pages: [
          { page: 1, label: "p. 1", text: "Audience: parents." },
          { page: 2, label: "p. 2", text: "Voice: warm." },
        ],
        truncated: false,
      },
    ],
    locked: [],
    ...overrides,
  };
}

const file = (page: number, quote = "words"): OnboardingSource => ({
  kind: "file",
  ref: DOC,
  page,
  quote,
});

function output(overrides: Partial<ManagerOnboardOutput> = {}): ManagerOnboardOutput {
  const empty = { value: "", source: { ...NO_SOURCE } };
  const none = { items: [], source: { ...NO_SOURCE } };
  return ManagerOnboardOutput.parse({
    business: { value: "Roasts coffee in Dubai.", source: file(1) },
    products: none,
    audience: { value: "Parents in Dubai.", source: file(1, "Audience: parents.") },
    goals: none,
    voice: empty,
    bannedWords: none,
    palette: {
      primary: "",
      secondary: "",
      accent: "",
      background: "",
      text: "",
      source: { ...NO_SOURCE },
    },
    typography: { display: "NONE", body: "NONE", source: { ...NO_SOURCE } },
    keywords: none,
    imagery: empty,
    avoid: none,
    themes: none,
    competitors: none,
    platforms: { items: [], source: { ...NO_SOURCE } },
    questions: [{ field: "goals", question: "What should posts achieve this quarter?" }],
    ...overrides,
  });
}

const paths = (issues: { path: string }[]) => issues.map((issue) => issue.path);

describe("the onboarding contract", () => {
  it("names every field once, with a label and a target", () => {
    expect(ONBOARDING_FIELD_KEYS).toHaveLength(14);
    for (const key of ONBOARDING_FIELD_KEYS) {
      expect(ONBOARDING_FIELD_LABEL[key].length).toBeGreaterThan(0);
      expect(["client", "skill"]).toContain(ONBOARDING_FIELD_TARGET[key]);
    }
  });

  it("accepts a proposal whose values each name their source", () => {
    expect(validateOnboarding(output(), input())).toEqual([]);
    expect(onboardingFieldFilled(output(), "audience")).toBe(true);
    expect(onboardingFieldFilled(output(), "voice")).toBe(false);
    expect(onboardingFieldFilled(output(), "palette")).toBe(false);
  });

  it("refuses a value with no source, and a source that was never given", () => {
    const unsourced = output({ voice: { value: "Warm.", source: { ...NO_SOURCE } } });
    expect(paths(validateOnboarding(unsourced, input()))).toEqual(["voice.source.kind"]);

    const wrongDoc = output({ voice: { value: "Warm.", source: { ...file(1), ref: "nope" } } });
    expect(paths(validateOnboarding(wrongDoc, input()))).toEqual(["voice.source.ref"]);

    const wrongPage = output({ voice: { value: "Warm.", source: file(9) } });
    expect(paths(validateOnboarding(wrongPage, input()))).toEqual(["voice.source.page"]);

    const noSite = output({
      voice: { value: "Warm.", source: { kind: "website", ref: SITE, page: 0, quote: "" } },
    });
    expect(validateOnboarding(noSite, input())).toEqual([]);
    expect(paths(validateOnboarding(noSite, input({ website: null })))).toEqual([
      "voice.source.ref",
    ]);

    const discovery = output({
      voice: {
        value: "Warm.",
        source: { kind: "discovery", ref: "Who is the audience?", page: 0, quote: "" },
      },
    });
    expect(validateOnboarding(discovery, input())).toEqual([]);
    const wrongQuestion = output({
      voice: { value: "Warm.", source: { kind: "discovery", ref: "Budget?", page: 0, quote: "" } },
    });
    expect(paths(validateOnboarding(wrongQuestion, input()))).toEqual(["voice.source.ref"]);

    const answer = output({
      voice: { value: "Warm.", source: { kind: "answer", ref: "", page: 0, quote: "" } },
    });
    expect(paths(validateOnboarding(answer, input()))).toEqual(["voice.source.kind"]);
  });

  it("wants no source on an empty field", () => {
    const stray = output({ voice: { value: "", source: file(1) } });
    expect(paths(validateOnboarding(stray, input()))).toEqual(["voice.source.kind"]);
  });

  it("keeps lists short, unique and non-empty", () => {
    const list = output({
      products: { items: ["Beans", "beans", "", "x".repeat(81)], source: file(1) },
    });
    expect(paths(validateOnboarding(list, input()))).toEqual([
      "products.items[1]",
      "products.items[2]",
      "products.items[3]",
    ]);
    const long = output({
      products: {
        items: Array.from({ length: ONBOARDING_LIMITS.listItems + 1 }, (_, i) => `item ${i}`),
        source: file(1),
      },
    });
    expect(paths(validateOnboarding(long, input()))).toEqual(["products"]);
  });

  it("holds the questions to five, one per open field, each a real question", () => {
    const tooMany = output({
      questions: ["goals", "products", "voice", "themes", "competitors", "platforms"].map(
        (field) => ({ field, question: `What about ${field}?` }),
      ) as ManagerOnboardOutput["questions"],
    });
    expect(paths(validateOnboarding(tooMany, input()))).toEqual(["questions"]);

    const twice = output({
      questions: [
        { field: "goals", question: "One?" },
        { field: "goals", question: "Two?" },
      ],
    });
    expect(paths(validateOnboarding(twice, input()))).toEqual(["questions[1].field"]);

    const answered = output({ questions: [{ field: "audience", question: "Who?" }] });
    expect(paths(validateOnboarding(answered, input()))).toEqual(["questions[0].field"]);

    const locked = output({ questions: [{ field: "goals", question: "Why?" }] });
    expect(paths(validateOnboarding(locked, input({ locked: ["goals"] })))).toEqual([
      "questions[0].field",
    ]);

    const notAQuestion = output({ questions: [{ field: "goals", question: "Tell me the goals" }] });
    expect(paths(validateOnboarding(notAQuestion, input()))).toEqual(["questions[0].question"]);
  });

  it("scans for banned words everywhere except the lists that name words to avoid", () => {
    const banned = output({
      business: { value: "Cheap coffee.", source: file(1) },
      bannedWords: { items: ["cheap"], source: file(2) },
      avoid: { items: ["cheap-looking props"], source: file(2) },
    });
    expect(paths(validateOnboarding(banned, input()))).toEqual(["business.value"]);
  });

  it("checks the palette and fonts only when they say something", () => {
    const unsourcedPalette = output({
      palette: {
        primary: "#7A4B2A",
        secondary: "",
        accent: "",
        background: "",
        text: "",
        source: { ...NO_SOURCE },
      },
    });
    expect(paths(validateOnboarding(unsourcedPalette, input()))).toEqual(["palette.source.kind"]);
    const fonts = output({
      typography: { display: "POPPINS", body: "NONE", source: file(2) },
    });
    expect(validateOnboarding(fonts, input())).toEqual([]);
    expect(
      ManagerOnboardOutput.safeParse({
        ...output(),
        palette: { ...output().palette, primary: "red" },
      }).success,
    ).toBe(false);
  });
});

describe("onboarding requests", () => {
  it("accepts one chosen part and refuses an empty choice", () => {
    expect(AcceptOnboardingRequest.parse({ brandVoice: "Warm." })).toMatchObject({
      brandVoice: "Warm.",
      bannedWords: null,
      keepAnswers: true,
    });
    expect(AcceptOnboardingRequest.safeParse({}).success).toBe(false);
    expect(AcceptOnboardingRequest.safeParse({ palette: {} }).success).toBe(false);
    expect(AcceptOnboardingRequest.safeParse({ palette: { primary: "#7A4B2A" } }).success).toBe(
      true,
    );
    expect(AcceptOnboardingRequest.safeParse({ imagery: "" }).success).toBe(false);
  });

  it("takes one to five answers", () => {
    expect(AnswerOnboardingRequest.safeParse({ answers: [] }).success).toBe(false);
    expect(
      AnswerOnboardingRequest.safeParse({ answers: [{ id: "q1", answer: " Parents " }] }).success,
    ).toBe(true);
    expect(
      AnswerOnboardingRequest.parse({ answers: [{ id: "q1", answer: " Parents " }] }).answers[0]
        ?.answer,
    ).toBe("Parents");
  });
});
