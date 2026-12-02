import { intlLocale, t, tMessage, tPlural } from "@/i18n";
import {
  BrandFont,
  DEFAULT_VISUAL_STYLE,
  SKILL_MAX_CHARS,
  profileFromDiscovery,
  type ApplyBrandKitInput,
  type BrandKitProposalDto,
  type ClientDto,
  type VisualStyleTokens,
} from "@enmo/shared";

/*
 * The Profile tab's logic, kept apart from the screens: what a brand-kit proposal offers, the
 * person's choices from it (a draft they can edit), the request that applies exactly those, and the
 * words for each state a scan can be in. The API checks everything again; this catches typos first.
 */

export const PALETTE_SLOTS = ["primary", "secondary", "accent", "background", "text"] as const;
export type PaletteSlot = (typeof PALETTE_SLOTS)[number];

export const PALETTE_LABEL: Record<PaletteSlot, string> = {
  primary: t("Primary"),
  secondary: t("Secondary"),
  accent: t("Accent"),
  background: t("Background"),
  text: t("Text"),
};

/** The same as names of their own, for the box each colour is typed in. */
export const PALETTE_COLOUR_LABEL: Record<PaletteSlot, string> = {
  primary: t("Primary colour"),
  secondary: t("Secondary colour"),
  accent: t("Accent colour"),
  background: t("Background colour"),
  text: t("Text colour"),
};

export const TYPE_SLOTS = ["display", "body"] as const;
export type TypeSlot = (typeof TYPE_SLOTS)[number];

export const TYPE_LABEL: Record<TypeSlot, string> = {
  display: t("Headlines"),
  body: t("Body text"),
};

export const TYPE_FONT_LABEL: Record<TypeSlot, string> = {
  display: t("Headlines font"),
  body: t("Body text font"),
};

