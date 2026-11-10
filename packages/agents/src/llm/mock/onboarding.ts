import {
  NO_SOURCE,
  ONBOARDING_FIELD_KEYS,
  ONBOARDING_LIMITS,
  compileBannedWords,
  onboardingFieldFilled,
  type BrandFont,
  type BrandKitColor,
  type ManagerOnboardInput,
  type ManagerOnboardOutput,
  type OnboardingDocument,
  type OnboardingFieldKey,
  type OnboardingFontChoice,
  type OnboardingList,
  type OnboardingListKey,
  type OnboardingSource,
  type OnboardingText,
  type OnboardingTextKey,
  type Platform,
} from "@enmo/shared";
import type { MockCall } from "./call";
import { clip, scrubBannedWords } from "./text";

/*
 * MANAGER.onboard for MockLlm: regex heuristics over the pages of the client's files ("Audience:
 * …", "Never say: …", hex colours, font and platform names), then the website, then the discovery
 * answers; every value carries the page it was read on. What nothing answers becomes one of at
 * most five questions, in a fixed order. Deterministic, and it only ever uses what was given.
 */

/** The same material for the same client, however often it is asked. */
export function onboardSubject(input: ManagerOnboardInput): unknown {
  return [
    input.brand.clientId,
    input.website?.pageUrl ?? null,
    input.documents.map((document) => document.id),
    input.locked,
  ];
}

type Pattern = RegExp;

/** "Audience: parents in Dubai" → the words after the label. Labels end with ":" or a dash. */
const label = (names: string): Pattern =>
  new RegExp(String.raw`^\s*(?:[-*•]\s*)?(?:${names})\s*[:\-–—]\s*(.+)$`, "i");

const TEXT_PATTERNS: Readonly<Record<OnboardingTextKey, Pattern>> = {
  business: label("about(?: us)?|what we do|the business|who we are|company|overview"),
  audience: label("(?:target )?audience|who (?:we|it) serves?|customers?|ideal customer"),
  voice: label("(?:brand |tone of )?voice|tone|how (?:we|it) sounds?"),
  imagery: label("imagery|photography|pictures|visual style|look and feel"),
};

const LIST_PATTERNS: Readonly<Record<OnboardingListKey, Pattern>> = {
  products: label("products?(?: and services)?|services|offer(?:ing)?s?|range|what we sell"),
  goals: label("goals?|objectives?|aims?|what (?:we|the content) (?:want|need)s? to achieve"),
  bannedWords: label(
    "never say|banned words?|words? to avoid|do not say|don'?t say|never (?:use|write)",
  ),
  keywords: label("style keywords?|keywords?|style words?"),
  avoid: label("never show|avoid showing|do not show|don'?t show|visuals? to avoid"),
  themes: label("(?:content )?themes?|pillars?|topics?"),
  competitors: label("competitors?|competition|rivals?"),
};

/** The order gaps are asked about: what changes the work most first. */
const QUESTION_ORDER: readonly OnboardingFieldKey[] = [
  "audience",
  "goals",
  "voice",
  "products",
  "bannedWords",
  "themes",
  "competitors",
  "platforms",
  "palette",
  "imagery",
  "keywords",
  "avoid",
  "business",
  "typography",
];

const QUESTIONS: Readonly<Record<OnboardingFieldKey, string>> = {
  audience: "Who are the posts for: who buys, where are they, and what are they looking for?",
  goals: "What should the posts achieve over the next three months?",
  voice: "How should the brand sound: three words for it, and one thing it never says?",
  products: "Which products or services should the content push first?",
  bannedWords: "Are there words, claims or competitor names the posts must never use?",
  themes: "Which topics should the content keep coming back to?",
  competitors: "Who are the main competitors the posts should not sound like?",
  platforms: "Which platforms should the posts run on: Instagram, Facebook or TikTok?",
  palette: "Which colours are the brand's own, as hex codes if you have them?",
  imagery: "What should the pictures show, and what should they never show?",
  keywords: "Which three words describe the look the visuals should have?",
  avoid: "Is there anything the visuals must never show?",
  business: "In one sentence, what does the business do?",
  typography: "Which fonts does the brand use?",
};

