import { t, tPlural } from "@/i18n";
import { SHARE_LINK_DEFAULT_DAYS, type ShareKind, type ShareLinkDto } from "@enmo/shared";

/*
 * Share links as the team hands them out (Phase 2, Step A): the full address a client opens, the
 * message that goes with it, and the WhatsApp hand-off (no email is sent from here). Pure, so it is
 * unit-tested.
 */

/** How long a link may live, as the maker picks it. */
export const EXPIRY_CHOICES: ReadonlyArray<{ days: number; label: string }> = [
  { days: 7, label: "7 days" },
  { days: SHARE_LINK_DEFAULT_DAYS, label: "14 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

/** The address the client opens: the web app's origin plus the link's path. */
export function absoluteShareUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

const ASK: Readonly<Record<ShareKind, string>> = {
  APPROVAL: t("Your posts are ready to review. Approve each one, or tell us what to change:"),
  REPORT: t("Your report is ready to read:"),
  CONTRACT: t("Your agreement is ready to read and accept:"),
};

/** The words that go with a link, ready to paste into a chat. */
export function shareMessage(kind: ShareKind, clientName: string, url: string): string {
  return t("Hello {clientName}. {kind}\n{url}", { clientName, kind: ASK[kind], url });
}

/** WhatsApp's share address: it opens the app with the message typed, for the sender to pick who. */
export function whatsappShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

const STATE_WORD: Readonly<Record<ShareLinkDto["state"], string>> = {
  ACTIVE: t("Active"),
  EXPIRED: t("Expired"),
  REVOKED: t("Revoked"),
};

/** "Active · opened 3 times", "Active · not opened yet", "Expired", "Revoked". */
export function linkStatusLine(link: Pick<ShareLinkDto, "state" | "openCount">): string {
  if (link.state !== "ACTIVE") return STATE_WORD[link.state];
  if (link.openCount === 0) return t("Active · not opened yet");
  return tPlural(link.openCount, {
    one: "Active · opened once",
    other: "Active · opened {count} times",
  });
}
