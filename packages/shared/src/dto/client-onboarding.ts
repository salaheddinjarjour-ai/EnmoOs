import { z } from "zod";
import { ONBOARDING_LIMITS, OnboardingFieldKey, OnboardingSource } from "../contracts/onboarding";
import { OnboardingStatus, Platform } from "../enums";
import { BrandFont, HexColor } from "../visual-style";
import { BannedWords, BrandVoice, EnabledPlatforms } from "./client";
import { BrandKitPalettePatch, BrandKitTypographyPatch, SkillContent } from "./client-profile";
import { Id, IsoDateTime, NamedRef, listResponse } from "./common";

/*
 * Client onboarding (roadmap item 2): what the Manager proposed for a client's profile from its
 * website and files, each field with its source, the questions it still has, and what a person
 * accepted. A proposal changes nothing until it is accepted, and a field a person set by hand
 * is never written over (it is listed as kept, and the accept route refuses it).
 */

/** The proposals GET /clients/:id/onboarding lists, newest first. */
export const ONBOARDING_LIST_MAX = 10;

/** What started a run. */
export const OnboardingTrigger = z.enum(["create", "upload", "transcript", "manual", "answers"]);
export type OnboardingTrigger = z.infer<typeof OnboardingTrigger>;

/* ─── Sources ───────────────────────────────────────────────────────────────────────────────── */

/**
 * The last line of the Manager's message with the onboarding questions (the API's
 * questionsMessage), posted in the client's newest campaign thread. A campaign thread tells that
 * message from a note on a step that didn't go through by it (the web's chat/thread-model).
 */
export const ONBOARDING_QUESTIONS_CLOSING =
  "Answer on the Profile tab and the profile fills itself.";

export const OnboardingSourceStatus = z.enum(["read", "unreadable", "waiting", "empty", "skipped"]);
export type OnboardingSourceStatus = z.infer<typeof OnboardingSourceStatus>;

/** One thing a run tried to read: the website, or one upload. Nothing is skipped silently. */
export const OnboardingSourceEntry = z.object({
  kind: z.enum(["website", "upload"]),
  /** The upload's id, or the website address. */
  id: z.string(),
  /** The file name, or the address. */
  label: z.string(),
  status: OnboardingSourceStatus,
  /** "3 pages, 2,140 characters", or why it could not be read. */
  detail: z.string(),
  pages: z.int().nonnegative(),
});
export type OnboardingSourceEntry = z.infer<typeof OnboardingSourceEntry>;

/* ─── Fields ────────────────────────────────────────────────────────────────────────────────── */

/**
 * new: the client has nothing there yet; update: it has a value a run or a person set, which may
 * be replaced; kept: a person set it (at accept, or by hand since), so it is never written over;
 * empty: the material gave nothing.
 */
export const OnboardingFieldState = z.enum(["new", "update", "kept", "empty"]);
export type OnboardingFieldState = z.infer<typeof OnboardingFieldState>;

const FieldBase = z.object({
  key: OnboardingFieldKey,
  source: OnboardingSource.nullable(),
  /** The source in words: "brand-guide.pdf, p. 2", the website address, "your answer". */
  sourceLabel: z.string().nullable(),
  state: OnboardingFieldState,
  /** For a kept field: who set it and when, in words. */
  keptReason: z.string().nullable(),
});

export const OnboardingTextField = FieldBase.extend({
  proposed: z.string(),
  current: z.string(),
});
export type OnboardingTextField = z.infer<typeof OnboardingTextField>;

export const OnboardingListField = FieldBase.extend({
  proposed: z.array(z.string()),
  current: z.array(z.string()),
});
export type OnboardingListField = z.infer<typeof OnboardingListField>;

export const PaletteValues = z.object({
  primary: HexColor,
  secondary: HexColor,
  accent: HexColor,
  background: HexColor,
  text: HexColor,
});
export type PaletteValues = z.infer<typeof PaletteValues>;

export const OnboardingPaletteField = FieldBase.extend({
  /** Only the slots the material settled. */
  proposed: PaletteValues.partial(),
  current: PaletteValues,
});
export type OnboardingPaletteField = z.infer<typeof OnboardingPaletteField>;

export const TypographyValues = z.object({ display: BrandFont, body: BrandFont });
export type TypographyValues = z.infer<typeof TypographyValues>;

export const OnboardingTypographyField = FieldBase.extend({
  proposed: TypographyValues.partial(),
  current: TypographyValues,
});
export type OnboardingTypographyField = z.infer<typeof OnboardingTypographyField>;

export const OnboardingPlatformsField = FieldBase.extend({
  proposed: z.array(Platform),
  current: z.array(Platform),
});
export type OnboardingPlatformsField = z.infer<typeof OnboardingPlatformsField>;

/** The skill file draft composed from the knowledge fields, as one editable text. */
export const OnboardingSkillField = z.object({
  proposed: z.string(),
  /** The current version's text; null before the first. */
  current: z.string().nullable(),
  state: OnboardingFieldState,
  keptReason: z.string().nullable(),
});
export type OnboardingSkillField = z.infer<typeof OnboardingSkillField>;