const FONT_NAMES: ReadonlyArray<[RegExp, BrandFont]> = [
  [/\bpoppins\b/i, "POPPINS"],
  [/\bspace\s*grotesk\b/i, "SPACE_GROTESK"],
  [/\binter\b/i, "INTER"],
  [/\bjetbrains(?:\s*mono)?\b/i, "JETBRAINS_MONO"],
  [/\btajawal\b/i, "TAJAWAL"],
];

const PLATFORM_NAMES: ReadonlyArray<[RegExp, Platform]> = [
  [/\binstagram\b/i, "INSTAGRAM"],
  [/\bfacebook\b/i, "FACEBOOK"],
  [/\btik\s?tok\b/i, "TIKTOK"],
];

interface Found {
  text: string;
  source: OnboardingSource;
}

function fileSource(document: OnboardingDocument, page: number, quote: string): OnboardingSource {
  return { kind: "file", ref: document.id, page, quote: clip(quote, ONBOARDING_LIMITS.quoteChars) };
}

/** The first line of any page of any document that matches `pattern`, with where it was. */
function findLine(documents: readonly OnboardingDocument[], pattern: Pattern): Found | null {
  for (const document of documents) {
    for (const page of document.pages) {
      for (const line of page.text.split(/\r?\n/)) {
        const match = pattern.exec(line);
        if (match?.[1]?.trim()) {
          return { text: match[1].trim(), source: fileSource(document, page.page, line.trim()) };
        }
      }
    }
  }
  return null;
}

/** The first discovery answer whose question matches `pattern`. */
function findAnswer(input: ManagerOnboardInput, pattern: Pattern): Found | null {
  for (const answer of input.brand.discovery ?? []) {
    if (pattern.test(answer.question) && answer.answer.trim()) {
      return {
        text: answer.answer.trim(),
        source: {
          kind: "discovery",
          ref: answer.question,
          page: 0,
          quote: clip(answer.answer.trim(), ONBOARDING_LIMITS.quoteChars),
        },
      };
    }
  }
  return null;
}

const DISCOVERY_PATTERNS: Partial<Record<OnboardingFieldKey, Pattern>> = {
  audience: /audience|who .*(?:serve|buy)|customer/i,
  goals: /goals?|objective/i,
  voice: /voice|tone|personality|perceived/i,
  products: /products?|services|offer/i,
  competitors: /competitor/i,
  bannedWords: /words, phrases|never say|avoid/i,
};

/** "Beans, pods and brewing gear" → ["Beans", "pods", "brewing gear"]. */
function splitList(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/,|;|\n|\band\b|•|\|/)
    .map((part) => part.trim().replace(/[.\s]+$/, ""))
    .filter((part) => {
      if (!part || part.length > ONBOARDING_LIMITS.itemChars) return false;
      const key = part.toLocaleLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, ONBOARDING_LIMITS.listItems);
}

function textField(found: Found | null): OnboardingText {
  return found
    ? { value: clip(found.text, ONBOARDING_LIMITS.textChars), source: found.source }
    : { value: "", source: { ...NO_SOURCE } };
}

function listField(found: Found | null): OnboardingList {
  const items = found ? splitList(found.text) : [];
  return items.length > 0 && found
    ? { items, source: found.source }
    : { items: [], source: { ...NO_SOURCE } };
}

/** All the text of every page, with where each page is, for scans that need the whole file. */
function pages(documents: readonly OnboardingDocument[]) {
  return documents.flatMap((document) =>
    document.pages.map((page) => ({ document, page: page.page, text: page.text })),
  );
}

function isSaturated(hex: string): boolean {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) >= 40;
}

const SLOTS = ["primary", "secondary", "accent", "background", "text"] as const;

