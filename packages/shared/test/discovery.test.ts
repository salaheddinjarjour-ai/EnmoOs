import { describe, expect, it } from "vitest";
import {
  ClientDiscovery,
  DiscoveryCsvError,
  answeredDiscovery,
  guessColor,
  isBlankAnswer,
  paletteFromAnswer,
  parseCsv,
  parseDiscoveryCsv,
  profileFromDiscovery,
} from "../src";
import { FIRST_CLIENT_DISCOVERY_CSV } from "./fixtures/first-client-discovery";

// The shape of the team's questionnaire export: a header row, the category only on the first row
// of each section, quoted answers with commas, quotes and line breaks.
const CSV = [
  "Category,Question / Information Required,Client Response / Notes",
  "Brand Overview,What is the official brand name and how should it be written across all communications?,Noor Bakery - مخبز نور",
  ',What does Noor Bakery offer? Please describe the main products/services.,"Sourdough, laminated pastry and ""slow"" coffee."',
  ",What is Noor Bakery's main value proposition?,The first bake of the morning.",
  'Brand Positioning,What are the 3–5 words that best describe the brand personality?,"Warm, golden, unhurried"',
  ',Are there brands or visual styles that Noor Bakery wants to avoid?,"Stock-photo smiles, neon"',
  ',"Are there words, phrases, or claims that must be avoided?","Cheap, guilt-free"',
  'Visual Identity,What fonts/typefaces should be used?,"TAJAWAL, POPPINS"',
  ",What are the official brand colors?,-",
  'Creative Direction,"How would you describe the desired visual style? (e.g. modern, minimal)","A warm, minimal and editorial direction."',
  ',What type of photography or imagery should be used?,"Close-up crumb, flour in morning light.\nNo people."',
  'Social Media Design,Which platforms require creative assets?,"Instagram, Facebook, LinkedIn and YouTube"',
  ",How many creative assets are expected per month/campaign?,Not specified.",
  "",
].join("\r\n");

describe("parseCsv", () => {
  it("reads quoted commas, doubled quotes and line breaks, and drops a BOM", () => {
    expect(parseCsv('\uFEFFa,"b, c","say ""hi""","two\nlines"\r\nx,y')).toEqual([
      ["a", "b, c", 'say "hi"', "two\nlines"],
      ["x", "y"],
    ]);
  });
});

describe("parseDiscoveryCsv", () => {
  it("keeps every question with its section and the answer as given", () => {
    const answers = parseDiscoveryCsv(CSV);
    expect(answers).toHaveLength(12);
    expect(answers[1]).toEqual({
      section: "Brand Overview",
      question: "What does Noor Bakery offer? Please describe the main products/services.",
      answer: 'Sourdough, laminated pastry and "slow" coffee.',
    });
    expect(answers[3]!.section).toBe("Brand Positioning");
    expect(answers[9]!.answer).toBe("Close-up crumb, flour in morning light.\nNo people.");
    expect(() =>
      ClientDiscovery.parse({ source: "q.csv", importedAt: new Date().toISOString(), answers }),
    ).not.toThrow();
  });

  it("refuses a file with no questions", () => {
    expect(() => parseDiscoveryCsv("a,b\n1,2")).toThrow(DiscoveryCsvError);
  });

  it("skips a title row above the header", () => {
    const answers = parseDiscoveryCsv(`Brand Discovery Questionnaire,,\n${CSV}`);
    expect(answers).toHaveLength(12);
    expect(answers[0]!.question).toMatch(/official brand name/);
  });

  it("refuses a file that wasn't saved as UTF-8", () => {
    expect(() => parseDiscoveryCsv(CSV.replace("مخبز", "\uFFFD\uFFFD"))).toThrow(/CSV UTF-8/);
  });
});

describe("profileFromDiscovery", () => {
  it("drafts the name, voice, style, fonts and platforms from the answers it recognises", () => {
    const profile = profileFromDiscovery(parseDiscoveryCsv(CSV));
    expect(profile.name).toBe("Noor Bakery - مخبز نور");
    // Only the answers about how the brand speaks; what it sells stays with the answers.
    expect(profile.brandVoice).toBe(
      ["Personality: Warm, golden, unhurried", "Never say: Cheap, guilt-free"].join("\n"),
    );
    expect(profile.keywords).toEqual(["warm", "minimal", "editorial"]);
    expect(profile.imagery).toBe("Close-up crumb, flour in morning light. No people.");
    expect(profile.avoid).toEqual(["Stock-photo smiles", "neon"]);
    // Both fonts, in the order given: the first for headlines, the second for body text.
    expect(profile.typography).toEqual({ display: "TAJAWAL", body: "POPPINS" });
    // The platforms EnmoOS publishes to are ticked; the others are named, not dropped.
    expect(profile.platforms).toEqual(["INSTAGRAM", "FACEBOOK"]);
    expect(profile.otherPlatforms).toEqual(["LinkedIn", "YouTube"]);
    // "-" says nothing about colours.
    expect(profile.palette).toBeUndefined();
    expect(profile.colorsNamed).toBeUndefined();
  });

  it("reads the agency's own questionnaire (its first client) the way the team filled it", () => {
    const profile = profileFromDiscovery(parseDiscoveryCsv(FIRST_CLIENT_DISCOVERY_CSV));
    expect(profile.name).toBe("ENMO - إنمو");
    // "TAJAWAL, POPPINS": both kept, whatever the case.
    expect(profile.typography).toEqual({ display: "TAJAWAL", body: "POPPINS" });
    // A voice, not every answer pasted in a row.
    expect(profile.brandVoice).toBe(
      [
        "Personality: Strategic, creative, purposeful, performance driven, innovative.",
        "Never say: Avoid exaggerated or unsubstantiated claims, generic marketing clichés, excessive buzzwords, and language that does not align with ENMO's strategic, creative, premium, and performance-driven positioning.",
      ].join("\n"),
    );
    expect(profile.brandVoice).not.toMatch(/growth partner|Brand Strategy, Digital Marketing/);
    expect(profile.platforms).toEqual(["INSTAGRAM", "FACEBOOK"]);
    expect(profile.otherPlatforms).toEqual(["LinkedIn", "X", "Behance", "YouTube"]);
    // Colour names, no codes: guesses, each marked as one, in a starting palette.
    expect(profile.colorsNamed).toBe("Green, Almost Black, White");
    expect(profile.palette).toEqual({
      primary: { hex: guessColor("Green"), name: "Green", guessed: true },
      background: { hex: guessColor("Almost Black"), name: "Almost Black", guessed: true },
      text: { hex: "#FFFFFF", name: "White", guessed: true },
    });
    expect(profile.avoid).toEqual(["Direct AI generated content/visuals"]);
  });

  it("leaves out what wasn't answered", () => {
    expect(
      profileFromDiscovery([
        { section: "", question: "What are the official brand colors?", answer: "-" },
      ]),
    ).toEqual({});
  });
});

