import { z } from "zod";
import { BrandKitExtraction, ManagerProfileOutput } from "../contracts/profile";
import { BrandKitStatus, SkillSource } from "../enums";
import { BrandFont, HexColor } from "../visual-style";
import { BrandVoice, HttpsUrl } from "./client";
import { Id, IsoDateTime, NamedRef, listResponse } from "./common";

/*
 * A client's profile (Phase 2, unit D): the skill file every agent reads about the client, kept as
 * numbered versions, and the brand-kit proposals made from the client's website. A proposal changes
 * nothing until a manager applies the parts they choose.
 */

/** A saved skill file may be this long; what the agents get is the current version. */
export const SKILL_MAX_CHARS = 20_000;
export const SKILL_NOTE_MAX_CHARS = 200;
/** The history GET /clients/:id/skill lists, newest first. */
export const SKILL_HISTORY_MAX = 50;
/** The proposals GET /clients/:id/brand-kit lists, newest first. */
export const BRAND_KIT_LIST_MAX = 10;

/* ─── Skill file ────────────────────────────────────────────────────────────────────────────── */

export const SkillContent = z.string().max(SKILL_MAX_CHARS);

/** One saved version without its text (the history list). */
export const ClientSkillVersionDto = z.object({
  id: Id,
  clientId: Id,
  version: z.int().positive(),
  source: SkillSource,
  /** What changed, in a line. */
  note: z.string(),
  createdBy: NamedRef.nullable(),
  createdAt: IsoDateTime,
});
export type ClientSkillVersionDto = z.infer<typeof ClientSkillVersionDto>;

export const ClientSkillDto = ClientSkillVersionDto.extend({ content: z.string() });
export type ClientSkillDto = z.infer<typeof ClientSkillDto>;

/** GET /v1/clients/:id/skill: the current version (null before the first) and the history. */
export const ClientSkillResponse = z.object({
  current: ClientSkillDto.nullable(),
  history: z.array(ClientSkillVersionDto),
});
export type ClientSkillResponse = z.infer<typeof ClientSkillResponse>;

/** GET /v1/clients/:id/skill/versions/:version */
export const ClientSkillVersionParams = z.object({
  id: Id,
  version: z.coerce.number().int().positive(),
});
export type ClientSkillVersionParams = z.infer<typeof ClientSkillVersionParams>;

/**
 * PUT /v1/clients/:id/skill → the new version. `baseVersion` is the version the editor started
 * from (0 for none yet): when someone else saved since, the save is refused instead of overwriting
 * them. Saving the text the current version already has changes nothing.
 */
export const SaveClientSkillRequest = z.object({
  content: SkillContent,
  note: z.string().trim().max(SKILL_NOTE_MAX_CHARS).default(""),
  baseVersion: z.int().nonnegative().nullable().default(null),
});
export type SaveClientSkillRequest = z.infer<typeof SaveClientSkillRequest>;
export type SaveClientSkillInput = z.input<typeof SaveClientSkillRequest>;

/** POST /v1/clients/:id/skill/restore → the new version, a copy of the older one. */
export const RestoreClientSkillRequest = z.object({ version: z.int().positive() });
export type RestoreClientSkillRequest = z.infer<typeof RestoreClientSkillRequest>;

/* ─── Brand kit ─────────────────────────────────────────────────────────────────────────────── */

/** What the scan found, and what the Manager made of it. */
export const BrandKitFindings = BrandKitExtraction.extend({
  suggestion: ManagerProfileOutput.nullable(),
});
export type BrandKitFindings = z.infer<typeof BrandKitFindings>;

export const BrandKitProposalDto = z.object({
  id: Id,
  clientId: Id,
  /** The address the team asked to read. */
  url: z.string(),
  status: BrandKitStatus,
  findings: BrandKitFindings.nullable(),
  voiceSummary: z.string().nullable(),
  /** Why a FAILED scan failed, in words the team can act on. */
  error: z.string().nullable(),
  createdBy: NamedRef.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
  appliedAt: IsoDateTime.nullable(),
  /**
   * Said once, in the answer to an apply: what was left out and why (the logo could not be copied
   * from the site). Absent everywhere else.
   */
  notice: z.string().nullable().optional(),
});
export type BrandKitProposalDto = z.infer<typeof BrandKitProposalDto>;

export const BrandKitListResponse = listResponse(BrandKitProposalDto);
export type BrandKitListResponse = z.infer<typeof BrandKitListResponse>;

/** POST /v1/clients/:id/brand-kit → 202 with the queued proposal. */
export const CreateBrandKitRequest = z.object({ url: HttpsUrl });
export type CreateBrandKitRequest = z.infer<typeof CreateBrandKitRequest>;

/** POST /v1/clients/:id/brand-kit/:proposalId/{apply,dismiss} */
export const BrandKitProposalParams = z.object({ id: Id, proposalId: Id });
export type BrandKitProposalParams = z.infer<typeof BrandKitProposalParams>;

export const BrandKitPalettePatch = z
  .object({
    primary: HexColor,
    secondary: HexColor,
    accent: HexColor,
    background: HexColor,
    text: HexColor,
  })
  .partial();
export type BrandKitPalettePatch = z.infer<typeof BrandKitPalettePatch>;

export const BrandKitTypographyPatch = z.object({ display: BrandFont, body: BrandFont }).partial();
export type BrandKitTypographyPatch = z.infer<typeof BrandKitTypographyPatch>;

/**
 * POST /v1/clients/:id/brand-kit/:proposalId/apply → the proposal, APPLIED. Each field is one
 * thing the person chose, with the text or values as they edited them; null leaves that part of
 * the client alone. The logo must be one the scan found.
 */
export const ApplyBrandKitRequest = z
  .object({
    website: z.boolean().default(false),
    logoUrl: HttpsUrl.nullable().default(null),
    palette: BrandKitPalettePatch.nullable().default(null),
    typography: BrandKitTypographyPatch.nullable().default(null),
    voice: BrandVoice.min(1).nullable().default(null),
    skill: SkillContent.min(1).nullable().default(null),
  })
  .refine(
    (body) =>
      body.website ||
      body.logoUrl !== null ||
      (body.palette !== null && Object.keys(body.palette).length > 0) ||
      (body.typography !== null && Object.keys(body.typography).length > 0) ||
      body.voice !== null ||
      body.skill !== null,
    { message: "Choose something to apply" },
  );
export type ApplyBrandKitRequest = z.infer<typeof ApplyBrandKitRequest>;
export type ApplyBrandKitInput = z.input<typeof ApplyBrandKitRequest>;
