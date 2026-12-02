import { t, tMessage, tPlural, apart } from "@/i18n";
import {
  ONBOARDING_FIELD_TARGET,
  type AcceptOnboardingInput,
  type BrandFont,
  type OnboardingFieldKey,
  type OnboardingFieldState,
  type OnboardingFields,
  type OnboardingListField,
  type OnboardingProposalDto,
  type OnboardingSourceEntry,
  type OnboardingSourceStatus,
  type OnboardingTextField,
  type Platform,
} from "@enmo/shared";
import { ONBOARDING_FIELD_LABEL } from "@/i18n/shared";

/*
 * The onboarding panel's logic, kept apart from the screens: the one line of status, which
 * proposal to review, the person's choices from it (a draft they can edit), the request that
 * accepts exactly those, and the words for each state. The API checks everything again.
 */

export type ProposalStatus = OnboardingProposalDto["status"];

export const STATUS_WORDS: Record<
  ProposalStatus,
  { label: string; tone: "neutral" | "muted" | "positive" | "warning" | "negative" }
> = {
  QUEUED: { label: t("Waiting to read"), tone: "muted" },
  RUNNING: { label: t("Reading"), tone: "warning" },
  READY: { label: t("Proposed"), tone: "positive" },
  FAILED: { label: t("Could not read"), tone: "negative" },
  ACCEPTED: { label: t("Accepted"), tone: "neutral" },
  DISMISSED: { label: t("Set aside##status"), tone: "muted" },
};

export const SOURCE_WORDS: Record<
  OnboardingSourceStatus,
  { label: string; tone: "neutral" | "muted" | "positive" | "warning" | "negative" }
> = {
  read: { label: t("Read"), tone: "positive" },
  unreadable: { label: t("Unreadable"), tone: "negative" },
  waiting: { label: t("Waiting"), tone: "warning" },
  empty: { label: t("Empty"), tone: "muted" },
  skipped: { label: t("Skipped"), tone: "muted" },
};

export function isRunActive(proposals: readonly OnboardingProposalDto[]): boolean {
  return proposals.some((p) => p.status === "QUEUED" || p.status === "RUNNING");
}

/** The proposal to review: the newest READY one (the list comes newest first). */
export function proposalToReview(
  proposals: readonly OnboardingProposalDto[],
): OnboardingProposalDto | null {
  return proposals.find((p) => p.status === "READY") ?? null;
}

/** The newest proposal of any state. */
export function latestProposal(
  proposals: readonly OnboardingProposalDto[],
): OnboardingProposalDto | null {
  return proposals[0] ?? null;
}

export interface SourcesSummary {
  files: number;
  read: number;
  unreadable: number;
  waiting: number;
  website: "read" | "unreadable" | null;
}

export function summarizeSources(sources: readonly OnboardingSourceEntry[]): SourcesSummary {
  const summary: SourcesSummary = { files: 0, read: 0, unreadable: 0, waiting: 0, website: null };
  for (const source of sources) {
    if (source.kind === "website") {
      summary.website = source.status === "read" ? "read" : "unreadable";
      continue;
    }
    summary.files += 1;
    if (source.status === "read") summary.read += 1;
    else if (source.status === "unreadable") summary.unreadable += 1;
    else if (source.status === "waiting") summary.waiting += 1;
  }
  return summary;
}

/** How many fields a proposal filled (the knowledge fields through the skill file count too). */
export function filledCount(fields: OnboardingFields): number {
  const proposed = (state: OnboardingFieldState) => state === "new" || state === "update";
  return [
    ...fields.texts.map((field) => proposed(field.state)),
    ...fields.lists.map((field) => proposed(field.state)),
    proposed(fields.palette.state),
    proposed(fields.typography.state),
    proposed(fields.platforms.state),
    fields.logo.uploadId !== null && proposed(fields.logo.state),
  ].filter(Boolean).length;
}

/** "Proposed 8 fields from 3 files and the website", by how many and by what could be read. */
function proposedFrom(fields: number, summary: SourcesSummary): string {
  const files = summary.read;
  if (files === 1 && summary.website === "read")
    return tPlural(fields, {
      one: "Proposed {count} field from 1 file and the website",
      other: "Proposed {count} fields from 1 file and the website",
    });
  if (files > 0 && summary.website === "read")
    return tPlural(
      fields,
      {
        one: "Proposed {count} field from {files} files and the website",
        other: "Proposed {count} fields from {files} files and the website",
      },
      { files },
    );
  if (files === 1)
    return tPlural(fields, {
      one: "Proposed {count} field from 1 file",
      other: "Proposed {count} fields from 1 file",
    });
  if (files > 0)
    return tPlural(
      fields,
      {
        one: "Proposed {count} field from {files} files",
        other: "Proposed {count} fields from {files} files",
      },
      { files },
    );
  if (summary.website === "read")
    return tPlural(fields, {
      one: "Proposed {count} field from the website",
      other: "Proposed {count} fields from the website",
    });
  return tPlural(fields, {
    one: "Proposed {count} field from nothing readable",
    other: "Proposed {count} fields from nothing readable",
  });
}