/** Hex codes in the files, in order of appearance, else the website's named and saturated colours. */
function pickPalette(input: ManagerOnboardInput): ManagerOnboardOutput["palette"] {
  const empty = { primary: "", secondary: "", accent: "", background: "", text: "" };
  for (const { document, page, text } of pages(input.documents)) {
    const hexes = [
      ...new Set((text.match(/#[0-9A-Fa-f]{6}\b/g) ?? []).map((h) => h.toUpperCase())),
    ];
    if (hexes.length === 0) continue;
    const palette = { ...empty };
    SLOTS.forEach((slot, index) => {
      palette[slot] = hexes[index] ?? "";
    });
    const line = text.split(/\r?\n/).find((candidate) => /#[0-9A-Fa-f]{6}\b/.test(candidate)) ?? "";
    return { ...palette, source: fileSource(document, page, line.trim()) };
  }
  const site = input.website;
  if (site && site.colors.length > 0) {
    const named = new Map<string, string>();
    for (const color of site.colors as readonly BrandKitColor[]) {
      if (color.role && !named.has(color.role)) named.set(color.role, color.hex.toUpperCase());
    }
    const used = new Set(named.values());
    const spare = site.colors
      .filter((color) => isSaturated(color.hex) && !used.has(color.hex.toUpperCase()))
      .map((color) => color.hex.toUpperCase());
    const pick = (slot: string) => named.get(slot) ?? spare.shift() ?? "";
    const palette = {
      primary: pick("primary"),
      secondary: named.get("secondary") ?? "",
      accent: pick("accent"),
      background: named.get("background") ?? "",
      text: named.get("text") ?? "",
    };
    if (SLOTS.some((slot) => palette[slot] !== "")) {
      return {
        ...palette,
        source: {
          kind: "website",
          ref: site.pageUrl,
          page: 0,
          quote: `${site.colors.length} colours in the site's CSS`,
        },
      };
    }
  }
  return { ...empty, source: { ...NO_SOURCE } };
}

/** Fonts named in the files, else the website's fonts that are ones we ship. */
function pickTypography(input: ManagerOnboardInput): ManagerOnboardOutput["typography"] {
  for (const { document, page, text } of pages(input.documents)) {
    const named = FONT_NAMES.filter(([pattern]) => pattern.test(text)).map(([, font]) => font);
    if (named.length === 0) continue;
    const line =
      text.split(/\r?\n/).find((candidate) => FONT_NAMES.some(([p]) => p.test(candidate))) ?? "";
    const display: OnboardingFontChoice = named[0] ?? "NONE";
    const body: OnboardingFontChoice = named[1] ?? named[0] ?? "NONE";
    return { display, body, source: fileSource(document, page, line.trim()) };
  }
  const site = input.website;
  if (site) {
    const shipped = [
      ...new Set(site.fonts.flatMap((font) => (font.brandFont ? [font.brandFont] : []))),
    ];
    if (shipped.length > 0) {
      return {
        display: shipped[0] ?? "NONE",
        body: shipped[1] ?? shipped[0] ?? "NONE",
        source: {
          kind: "website",
          ref: site.pageUrl,
          page: 0,
          quote: site.fonts.map((font) => font.family).join(", "),
        },
      };
    }
  }
  return { display: "NONE", body: "NONE", source: { ...NO_SOURCE } };
}

function pickPlatforms(input: ManagerOnboardInput): ManagerOnboardOutput["platforms"] {
  for (const { document, page, text } of pages(input.documents)) {
    const items = PLATFORM_NAMES.filter(([pattern]) => pattern.test(text)).map(([, p]) => p);
    if (items.length === 0) continue;
    const line =
      text.split(/\r?\n/).find((candidate) => PLATFORM_NAMES.some(([p]) => p.test(candidate))) ??
      "";
    return { items, source: fileSource(document, page, line.trim()) };
  }
  return { items: [], source: { ...NO_SOURCE } };
}

function websiteText(input: ManagerOnboardInput): Found | null {
  const site = input.website;
  if (!site) return null;
  const words = site.description ?? site.paragraphs[0] ?? null;
  if (!words) return null;
  return {
    text: words,
    source: {
      kind: "website",
      ref: site.pageUrl,
      page: 0,
      quote: clip(words, ONBOARDING_LIMITS.quoteChars),
    },
  };
}

function websiteKeywords(input: ManagerOnboardInput): Found | null {
  const site = input.website;
  if (!site || site.headings.length === 0) return null;
  const words = site.headings
    .flatMap((heading) => heading.split(/[^\p{L}\p{N}]+/u))
    .filter((word) => word.length > 3)
    .map((word) => word.toLowerCase());
  const distinct = [...new Set(words)].slice(0, 5);
  if (distinct.length === 0) return null;
  return {
    text: distinct.join(", "),
    source: {
      kind: "website",
      ref: site.pageUrl,
      page: 0,
      quote: clip(site.headings.slice(0, 3).join(" · "), ONBOARDING_LIMITS.quoteChars),
    },
  };
}

/** The pictures on file, as a line about the imagery, sourced from the first of them. */
function pictureImagery(input: ManagerOnboardInput, call: MockCall): Found | null {
  const pictures = input.documents.filter((document) => document.kind === "image");
  const first = pictures[0];
  if (!first || call.images.length === 0) return null;
  const names = pictures.map((picture) => picture.fileName).join(", ");
  return {
    text: `Keep to the look of the pictures on file (${names}): the same subjects, light and framing.`,
    source: fileSource(first, 0, first.fileName),
  };
}

/** A proposal from the material, deterministic, with a page for every value. */
export function mockOnboard(input: ManagerOnboardInput, call: MockCall): ManagerOnboardOutput {
  const locked = new Set(input.locked);
  const text = (key: OnboardingTextKey, fallback: Found | null = null): OnboardingText => {
    if (locked.has(key)) return { value: "", source: { ...NO_SOURCE } };
    const discovery = DISCOVERY_PATTERNS[key];
    return textField(
      findLine(input.documents, TEXT_PATTERNS[key]) ??
        fallback ??
        (discovery ? findAnswer(input, discovery) : null),
    );
  };
  const list = (key: OnboardingListKey, fallback: Found | null = null): OnboardingList => {
    if (locked.has(key)) return { items: [], source: { ...NO_SOURCE } };
    const discovery = DISCOVERY_PATTERNS[key];
    return listField(
      findLine(input.documents, LIST_PATTERNS[key]) ??
        fallback ??
        (discovery ? findAnswer(input, discovery) : null),
    );
  };
  const none = { ...NO_SOURCE };

  const output: ManagerOnboardOutput = {
    business: text("business", websiteText(input)),
    products: list("products"),
    audience: text("audience"),
    goals: list("goals"),
    voice: text("voice"),
    bannedWords: list("bannedWords"),
    palette: locked.has("palette")
      ? { primary: "", secondary: "", accent: "", background: "", text: "", source: none }
      : pickPalette(input),
    typography: locked.has("typography")
      ? { display: "NONE", body: "NONE", source: none }
      : pickTypography(input),
    keywords: list("keywords", websiteKeywords(input)),
    imagery: text("imagery", pictureImagery(input, call)),
    avoid: list("avoid"),
    themes: list("themes"),
    competitors: list("competitors"),
    platforms: locked.has("platforms") ? { items: [], source: none } : pickPlatforms(input),
    questions: [],
  };

  const open = QUESTION_ORDER.filter(
    (key) => !locked.has(key) && !onboardingFieldFilled(output, key),
  );
  output.questions = open
    .slice(0, ONBOARDING_LIMITS.questions)
    .map((field) => ({ field, question: QUESTIONS[field] }));
  // Every key is covered above; this keeps the list in step with the contract.
  for (const key of ONBOARDING_FIELD_KEYS) if (!(key in output)) throw new Error(key);

  return scrubBannedWords(output, compileBannedWords(input.brand.bannedWords), [
    "bannedWords",
    "avoid",
    "palette",
    "typography",
    "source",
  ]);
}
