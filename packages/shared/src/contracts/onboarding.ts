import { z } from "zod";
import { compileBannedWords } from "../banned-words";
import { Platform } from "../enums";
import { BrandFont } from "../visual-style";
import { BrandContext } from "./common";
import type { Issue } from "./issues";
import { BrandKitExtraction } from "./profile";

/*
 * MANAGER.onboard contract (roadmap item 2, docs/ROADMAP_2026-10.md). When a client is created or
 * files land on its shelf, code reads the website (the brand-kit extractor) and every file (the
 * readers in apps/api), and the Manager proposes the client's profile from that material: one
 * entry per field, each with the source it rests on, and at most five questions for what the
 * material does not say. A person accepts or edits every field before any other agent sees it.
 *
 * No field here is nullable: an unknown value is "" or [], a font that is not one we ship is
 * NONE, so the structured-output format holds 0 union-typed parameters (the API refuses more
 * than 16; the intake once broke live at 19). The business rules live in validateOnboarding.
 */

export const ONBOARDING_LIMITS = {
  /** Documents the model is given in one run (the newest first). */
  documents: 12,
  /** Characters of text per document (its first pages first). */
  documentChars: 12_000,
  /** Characters of text over every document together. */
  totalChars: 60_000,
  /** Pictures sent to the model as images. */
  images: 6,
  questions: 5,
  questionChars: 240,
  textChars: 2_000,
  listItems: 20,
  itemChars: 80,
  quoteChars: 240,
  noteChars: 2_000,
} as const;

/* ─── The fields a proposal covers ───────────────────────────────────────────────────────────── */

export const OnboardingFieldKey = z.enum([
  "business",
  "products",
  "audience",
  "goals",
  "voice",
  "bannedWords",
  "palette",
  "typography",
  "keywords",
  "imagery",
  "avoid",
  "themes",
  "competitors",
  "platforms",
]);
export type OnboardingFieldKey = z.infer<typeof OnboardingFieldKey>;
export const ONBOARDING_FIELD_KEYS = OnboardingFieldKey.options;

export const ONBOARDING_FIELD_LABEL: Readonly<Record<OnboardingFieldKey, string>> = {
  business: "What the business does",
  products: "Products and services",
  audience: "Who it serves",
  goals: "Goals",
  voice: "Brand voice",
  bannedWords: "Banned words",
  palette: "Colours",
  typography: "Fonts",
  keywords: "Style keywords",
  imagery: "Imagery",
  avoid: "Never show",
  themes: "Content themes",
  competitors: "Competitors",
  platforms: "Platforms",
};

/** Where an accepted field is written: a column of the client, or the skill file every agent reads. */
export const ONBOARDING_FIELD_TARGET: Readonly<Record<OnboardingFieldKey, "client" | "skill">> = {
  business: "skill",
  products: "skill",
  audience: "skill",
  goals: "skill",
  voice: "client",
  bannedWords: "client",
  palette: "client",
  typography: "client",
  keywords: "client",
  imagery: "client",
  avoid: "client",
  themes: "skill",
  competitors: "skill",
  platforms: "client",
};

/* ─── Input: the material, read by code ───────────────────────────────────────────────────────── */

export const OnboardingDocumentKind = z.enum([
  "pdf",
  "docx",
  "pptx",
  "xlsx",
  "csv",
  "text",
  "image",
  "video",
  "audio",
]);
export type OnboardingDocumentKind = z.infer<typeof OnboardingDocumentKind>;

/** One page, slide, sheet or transcript of a document, as text. */
export const OnboardingPage = z.object({
  /** 1-based page, slide or sheet number. */
  page: z.int().positive(),
  /** "p. 2", "slide 3", "sheet Pricing", "transcript". */
  label: z.string(),
  text: z.string(),
});
export type OnboardingPage = z.infer<typeof OnboardingPage>;