/** The one line the panel shows. */
export function statusLine(proposals: readonly OnboardingProposalDto[]): string {
  if (isRunActive(proposals)) return t("Reading the client's files and website…");
  const review = proposalToReview(proposals);
  if (review?.fields) {
    const summary = summarizeSources(review.sources);
    const open = review.questions.filter((question) => question.answer === null).length;
    const parts = [
      proposedFrom(filledCount(review.fields), summary),
      summary.unreadable > 0
        ? tPlural(summary.unreadable, {
            one: "{count} file unreadable",
            other: "{count} files unreadable",
          })
        : null,
      summary.waiting > 0
        ? tPlural(summary.waiting, {
            one: "{count} transcript still coming",
            other: "{count} transcripts still coming",
          })
        : null,
      open > 0 ? tPlural(open, { one: "{count} question", other: "{count} questions" }) : null,
    ].filter((part): part is string => part !== null);
    return `${parts.map(apart).join(" · ")}.`;
  }
  const latest = latestProposal(proposals);
  if (!latest) return t("Nothing read yet.");
  switch (latest.status) {
    case "ACCEPTED":
      return latest.acceptedBy
        ? t("Accepted by {name}.", { name: latest.acceptedBy.name })
        : t("Accepted.");
    case "FAILED":
      return latest.error
        ? t("Could not read the material: {error}", { error: tMessage(latest.error) })
        : t("Could not read the material: unknown reason");
    case "DISMISSED":
      return t("The last proposal was set aside.");
    case "READY":
    case "QUEUED":
    case "RUNNING":
      return t("Nothing read yet.");
  }
}

/** The next thing to do, in a few words; null when the panel's own controls say it. */
export function nextAction(proposals: readonly OnboardingProposalDto[]): string | null {
  if (isRunActive(proposals)) return t("The proposal appears here when the reading is done.");
  const review = proposalToReview(proposals);
  if (review) {
    const open = review.questions.filter((question) => question.answer === null).length;
    return open > 0
      ? t("Answer the questions, then accept or edit each field.")
      : t("Accept or edit each field.");
  }
  return t("Add files or a website, then read the material.");
}

/* ─── The review draft ──────────────────────────────────────────────────────────────────────── */

export const TEXT_KEYS = ["voice", "imagery"] as const;
export type TextKey = (typeof TEXT_KEYS)[number];
export const LIST_KEYS = ["bannedWords", "keywords", "avoid"] as const;
export type ListKey = (typeof LIST_KEYS)[number];
export const PALETTE_SLOTS = ["primary", "secondary", "accent", "background", "text"] as const;
export type PaletteSlot = (typeof PALETTE_SLOTS)[number];
export const TYPE_SLOTS = ["display", "body"] as const;
export type TypeSlot = (typeof TYPE_SLOTS)[number];

export interface ReviewDraft {
  texts: Record<TextKey, { use: boolean; text: string }>;
  lists: Record<ListKey, { use: boolean; items: string[] }>;
  palette: { use: boolean; hex: Partial<Record<PaletteSlot, string>> };
  typography: { use: boolean; fonts: Partial<Record<TypeSlot, BrandFont>> };
  platforms: { use: boolean; items: Platform[] };
  skill: { use: boolean; text: string };
  logo: { use: boolean };
}

/** Whether a field may be ticked: it has a proposal and nobody set it by hand. */
export function canTick(state: OnboardingFieldState): boolean {
  return state === "new" || state === "update";
}

/** A new field (the client has nothing there) starts ticked; one with a value does not. */
const preTicked = (state: OnboardingFieldState) => state === "new";

export function textField(fields: OnboardingFields, key: TextKey): OnboardingTextField | undefined {
  return fields.texts.find((field) => field.key === key);
}

export function listField(fields: OnboardingFields, key: ListKey): OnboardingListField | undefined {
  return fields.lists.find((field) => field.key === key);
}

/** The fields that only live in the skill file: shown with their source, accepted through it. */
export function knowledgeFields(
  fields: OnboardingFields,
): (OnboardingTextField | OnboardingListField)[] {
  const skillOnly = (key: OnboardingFieldKey) => ONBOARDING_FIELD_TARGET[key] === "skill";
  return [
    ...fields.texts.filter((field) => skillOnly(field.key)),
    ...fields.lists.filter((field) => skillOnly(field.key)),
  ].filter((field) => canTick(field.state) || field.state === "kept");
}

