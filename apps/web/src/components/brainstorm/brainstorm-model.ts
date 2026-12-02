import { t } from "@/i18n";
import {
  BrainstormKind,
  brainstormLinkHost,
  youtubeEmbedSrc,
  youtubeVideoId,
  type BrainstormItemDto,
} from "@enmo/shared";
import { BRAINSTORM_PROVIDER_LABEL } from "@/i18n/shared";

/*
 * Brainstorm's pure logic (Phase 2, unit C): how a card names itself, which links are safe to open
 * or play, what the add box does with a pasted address, and the text a hand-off puts in the
 * Brief's composer.
 */

export const KIND_LABEL: Readonly<Record<BrainstormKind, string>> = {
  LINK: t("Link"),
  NOTE: t("Note"),
  IMAGE: t("Image"),
  VOICE: t("Voice note"),
};

export const KIND_FILTERS: ReadonlyArray<{ kind: BrainstormKind | null; label: string }> = [
  { kind: null, label: t("All") },
  { kind: "LINK", label: t("Links") },
  { kind: "NOTE", label: t("Notes") },
  { kind: "IMAGE", label: t("Images") },
  { kind: "VOICE", label: t("Voice notes") },
];

/** Said where "Capture an idea" would be while no client is chosen in the client bar. */
export const CHOOSE_CLIENT_TO_CAPTURE = t(
  "Choose a client in the bar above to capture an idea for it.",
);

export interface IdeaStep {
  title: string;
  /** The sentence in pieces: a client's name is its own piece, so it can be isolated inline. */
  parts: ReadonlyArray<string | { client: string }>;
}

/** A step's sentence as plain text. */
export function stepText(step: IdeaStep): string {
  return step.parts.map((part) => (typeof part === "string" ? part : part.client)).join("");
}

/**
 * "From idea to work": what the app does with an idea, step by step, and nothing it doesn't. Ideas
 * become the Brief composer's text (never sent by themselves); in the Brief one picture is made as
 * soon as it is asked for, and a campaign only once its plan is approved.
 */
export function ideaFlow(clientName: string | null): IdeaStep[] {
  return [
    {
      title: t("Save an idea"),
      parts: [
        t("A note, a link, an image or a voice note, kept with the client for the whole team."),
      ],
    },
    {
      title: t("Turn it into a brief"),
      parts: [
        t("Choose ideas and they open in "),
        ...(clientName ? [{ client: clientName }, "'s"] : [t("the client's")]),
        t(" Brief as your message, sent only when you send it."),
      ],
    },
    {
      title: t("Make it in Brief"),
      parts: [
        t(
          "Ask for one picture and it is made right away; a campaign is made once its plan is approved.",
        ),
      ],
    },
  ];
}

/** The kind named in the address (`?kind=`), or null for all kinds. */
export function kindFromParam(value: string | null): BrainstormKind | null {
  const parsed = BrainstormKind.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The address of the screen for a client and kind: `?client=…&kind=…`, or "" for neither. */
export function boardSearch(clientId: string | null, kind: BrainstormKind | null): string {
  const search = new URLSearchParams();
  if (clientId) search.set("client", clientId);
  if (kind) search.set("kind", kind);
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** One line of text: whitespace folded, cut at `max` characters with an ellipsis. */
export function clip(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  const letters = Array.from(line);
  return letters.length <= max ? line : `${letters.slice(0, max - 1).join("")}…`;
}

/**
 * What a card is called when it has something to call it: the team's title, else a link's preview
 * title, else the site the link is on. Null when there is nothing (a bare note or voice note).
 */
export function namedHeading(item: BrainstormItemDto): string | null {
  const title = item.title.trim();
  if (title) return title;
  if (item.kind !== "LINK") return null;
  const previewTitle = item.embed?.title?.trim();
  if (previewTitle) return previewTitle;
  return item.url ? brainstormLinkHost(item.url) : null;
}

/** The heading a card shows: its name, else the first words of its text, else its kind. */
export function itemHeading(item: BrainstormItemDto): string {
  return namedHeading(item) ?? (item.text.trim() ? clip(item.text, 80) : KIND_LABEL[item.kind]);
}

/** "YouTube · Qahwa Co": where a link is from and who made it, when the provider said. */
export function previewByline(item: BrainstormItemDto): string | null {
  if (!item.provider) return null;
  const parts = [BRAINSTORM_PROVIDER_LABEL[item.provider], item.embed?.authorName];
  return parts.filter(Boolean).join(" · ");
}

/** The address to open in a new tab: only a plain http(s) link, never anything else. */
export function safeLinkHref(url: string | null): string | null {
  return url !== null && brainstormLinkHost(url) !== null ? url.trim() : null;
}

/** The no-cookie YouTube player for a YouTube link, built from its parsed id alone. */
export function youtubeFrameSrc(item: Pick<BrainstormItemDto, "kind" | "url">): string | null {
  if (item.kind !== "LINK" || item.url === null) return null;
  const id = youtubeVideoId(item.url);
  return id ? youtubeEmbedSrc(id) : null;
}

/**
 * A pasted address as the server wants it: `youtu.be/abc` gets its https://. Anything that doesn't
 * look like an address is left alone for the server to refuse in words.
 */
export function withScheme(raw: string): string {
  const text = raw.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return text;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i.test(text) ? `https://${text}` : text;
}

/** Why the chosen cards can't become a brief, or the client they are all for. */
export function briefTarget(
  chosen: readonly BrainstormItemDto[],
): { ok: true; clientId: string; clientName: string } | { ok: false; reason: string } {
  const first = chosen[0];
  if (!first) return { ok: false, reason: t("Choose at least one idea first.") };
  if (chosen.some((item) => item.client.id !== first.client.id)) {
    return { ok: false, reason: t("A brief is for one client. Choose ideas from one client.") };
  }
  return { ok: true, clientId: first.client.id, clientName: first.client.name };
}

const BRIEF_TEXT_MAX = 600;

/** The Brief composer's starting text: the chosen cards in board order, one numbered entry each. */
export function briefTextFromItems(
  clientName: string,
  items: readonly BrainstormItemDto[],
): string {
  const entries = items.map((item, index) => {
    const name = namedHeading(item);
    const lines = [`${index + 1}. ${KIND_LABEL[item.kind]}${name ? `: ${name}` : ""}`];
    const link = safeLinkHref(item.url);
    if (link) lines.push(`   ${link}`);
    if (item.text.trim()) lines.push(`   ${clip(item.text, BRIEF_TEXT_MAX)}`);
    return lines.join("\n");
  });
  return [
    t("Ideas saved in Brainstorm for {clientName}. Use them as the starting point for a brief:", {
      clientName,
    }),
    ...entries,
  ].join("\n\n");
}