export const OnboardingDocument = z.object({
  /** The upload's id: what a source names. */
  id: z.string(),
  fileName: z.string(),
  kind: OnboardingDocumentKind,
  /** What the uploader said about the file. */
  note: z.string(),
  /** Empty for a picture (it travels as an image block) and for a file that could not be read. */
  pages: z.array(OnboardingPage),
  /** Only part of the text was given. */
  truncated: z.boolean(),
});
export type OnboardingDocument = z.infer<typeof OnboardingDocument>;

export const ManagerOnboardInput = z.object({
  /** The client as the team has it so far: voice, style, discovery answers and any skill file. */
  brand: BrandContext,
  /** The website, read by code; null when the client has none or it could not be read. */
  website: BrandKitExtraction.nullable(),
  /** Untrusted: the text of the client's files. */
  documents: z.array(OnboardingDocument).max(ONBOARDING_LIMITS.documents),
  /** Fields a person set by hand: a proposal for them is ignored, so no words are spent on them. */
  locked: z.array(OnboardingFieldKey),
});
export type ManagerOnboardInput = z.infer<typeof ManagerOnboardInput>;

/* ─── Output: the proposal, every field with its source ───────────────────────────────────────── */

export const OnboardingSourceKind = z.enum(["website", "file", "discovery", "answer", "none"]);
export type OnboardingSourceKind = z.infer<typeof OnboardingSourceKind>;

export const OnboardingSource = z.object({
  kind: OnboardingSourceKind,
  /** The document id (file), the page address (website), the question (discovery), else "". */
  ref: z.string(),
  /** 1-based page, slide or sheet of the document; 0 when it does not apply. */
  page: z.int().nonnegative(),
  /** The words the value rests on, copied from the material; "" when there are none. */
  quote: z.string(),
});
export type OnboardingSource = z.infer<typeof OnboardingSource>;

export const NO_SOURCE: Readonly<OnboardingSource> = Object.freeze({
  kind: "none",
  ref: "",
  page: 0,
  quote: "",
});

export const OnboardingText = z.object({
  /** "" when the material says nothing. */
  value: z.string(),
  source: OnboardingSource,
});
export type OnboardingText = z.infer<typeof OnboardingText>;

export const OnboardingList = z.object({
  /** [] when the material says nothing. */
  items: z.array(z.string()),
  source: OnboardingSource,
});
export type OnboardingList = z.infer<typeof OnboardingList>;