export function toReviewDraft(fields: OnboardingFields): ReviewDraft {
  const texts = Object.fromEntries(
    TEXT_KEYS.map((key) => {
      const field = textField(fields, key);
      return [
        key,
        {
          use: field ? canTick(field.state) && preTicked(field.state) : false,
          text: field?.proposed ?? "",
        },
      ];
    }),
  ) as ReviewDraft["texts"];
  const lists = Object.fromEntries(
    LIST_KEYS.map((key) => {
      const field = listField(fields, key);
      return [
        key,
        {
          use: field ? canTick(field.state) && preTicked(field.state) : false,
          items: [...(field?.proposed ?? [])],
        },
      ];
    }),
  ) as ReviewDraft["lists"];
  return {
    texts,
    lists,
    palette: {
      use: canTick(fields.palette.state) && preTicked(fields.palette.state),
      hex: { ...fields.palette.proposed },
    },
    typography: {
      use: canTick(fields.typography.state) && preTicked(fields.typography.state),
      fonts: { ...fields.typography.proposed },
    },
    platforms: {
      use: canTick(fields.platforms.state) && preTicked(fields.platforms.state),
      items: [...fields.platforms.proposed],
    },
    skill: {
      use: canTick(fields.skillFile.state) && preTicked(fields.skillFile.state),
      text: fields.skillFile.proposed,
    },
    logo: {
      use:
        fields.logo.uploadId !== null && canTick(fields.logo.state) && preTicked(fields.logo.state),
    },
  };
}

const HEX = /^#[0-9a-fA-F]{6}$/;

export type DraftErrorKey = TextKey | ListKey | "palette" | "skill";

/** The first problem with each ticked part. */
export function draftErrors(draft: ReviewDraft): Partial<Record<DraftErrorKey, string>> {
  const errors: Partial<Record<DraftErrorKey, string>> = {};
  for (const key of TEXT_KEYS) {
    if (draft.texts[key].use && draft.texts[key].text.trim() === "") {
      errors[key] = t("Write it, or untick it");
    }
  }
  for (const key of LIST_KEYS) {
    if (draft.lists[key].use && draft.lists[key].items.length === 0) {
      errors[key] = t("Add one, or untick it");
    }
  }
  if (draft.palette.use) {
    const bad = Object.values(draft.palette.hex).some((hex) => !HEX.test(hex.trim()));
    if (bad || Object.keys(draft.palette.hex).length === 0)
      errors.palette = t("Use colours like #7A4B2A");
  }
  if (draft.skill.use && draft.skill.text.trim() === "") errors.skill = t("Write it, or untick it");
  return errors;
}

/** How many parts are ticked. */
export function chosenCount(draft: ReviewDraft): number {
  return [
    ...TEXT_KEYS.map((key) => draft.texts[key].use),
    ...LIST_KEYS.map((key) => draft.lists[key].use),
    draft.palette.use,
    draft.typography.use,
    draft.platforms.use,
    draft.skill.use,
    draft.logo.use,
  ].filter(Boolean).length;
}

/** The request that accepts exactly the ticked parts, with the values as edited. */
export function draftToRequest(
  draft: ReviewDraft,
  fields: OnboardingFields,
): AcceptOnboardingInput {
  const palette: Partial<Record<PaletteSlot, string>> = {};
  if (draft.palette.use) {
    for (const [slot, hex] of Object.entries(draft.palette.hex)) {
      palette[slot as PaletteSlot] = hex.trim().toUpperCase();
    }
  }
  const typography: Partial<Record<TypeSlot, BrandFont>> = draft.typography.use
    ? { ...draft.typography.fonts }
    : {};
  return {
    brandVoice: draft.texts.voice.use ? draft.texts.voice.text.trim() : null,
    imagery: draft.texts.imagery.use ? draft.texts.imagery.text.trim() : null,
    bannedWords: draft.lists.bannedWords.use ? draft.lists.bannedWords.items : null,
    keywords: draft.lists.keywords.use ? draft.lists.keywords.items : null,
    avoid: draft.lists.avoid.use ? draft.lists.avoid.items : null,
    palette: Object.keys(palette).length > 0 ? palette : null,
    typography: Object.keys(typography).length > 0 ? typography : null,
    enabledPlatforms: draft.platforms.use ? draft.platforms.items : null,
    logoUploadId: draft.logo.use ? fields.logo.uploadId : null,
    skillFile: draft.skill.use ? draft.skill.text : null,
  };
}

/** "Kept · Set by Moe on 2026-10-28", for a field a person set by hand. */
export function keptWords(reason: string | null): string {
  return reason ? t("Kept · {reason}", { reason: tMessage(reason) }) : t("Kept");
}

export { ONBOARDING_FIELD_LABEL as FIELD_LABEL };
