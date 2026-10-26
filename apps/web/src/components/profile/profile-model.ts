import {
  BrandFont,
  SKILL_MAX_CHARS,
  type ApplyBrandKitInput,
  type BrandKitProposalDto,
  type ClientDto,
} from "@enmo/shared";

/*
 * The Profile tab's logic, kept apart from the screens: what a brand-kit proposal offers, the
 * person's choices from it (a draft they can edit), the request that applies exactly those, and the
 * words for each state a scan can be in. The API checks everything again; this catches typos first.
 */

export const PALETTE_SLOTS = ["primary", "secondary", "accent", "background", "text"] as const;
export type PaletteSlot = (typeof PALETTE_SLOTS)[number];

export const PALETTE_LABEL: Record<PaletteSlot, string> = {
  primary: "Primary",
  secondary: "Secondary",
  accent: "Accent",
  background: "Background",
  text: "Text",
};

export const TYPE_SLOTS = ["display", "body"] as const;
export type TypeSlot = (typeof TYPE_SLOTS)[number];

export const TYPE_LABEL: Record<TypeSlot, string> = { display: "Headlines", body: "Body text" };

export const FONT_LABEL: Record<BrandFont, string> = {
  SPACE_GROTESK: "Space Grotesk",
  INTER: "Inter",
  JETBRAINS_MONO: "JetBrains Mono",
  POPPINS: "Poppins",
  TAJAWAL: "Tajawal",
};

export const FONT_OPTIONS = BrandFont.options.map((value) => ({
  value,
  label: FONT_LABEL[value],
}));

/** The most characters a brand voice may have (the API's limit on Client.brandVoice). */
export const VOICE_MAX_CHARS = 10_000;

const HEX = /^#[0-9a-fA-F]{6}$/;

/* ─── Scan states ───────────────────────────────────────────────────────────────────────────── */

export type ProposalStatus = BrandKitProposalDto["status"];

export const STATUS_WORDS: Record<
  ProposalStatus,
  { label: string; tone: "neutral" | "muted" | "positive" | "warning" | "negative" }
> = {
  QUEUED: { label: "Waiting to start", tone: "muted" },
  RUNNING: { label: "Reading the site", tone: "warning" },
  READY: { label: "Ready to review", tone: "positive" },
  FAILED: { label: "Could not read the site", tone: "negative" },
  APPLIED: { label: "Applied", tone: "neutral" },
  DISMISSED: { label: "Set aside", tone: "muted" },
};

export function isScanActive(proposals: readonly BrandKitProposalDto[]): boolean {
  return proposals.some((p) => p.status === "QUEUED" || p.status === "RUNNING");
}

/** The proposal to review: the newest one that is READY (the list comes newest first). */
export function proposalToReview(
  proposals: readonly BrandKitProposalDto[],
): BrandKitProposalDto | null {
  return proposals.find((p) => p.status === "READY") ?? null;
}

/* ─── The review draft ──────────────────────────────────────────────────────────────────────── */

export interface ReviewDraft {
  website: boolean;
  logo: { use: boolean; url: string | null };
  palette: Record<PaletteSlot, { use: boolean; hex: string }>;
  typography: Record<TypeSlot, { use: boolean; font: BrandFont }>;
  voice: { use: boolean; text: string };
  skill: { use: boolean; text: string };
}

const same = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase();

/**
 * The first draft of a person's choices: everything the proposal offers that differs from what the
 * client has is ticked, with the proposal's own values to edit. Nothing is applied until they press
 * the button.
 */
export function toReviewDraft(
  proposal: BrandKitProposalDto,
  client: ClientDto,
  currentSkill: string | null,
): ReviewDraft {
  const findings = proposal.findings;
  const suggestion = findings?.suggestion ?? null;
  const style = client.visualStyle;
  const firstLogo = findings?.logos[0]?.url ?? null;

  const palette = Object.fromEntries(
    PALETTE_SLOTS.map((slot) => {
      const now = style.palette[slot];
      const offered = suggestion?.palette[slot] ?? null;
      return [
        slot,
        { use: offered !== null && !same(offered, now), hex: (offered ?? now).toUpperCase() },
      ];
    }),
  ) as ReviewDraft["palette"];

  const typography = Object.fromEntries(
    TYPE_SLOTS.map((slot) => {
      const now = style.typography[slot];
      const offered = suggestion?.typography[slot] ?? null;
      return [slot, { use: offered !== null && offered !== now, font: offered ?? now }];
    }),
  ) as ReviewDraft["typography"];

  const voice = suggestion?.voiceSummary ?? "";
  const skill = suggestion?.skillFile ?? "";
  return {
    website: client.website !== proposal.url,
    // A logo is a matter of taste: offered first, but only ticked for a client that has none.
    logo: { use: firstLogo !== null && client.logoUrl === null, url: firstLogo },
    palette,
    typography,
    // The brand voice has no earlier versions to go back to (the skill file does), so a written
    // one is replaced only when the person ticks it: offered, never pre-ticked over their words.
    voice: { use: voice.trim() !== "" && client.brandVoice.trim() === "", text: voice },
    skill: {
      use: skill.trim() !== "" && skill.trim() !== (currentSkill ?? "").trim(),
      text: skill,
    },
  };
}