/** A picture on the shelf whose name says it is the logo. */
export const OnboardingLogoField = z.object({
  uploadId: Id.nullable(),
  fileName: z.string().nullable(),
  /** The client's logo now (a Storage address), or null. */
  current: z.string().nullable(),
  state: OnboardingFieldState,
  keptReason: z.string().nullable(),
});
export type OnboardingLogoField = z.infer<typeof OnboardingLogoField>;

export const OnboardingFields = z.object({
  texts: z.array(OnboardingTextField),
  lists: z.array(OnboardingListField),
  palette: OnboardingPaletteField,
  typography: OnboardingTypographyField,
  platforms: OnboardingPlatformsField,
  skillFile: OnboardingSkillField,
  logo: OnboardingLogoField,
});
export type OnboardingFields = z.infer<typeof OnboardingFields>;

/* ─── Questions ─────────────────────────────────────────────────────────────────────────────── */

export const OnboardingQuestionDto = z.object({
  /** "q1" … "q5". */
  id: z.string(),
  field: OnboardingFieldKey,
  question: z.string(),
  /** The team's answer, once given. */
  answer: z.string().nullable(),
});
export type OnboardingQuestionDto = z.infer<typeof OnboardingQuestionDto>;

/* ─── What was accepted (OnboardingProposal.applied) ────────────────────────────────────────── */

/** Per accepted field: the value written to the client, and whether the person changed it first. */
export const OnboardingApplied = z.record(
  z.string(),
  z.object({ value: z.unknown(), edited: z.boolean() }),
);
export type OnboardingApplied = z.infer<typeof OnboardingApplied>;

/* ─── The proposal ──────────────────────────────────────────────────────────────────────────── */

export const OnboardingProposalDto = z.object({
  id: Id,
  clientId: Id,
  status: OnboardingStatus,
  trigger: OnboardingTrigger,
  sources: z.array(OnboardingSourceEntry),
  /** Null until the run is READY. */
  fields: OnboardingFields.nullable(),
  questions: z.array(OnboardingQuestionDto),
  /** Why a FAILED run failed, in words the team can act on. */
  error: z.string().nullable(),
  createdBy: NamedRef.nullable(),
  acceptedBy: NamedRef.nullable(),
  acceptedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  /** Said once, in the answer to an accept: what was left out and why. Absent elsewhere. */
  notice: z.string().nullable().optional(),
});
export type OnboardingProposalDto = z.infer<typeof OnboardingProposalDto>;

export const OnboardingListResponse = listResponse(OnboardingProposalDto);
export type OnboardingListResponse = z.infer<typeof OnboardingListResponse>;

export const OnboardingProposalParams = z.object({ id: Id, proposalId: Id });
export type OnboardingProposalParams = z.infer<typeof OnboardingProposalParams>;

/**
 * POST /v1/clients/:id/onboarding/:proposalId/accept → the proposal, ACCEPTED. Each field is one
 * thing the person chose, with the value as they edited it; null leaves that part of the client
 * alone. A field the proposal lists as kept is refused.
 */
export const AcceptOnboardingRequest = z
  .object({
    brandVoice: BrandVoice.min(1).nullable().default(null),
    bannedWords: BannedWords.nullable().default(null),
    palette: BrandKitPalettePatch.nullable().default(null),
    typography: BrandKitTypographyPatch.nullable().default(null),
    keywords: z.array(z.string().trim().min(1).max(40)).max(12).nullable().default(null),
    imagery: z.string().trim().min(1).max(1000).nullable().default(null),
    avoid: z.array(z.string().trim().min(1).max(80)).max(20).nullable().default(null),
    enabledPlatforms: EnabledPlatforms.nullable().default(null),
    /** The upload to copy into the client's assets as its logo; must be the one the proposal names. */
    logoUploadId: Id.nullable().default(null),
    skillFile: SkillContent.min(1).nullable().default(null),
    /** Add the answered questions to the client's discovery answers, so every agent reads them. */
    keepAnswers: z.boolean().default(true),
  })
  .refine(
    (body) =>
      body.brandVoice !== null ||
      body.bannedWords !== null ||
      (body.palette !== null && Object.keys(body.palette).length > 0) ||
      (body.typography !== null && Object.keys(body.typography).length > 0) ||
      body.keywords !== null ||
      body.imagery !== null ||
      body.avoid !== null ||
      body.enabledPlatforms !== null ||
      body.logoUploadId !== null ||
      body.skillFile !== null,
    { message: "Choose something to accept" },
  );
export type AcceptOnboardingRequest = z.infer<typeof AcceptOnboardingRequest>;
export type AcceptOnboardingInput = z.input<typeof AcceptOnboardingRequest>;

/** POST /v1/clients/:id/onboarding/:proposalId/answers → the proposal with the fields filled. */
export const AnswerOnboardingRequest = z.object({
  answers: z
    .array(
      z.object({
        id: z.string().min(1).max(16),
        answer: z.string().trim().min(1).max(ONBOARDING_LIMITS.noteChars),
      }),
    )
    .min(1)
    .max(ONBOARDING_LIMITS.questions),
});
export type AnswerOnboardingRequest = z.infer<typeof AnswerOnboardingRequest>;