describe("colours from a questionnaire", () => {
  it("guesses a code from a common colour name, light and dark ones included", () => {
    expect(guessColor("White")).toBe("#FFFFFF");
    expect(guessColor("black")).toBe("#000000");
    expect(guessColor("Almost Black")).toBe("#111111");
    expect(guessColor("Navy Blue")).toBe(guessColor("navy"));
    expect(guessColor("Forest green")).toBe(guessColor("green"));
    const green = guessColor("green")!;
    expect(guessColor("light green")).not.toBe(green);
    expect(guessColor("dark green")).not.toBe(green);
    expect(guessColor("Pantone 2945 C")).toBeNull();
  });

  it("takes the client's own codes as given, and fills the palette in the order named", () => {
    expect(paletteFromAnswer("Blue (#0A3E9E) and orange #ff7a3d, white")).toEqual({
      primary: { hex: "#0A3E9E", name: "Blue", guessed: false },
      secondary: { hex: "#FF7A3D", name: "orange", guessed: false },
      background: { hex: "#FFFFFF", name: "white", guessed: true },
      // Nothing named for text: one that reads on the background.
      text: { hex: "#111111", name: null, guessed: true },
    });
    expect(paletteFromAnswer("As in the brand guidelines")).toBeNull();
  });

  it("reads 'Name / #code' as one colour, and a slash between names as a list", () => {
    expect(paletteFromAnswer("Blue / #0A3E9E, Orange / #FF5A00")).toEqual({
      primary: { hex: "#0A3E9E", name: "Blue", guessed: false },
      secondary: { hex: "#FF5A00", name: "Orange", guessed: false },
    });
    expect(paletteFromAnswer("Blue / #0A3E9E / Orange / #FF5A00")).toEqual({
      primary: { hex: "#0A3E9E", name: "Blue", guessed: false },
      secondary: { hex: "#FF5A00", name: "Orange", guessed: false },
    });
    expect(paletteFromAnswer("Navy / Gold")).toEqual({
      primary: { hex: guessColor("navy"), name: "Navy", guessed: true },
      secondary: { hex: guessColor("gold"), name: "Gold", guessed: true },
    });
  });
});

describe("questionnaire answers that read two ways", () => {
  const ask = (question: string, answer: string) => [{ section: "", question, answer }];

  it("takes 'x' for X only when it is listed as a platform", () => {
    const platforms = "Which platforms require creative assets?";
    expect(
      profileFromDiscovery(ask(platforms, "Instagram and Facebook, 3 x posts a week"))
        .otherPlatforms,
    ).toBeUndefined();
    expect(
      profileFromDiscovery(ask(platforms, "Instagram, 1080 x 1080 and 1080 x 1920")).otherPlatforms,
    ).toBeUndefined();
    expect(profileFromDiscovery(ask(platforms, "Instagram & X")).otherPlatforms).toEqual(["X"]);
    expect(profileFromDiscovery(ask(platforms, "x, TikTok and Twitter")).otherPlatforms).toEqual([
      "X",
    ]);
  });

  it("puts an answer into the voice once when its question asks for two things", () => {
    const profile = profileFromDiscovery(
      ask("What is the brand personality and tone of voice?", "Warm, calm"),
    );
    expect(profile.brandVoice).toBe("Tone: Warm, calm");
  });
});

describe("answeredDiscovery", () => {
  it("drops blank answers and shortens long ones for the agents", () => {
    expect(["", "-", "N/A", "Not specified.", "Nothing Specific."].every(isBlankAnswer)).toBe(true);
    expect(isBlankAnswer("NO")).toBe(false);
    const answered = answeredDiscovery(
      [
        { section: "", question: "Q1", answer: "-" },
        { section: "", question: "Q2", answer: "x".repeat(800) },
      ],
      500,
    );
    expect(answered).toHaveLength(1);
    expect(answered[0]!.answer).toHaveLength(500);
  });
});