export type DraftErrorKey = "logo" | `palette.${PaletteSlot}` | "voice" | "skill";

/** The first problem with each ticked part. */
export function draftErrors(draft: ReviewDraft): Partial<Record<DraftErrorKey, string>> {
  const errors: Partial<Record<DraftErrorKey, string>> = {};
  if (draft.logo.use && draft.logo.url === null) errors.logo = "Pick a logo";
  for (const slot of PALETTE_SLOTS) {
    const { use, hex } = draft.palette[slot];
    if (use && !HEX.test(hex.trim())) errors[`palette.${slot}`] = "Use a colour like #7A4B2A";
  }
  if (draft.voice.use) {
    const text = draft.voice.text.trim();
    if (text === "") errors.voice = "Write the voice, or untick it";
    else if (text.length > VOICE_MAX_CHARS) {
      errors.voice = `Keep it under ${VOICE_MAX_CHARS.toLocaleString("en-US")} characters`;
    }
  }
  if (draft.skill.use) {
    const text = draft.skill.text;
    if (text.trim() === "") errors.skill = "Write the skill file, or untick it";
    else if (text.length > SKILL_MAX_CHARS) {
      errors.skill = `Keep it under ${SKILL_MAX_CHARS.toLocaleString("en-US")} characters`;
    }
  }
  return errors;
}

/** How many parts are ticked: the site, the logo, the palette, the fonts, the voice, the skill file. */
export function chosenCount(draft: ReviewDraft): number {
  return [
    draft.website,
    draft.logo.use,
    PALETTE_SLOTS.some((slot) => draft.palette[slot].use),
    TYPE_SLOTS.some((slot) => draft.typography[slot].use),
    draft.voice.use,
    draft.skill.use,
  ].filter(Boolean).length;
}

/** The request that applies exactly the ticked parts, with the values as edited. */
export function draftToRequest(draft: ReviewDraft): ApplyBrandKitInput {
  const palette: Partial<Record<PaletteSlot, string>> = {};
  for (const slot of PALETTE_SLOTS) {
    if (draft.palette[slot].use) palette[slot] = draft.palette[slot].hex.trim().toUpperCase();
  }
  const typography: Partial<Record<TypeSlot, BrandFont>> = {};
  for (const slot of TYPE_SLOTS) {
    if (draft.typography[slot].use) typography[slot] = draft.typography[slot].font;
  }
  return {
    website: draft.website,
    logoUrl: draft.logo.use ? draft.logo.url : null,
    palette: Object.keys(palette).length > 0 ? palette : null,
    typography: Object.keys(typography).length > 0 ? typography : null,
    voice: draft.voice.use ? draft.voice.text.trim() : null,
    skill: draft.skill.use ? draft.skill.text : null,
  };
}

/* ─── Skill file ────────────────────────────────────────────────────────────────────────────── */

/** Whether the text in the box differs from the saved version (line endings and trailing space don't count). */
export function skillIsDirty(text: string, savedText: string): boolean {
  const normal = (value: string) => value.replace(/\r\n/g, "\n").replace(/\s+$/, "");
  return normal(text) !== normal(savedText);
}

/** The word for where a version came from. */
export const SKILL_SOURCE_LABEL = {
  ONBOARDING: "Onboarding",
  MANUAL: "Edited by hand",
  ANALYST: "The Analyst",
  BRAND_KIT: "Website scan",
} as const;

/** The usual sections, for a client with no skill file yet. */
export function skillTemplate(clientName: string): string {
  return [
    `# ${clientName}`,
    "",
    "## What the business does",
    "",
    "## Who it serves",
    "",
    "## How it sounds",
    "",
    "## Words and claims",
    "",
    "## Visual identity",
    "",
    "## Open questions",
    "",
  ].join("\n");
}