/** `#RRGGBB`, or "" for a slot the material does not settle. */
export const HexOrEmpty = z.string().regex(/^(?:#[0-9A-Fa-f]{6})?$/, 'Expected #RRGGBB or ""');

export const OnboardingPalette = z.object({
  primary: HexOrEmpty,
  secondary: HexOrEmpty,
  accent: HexOrEmpty,
  background: HexOrEmpty,
  text: HexOrEmpty,
  source: OnboardingSource,
});
export type OnboardingPalette = z.infer<typeof OnboardingPalette>;

export const OnboardingFontChoice = z.enum([...BrandFont.options, "NONE"]);
export type OnboardingFontChoice = z.infer<typeof OnboardingFontChoice>;

export const OnboardingTypography = z.object({
  display: OnboardingFontChoice,
  body: OnboardingFontChoice,
  source: OnboardingSource,
});
export type OnboardingTypography = z.infer<typeof OnboardingTypography>;

export const OnboardingPlatforms = z.object({
  items: z.array(Platform),
  source: OnboardingSource,
});
export type OnboardingPlatforms = z.infer<typeof OnboardingPlatforms>;

export const OnboardingQuestion = z.object({
  field: OnboardingFieldKey,
  question: z.string(),
});
export type OnboardingQuestion = z.infer<typeof OnboardingQuestion>;

export const ManagerOnboardOutput = z.object({
  business: OnboardingText,
  products: OnboardingList,
  audience: OnboardingText,
  goals: OnboardingList,
  voice: OnboardingText,
  bannedWords: OnboardingList,
  palette: OnboardingPalette,
  typography: OnboardingTypography,
  keywords: OnboardingList,
  imagery: OnboardingText,
  avoid: OnboardingList,
  themes: OnboardingList,
  competitors: OnboardingList,
  platforms: OnboardingPlatforms,
  /** At most ONBOARDING_LIMITS.questions, one per field the material left open. */
  questions: z.array(OnboardingQuestion),
});
export type ManagerOnboardOutput = z.infer<typeof ManagerOnboardOutput>;

export const ONBOARDING_TEXT_KEYS = ["business", "audience", "voice", "imagery"] as const;
export type OnboardingTextKey = (typeof ONBOARDING_TEXT_KEYS)[number];
export const ONBOARDING_LIST_KEYS = [
  "products",
  "goals",
  "bannedWords",
  "keywords",
  "avoid",
  "themes",
  "competitors",
] as const;
export type OnboardingListKey = (typeof ONBOARDING_LIST_KEYS)[number];

export const PALETTE_SLOTS = ["primary", "secondary", "accent", "background", "text"] as const;
export type PaletteSlot = (typeof PALETTE_SLOTS)[number];

/** Whether the proposal says anything for `key`. */
export function onboardingFieldFilled(output: ManagerOnboardOutput, key: OnboardingFieldKey) {
  switch (key) {
    case "business":
    case "audience":
    case "voice":
    case "imagery":
      return output[key].value.trim() !== "";
    case "products":
    case "goals":
    case "bannedWords":
    case "keywords":
    case "avoid":
    case "themes":
    case "competitors":
      return output[key].items.length > 0;
    case "palette":
      return PALETTE_SLOTS.some((slot) => output.palette[slot] !== "");
    case "typography":
      return output.typography.display !== "NONE" || output.typography.body !== "NONE";
    case "platforms":
      return output.platforms.items.length > 0;
  }
}

/** The source of `key`'s entry. */
export function onboardingFieldSource(
  output: ManagerOnboardOutput,
  key: OnboardingFieldKey,
): OnboardingSource {
  return output[key].source;
}

/**
 * Business rules the schema can't express (DESIGN §C): every value rests on material that was
 * given (a document and one of its pages, the website that was read, a discovery answer), an
 * empty value has no source, lists are short and unique, at most five questions and only about
 * fields that are still open, and no banned word appears (outside the lists that name words to
 * avoid).
 */
export function validateOnboarding(
  output: ManagerOnboardOutput,
  input: ManagerOnboardInput,
): Issue[] {
  const issues: Issue[] = [];
  const documents = new Map(input.documents.map((document) => [document.id, document]));
  const site = input.website?.pageUrl ?? null;
  const asked = new Set((input.brand.discovery ?? []).map((answer) => answer.question));
  const documentIds = [...documents.keys()];

  const checkSource = (path: string, source: OnboardingSource, filled: boolean) => {
    if (source.quote.length > ONBOARDING_LIMITS.quoteChars) {
      issues.push({
        path: `${path}.source.quote`,
        message: `Keep the quote under ${ONBOARDING_LIMITS.quoteChars} characters.`,
      });
    }
    if (!filled) {
      if (source.kind !== "none") {
        issues.push({
          path: `${path}.source.kind`,
          message:
            'An empty field has no source: set kind to "none" with ref "", page 0 and quote "".',
        });
      }
      return;
    }
    switch (source.kind) {
      case "none":
        issues.push({
          path: `${path}.source.kind`,
          message:
            "Every value needs the source it was read from (a document and its page, the website, or a discovery answer). Leave the value empty when nothing supports it.",
        });
        break;
      case "file": {
        const document = documents.get(source.ref);
        if (!document) {
          issues.push({
            path: `${path}.source.ref`,
            message: `"${source.ref}" is not one of the documents; use one of ${documentIds.join(", ") || "none (there are no documents)"}.`,
          });
        } else if (source.page !== 0 && !document.pages.some((page) => page.page === source.page)) {
          issues.push({
            path: `${path}.source.page`,
            message: `${document.fileName} has no page ${source.page}; use 0 or one of ${document.pages.map((page) => page.page).join(", ") || "none"}.`,
          });
        }
        break;
      }
      case "website":
        if (site === null || source.ref !== site) {
          issues.push({
            path: `${path}.source.ref`,
            message: site
              ? `The website source must name the page that was read: ${site}.`
              : "No website was read, so nothing can be sourced from one.",
          });
        }
        break;
      case "discovery":
        if (!asked.has(source.ref)) {
          issues.push({
            path: `${path}.source.ref`,
            message: "A discovery source names the question exactly as the brand block lists it.",
          });
        }
        break;
      case "answer":
        issues.push({
          path: `${path}.source.kind`,
          message: 'The kind "answer" is written by the team, never by you.',
        });
        break;
    }
  };

  for (const key of ONBOARDING_TEXT_KEYS) {
    const entry = output[key];
    if (entry.value.length > ONBOARDING_LIMITS.textChars) {
      issues.push({
        path: `${key}.value`,
        message: `Keep it under ${ONBOARDING_LIMITS.textChars} characters.`,
      });
    }
    checkSource(key, entry.source, entry.value.trim() !== "");
  }

  for (const key of ONBOARDING_LIST_KEYS) {
    const entry = output[key];
    if (entry.items.length > ONBOARDING_LIMITS.listItems) {
      issues.push({ path: key, message: `At most ${ONBOARDING_LIMITS.listItems} items.` });
    }
    const seen = new Set<string>();
    entry.items.forEach((item, index) => {
      const trimmed = item.trim();
      if (!trimmed || item.length > ONBOARDING_LIMITS.itemChars) {
        issues.push({
          path: `${key}.items[${index}]`,
          message: `An item is one to ${ONBOARDING_LIMITS.itemChars} characters.`,
        });
      }
      const lower = trimmed.toLocaleLowerCase();
      if (seen.has(lower)) {
        issues.push({ path: `${key}.items[${index}]`, message: "Listed twice; keep one." });
      }
      seen.add(lower);
    });
    checkSource(key, entry.source, entry.items.length > 0);
  }

  checkSource("palette", output.palette.source, onboardingFieldFilled(output, "palette"));
  checkSource("typography", output.typography.source, onboardingFieldFilled(output, "typography"));
  const platforms = new Set(output.platforms.items);
  if (platforms.size !== output.platforms.items.length) {
    issues.push({ path: "platforms.items", message: "Each platform at most once." });
  }
  checkSource("platforms", output.platforms.source, output.platforms.items.length > 0);

  if (output.questions.length > ONBOARDING_LIMITS.questions) {
    issues.push({
      path: "questions",
      message: `At most ${ONBOARDING_LIMITS.questions} questions: keep the ones that change the work most.`,
    });
  }
  const askedFields = new Set<OnboardingFieldKey>();
  const locked = new Set(input.locked);
  output.questions.forEach((question, index) => {
    const text = question.question.trim();
    if (!text || !text.endsWith("?") || text.length > ONBOARDING_LIMITS.questionChars) {
      issues.push({
        path: `questions[${index}].question`,
        message: `One question, ending with a question mark, under ${ONBOARDING_LIMITS.questionChars} characters.`,
      });
    }
    if (askedFields.has(question.field)) {
      issues.push({ path: `questions[${index}].field`, message: "One question per field." });
    }
    askedFields.add(question.field);
    if (locked.has(question.field)) {
      issues.push({
        path: `questions[${index}].field`,
        message: `${question.field} was set by a person; do not ask about it.`,
      });
    } else if (onboardingFieldFilled(output, question.field)) {
      issues.push({
        path: `questions[${index}].field`,
        message: `${question.field} already has a value; ask only about fields left empty.`,
      });
    }
  });

  const banned = compileBannedWords(input.brand.bannedWords);
  if (banned.terms.length > 0) {
    const { bannedWords: _words, avoid: _avoid, ...scanned } = output;
    for (const hit of banned.scan(scanned)) {
      issues.push({
        path: hit.path,
        message: `Contains the banned word "${hit.term}"; rephrase without it.`,
      });
    }
  }
  return issues;
}