export const FONT_LABEL: Record<BrandFont, string> = {
  SPACE_GROTESK: "Space Grotesk",
  INTER: "Inter",
  JETBRAINS_MONO: t("JetBrains Mono"),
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
  QUEUED: { label: t("Waiting to start"), tone: "muted" },
  RUNNING: { label: t("Reading the site"), tone: "warning" },
  READY: { label: t("Ready to review"), tone: "positive" },
  FAILED: { label: t("Could not read the site"), tone: "negative" },
  APPLIED: { label: t("Applied"), tone: "neutral" },
  DISMISSED: { label: t("Set aside##status"), tone: "muted" },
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

function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * What the client page says about a website scan above its tabs, so the brand kit isn't left to be
 * found on the Profile tab: while one reads the site, and once one is ready to review.
 */
export function brandKitNotice(
  proposals: readonly BrandKitProposalDto[],
): { kind: "reading" | "ready"; text: string } | null {
  const active = proposals.find((p) => p.status === "QUEUED" || p.status === "RUNNING");
  if (active) {
    return {
      kind: "reading",
      text: t(
        "Reading {site} for a logo, colours and fonts. The proposal appears on the Profile tab.",
        { site: siteName(active.url) },
      ),
    };
  }
  const ready = proposalToReview(proposals);
  if (!ready) return null;
  return {
    kind: "ready",
    text: t(
      "A brand kit from {site} is ready to review on the Profile tab. Nothing changes until you apply it.",
      { site: siteName(ready.url) },
    ),
  };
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

/** Whether the client set this colour: a slot still on the shared default grey is empty. */
export function paletteSlotIsSet(style: VisualStyleTokens, slot: PaletteSlot): boolean {
  return !same(style.palette[slot], DEFAULT_VISUAL_STYLE.palette[slot]);
}

/**
 * The slots still on a colour guessed from the questionnaire's colour names (the New client dialog
 * saves those when there is no website to read): a guess, not the brand's colour.
 */
export function guessedPaletteSlots(client: ClientDto): Set<PaletteSlot> {
  const guesses = client.discovery ? profileFromDiscovery(client.discovery.answers).palette : null;
  return new Set(
    PALETTE_SLOTS.filter((slot) => {
      const guess = guesses?.[slot];
      return guess?.guessed === true && same(guess.hex, client.visualStyle.palette[slot]);
    }),
  );
}

/** Whether the client chose this font: a slot still on the shared default is empty. */
export function typeSlotIsSet(style: VisualStyleTokens, slot: TypeSlot): boolean {
  return style.typography[slot] !== DEFAULT_VISUAL_STYLE.typography[slot];
}

/** The word before the client's current value on a review row. */
export function currentNote(use: boolean, isSet: boolean): string {
  if (!isSet) return t("Default");
  return use ? t("Replaces") : t("Keep current");
}

/**
 * The first draft of a person's choices: what the proposal offers is ticked only where the client
 * has nothing yet (an empty website, logo, voice or skill file; a colour or font still on the
 * default, or a colour still on the questionnaire's guess), with the proposal's own values to edit.
 * What the client already has is kept unless the person ticks the site's value. Nothing is applied
 * until they press the button.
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
  const guessed = guessedPaletteSlots(client);

  const palette = Object.fromEntries(
    PALETTE_SLOTS.map((slot) => {
      const now = style.palette[slot];
      const offered = suggestion?.palette[slot] ?? null;
      const empty = !paletteSlotIsSet(style, slot) || guessed.has(slot);
      const use = offered !== null && !same(offered, now) && empty;
      return [slot, { use, hex: (offered ?? now).toUpperCase() }];
    }),
  ) as ReviewDraft["palette"];

  const typography = Object.fromEntries(
    TYPE_SLOTS.map((slot) => {
      const now = style.typography[slot];
      const offered = suggestion?.typography[slot] ?? null;
      const use = offered !== null && offered !== now && !typeSlotIsSet(style, slot);
      return [slot, { use, font: offered ?? now }];
    }),
  ) as ReviewDraft["typography"];

  const voice = suggestion?.voiceSummary ?? "";
  const skill = suggestion?.skillFile ?? "";
  return {
    website: client.website === null,
    // A logo is a matter of taste: offered first, but only ticked for a client that has none.
    logo: { use: firstLogo !== null && client.logoUrl === null, url: firstLogo },
    palette,
    typography,
    // The brand voice has no earlier versions to go back to (the skill file does), so a written
    // one is replaced only when the person ticks it: offered, never pre-ticked over their words.
    voice: { use: voice.trim() !== "" && client.brandVoice.trim() === "", text: voice },
    // The same for a skill file the client already has, though the old one stays in its history.
    skill: { use: skill.trim() !== "" && (currentSkill ?? "").trim() === "", text: skill },
  };
}

const tooLong = (max: number) =>
  t("Keep it under {max} characters", { max: max.toLocaleString(intlLocale("en-US")) });

export type DraftErrorKey = "logo" | `palette.${PaletteSlot}` | "voice" | "skill";

/** The first problem with each ticked part. */
export function draftErrors(draft: ReviewDraft): Partial<Record<DraftErrorKey, string>> {
  const errors: Partial<Record<DraftErrorKey, string>> = {};
  if (draft.logo.use && draft.logo.url === null) errors.logo = t("Pick a logo");
  for (const slot of PALETTE_SLOTS) {
    const { use, hex } = draft.palette[slot];
    if (use && !HEX.test(hex.trim())) errors[`palette.${slot}`] = t("Use a colour like #7A4B2A");
  }
  if (draft.voice.use) {
    const text = draft.voice.text.trim();
    if (text === "") errors.voice = t("Write the voice, or untick it");
    else if (text.length > VOICE_MAX_CHARS) {
      errors.voice = tooLong(VOICE_MAX_CHARS);
    }
  }
  if (draft.skill.use) {
    const text = draft.skill.text;
    if (text.trim() === "") errors.skill = t("Write the skill file, or untick it");
    else if (text.length > SKILL_MAX_CHARS) {
      errors.skill = tooLong(SKILL_MAX_CHARS);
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

/**
 * What was saved, once the ticked parts of a proposal are applied or accepted. The server adds a
 * sentence when it had to leave something out (a logo it could not copy from the site).
 */
export function savedParts(
  count: number,
  client: string,
  notice: string | null | undefined,
): string {
  const saved = tPlural(
    count,
    {
      one: "One part is saved to {client}.",
      other: "{count} parts are saved to {client}.",
    },
    { client },
  );
  return notice ? `${saved} ${tMessage(notice)}` : saved;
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
  ONBOARDING: t("Onboarding"),
  MANUAL: t("Edited by hand"),
  ANALYST: t("The Analyst"),
  BRAND_KIT: t("Website scan"),
} as const;

/**
 * The usual sections, for a client with no skill file yet. English in both languages: they are the
 * headings the website scan and the onboarding write, and the agents know the file by them.
 */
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
