import { intlLocale, t, tPlural } from "@/i18n";
import type {
  ClientDto,
  OnboardingProposalDto,
  OnboardingSourceStatus,
  UploadDto,
} from "@enmo/shared";
import { commaList } from "@/lib/comma-list";

/*
 * The client's project overview as plain data: what its profile says now, where that came from,
 * and the sources it has, each with what the last reading made of it. Nothing is inferred: an
 * empty field is reported empty, and a file no reading has looked at says "not read yet". Pure,
 * so it is unit-tested.
 */

export interface ProfileFact {
  label: string;
  /** Null when the client has nothing there. */
  value: string | null;
}

export interface OverviewProfile {
  facts: ProfileFact[];
  /** One line on where the profile came from. */
  provenance: string;
}

const text = (value: string): string | null => value.trim() || null;
const list = (values: readonly string[]): string | null =>
  values.length > 0 ? commaList(values) : null;

const DAY = new Intl.DateTimeFormat(intlLocale("en-GB"), {
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function overviewProfile(
  client: ClientDto,
  proposals: readonly OnboardingProposalDto[],
): OverviewProfile {
  const facts: ProfileFact[] = [
    { label: t("Brand voice"), value: text(client.brandVoice) },
    { label: t("Visual keywords"), value: list(client.visualStyle.keywords) },
    { label: t("Imagery"), value: text(client.visualStyle.imagery) },
    { label: t("Never show"), value: list(client.visualStyle.avoid) },
    { label: t("Words to avoid"), value: list(client.bannedWords) },
    { label: t("Website"), value: client.website },
  ];

  // Newest first: the first ACCEPTED one is the latest acceptance.
  const accepted = proposals.find((proposal) => proposal.status === "ACCEPTED");
  const waiting = proposals.some((proposal) => proposal.status === "READY");
  const sentences: string[] = [];
  if (accepted?.acceptedAt) {
    const read = accepted.sources.filter((source) => source.status === "read").length;
    const date = DAY.format(new Date(accepted.acceptedAt));
    // What that acceptance was, not a claim about every field today: the settings can be edited
    // by hand afterwards, and the person accepting may have changed the proposed wording.
    sentences.push(
      accepted.acceptedBy
        ? tPlural(
            read,
            {
              one: "A proposed profile was accepted on {date} by {name}, after {count} source was read.",
              other:
                "A proposed profile was accepted on {date} by {name}, after {count} sources were read.",
            },
            { date, name: accepted.acceptedBy.name },
          )
        : tPlural(
            read,
            {
              one: "A proposed profile was accepted on {date}, after {count} source was read.",
              other: "A proposed profile was accepted on {date}, after {count} sources were read.",
            },
            { date },
          ),
      t("Changes made in the settings since are not shown here."),
    );
  } else {
    sentences.push(
      t(
        "No proposed profile has been accepted yet: what is here comes from the client's settings.",
      ),
    );
  }
  if (waiting) {
    sentences.push(
      accepted?.acceptedAt
        ? t("A newer proposal is waiting for review.")
        : t("A proposed profile is waiting for review."),
    );
  }
  return { facts, provenance: sentences.join(" ") };
}

export interface LibrarySource {
  id: string;
  kind: "website" | "upload";
  label: string;
  /** The file's size; null for the website. */
  bytes: number | null;
  state: string;
  tone: "positive" | "warning" | "negative" | "muted";
}

const READING_WORDS: Record<OnboardingSourceStatus, Pick<LibrarySource, "state" | "tone">> = {
  read: { state: t("Read"), tone: "positive" },
  unreadable: { state: t("Could not be read"), tone: "negative" },
  waiting: { state: t("Being prepared"), tone: "muted" },
  empty: { state: t("Nothing in it"), tone: "muted" },
  skipped: { state: t("Not read"), tone: "muted" },
};

/**
 * The client's website and files, newest first, each with what the latest reading that looked at
 * it found. A file added since, or never looked at, says so rather than borrowing a status.
 */
export function sourceLibrary(
  client: Pick<ClientDto, "website">,
  uploads: readonly UploadDto[],
  proposals: readonly OnboardingProposalDto[],
): LibrarySource[] {
  // Newest proposal first, so the first entry found for a source is its latest reading.
  const reading = (kind: "website" | "upload", id: string): OnboardingSourceStatus | null => {
    for (const proposal of proposals) {
      const entry = proposal.sources.find((source) => source.kind === kind && source.id === id);
      if (entry) return entry.status;
    }
    return null;
  };
  const words = (status: OnboardingSourceStatus | null) =>
    status ? READING_WORDS[status] : ({ state: t("Not read yet"), tone: "muted" } as const);

  const sources: LibrarySource[] = [];
  if (client.website) {
    sources.push({
      id: `website:${client.website}`,
      kind: "website",
      label: client.website,
      bytes: null,
      ...words(reading("website", client.website)),
    });
  }
  for (const upload of uploads) {
    if (upload.archivedAt) continue;
    const failed = upload.status === "FAILED";
    sources.push({
      id: upload.id,
      kind: "upload",
      label: upload.fileName,
      bytes: upload.bytes,
      ...(failed
        ? ({ state: t("Upload failed"), tone: "negative" } as const)
        : upload.status === "UPLOADING"
          ? ({ state: t("Uploading"), tone: "muted" } as const)
          : words(reading("upload", upload.id))),
    });
  }
  return sources;
}

/** The tabs of a client's page, grouped under the rail's five tools. */
export const CLIENT_TOOL_TABS = {
  overview: ["overview"],
  sources: ["profile"],
  brand: ["discovery", "brand-voice", "visual-style", "banned-words"],
  access: ["client-access", "contracts"],
  settings: ["approval-chain", "accounts", "connections"],
} as const satisfies Record<string, readonly string[]>;

export type ClientToolId = keyof typeof CLIENT_TOOL_TABS;

/** Which rail tool a tab belongs to. */
export function clientToolOf(tab: string): ClientToolId {
  for (const [tool, tabs] of Object.entries(CLIENT_TOOL_TABS)) {
    if ((tabs as readonly string[]).includes(tab)) return tool as ClientToolId;
  }
  return "overview";
}
