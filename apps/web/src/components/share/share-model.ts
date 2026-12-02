import { t, tPlural } from "@/i18n";
import { SHARE_LINK_DEFAULT_DAYS, type ShareKind, type ShareLinkDto } from "@enmo/shared";

/*
 * Share links as the team hands them out (Phase 2, Step A): the full address a client opens, the
 * message that goes with it, and the WhatsApp hand-off (no email is sent from here). Pure, so it is
 * unit-tested.
 */

/** How long a link may live, as the maker picks it. */
export const EXPIRY_CHOICES: ReadonlyArray<{ days: number; label: string }> = [
  7,
  SHARE_LINK_DEFAULT_DAYS,
  30,
  90,
].map((days) => ({
  days,
  label: tPlural(days, { one: "{count} day", other: "{count} days" }),
}));

/** What the panel says about a kind of link. `name` is whom the link was made for. */
interface LinkWords {
  /** The panel's own name, for a screen reader. */
  links: (clientName: string) => string;
  managersOnly: (clientName: string) => string;
  make: string;
  fresh: (clientName: string) => string;
  made: (name: string) => string;
  revoked: (name: string) => string;
  revokedDetail: (clientName: string) => string;
  revokeTitle: (name: string) => string;
  revokeText: (clientName: string) => string;
}

export const LINK_WORDS: Readonly<Record<ShareKind, LinkWords>> = {
  APPROVAL: {
    links: (clientName) => t("{clientName}: review links", { clientName }),
    managersOnly: (clientName) =>
      t("A manager or admin makes the review link for {clientName}.", { clientName }),
    make: t("Make a review link"),
    fresh: (clientName) => t("The review link for {clientName}", { clientName }),
    made: (name) => t("Review link made for {name}", { name }),
    revoked: (name) => t("Review link for {name} revoked", { name }),
    revokedDetail: (clientName) =>
      t("It no longer opens the review page. Make a new one if {clientName} still needs a link.", {
        clientName,
      }),
    revokeTitle: (name) => t("Revoke the review link for {name}?", { name }),
    revokeText: (clientName) =>
      t(
        "Anyone who has it is shut out at once: it stops opening the review page. This can't be undone; make a new link if {clientName} still needs one.",
        { clientName },
      ),
  },
  REPORT: {
    links: (clientName) => t("{clientName}: report links", { clientName }),
    managersOnly: (clientName) =>
      t("A manager or admin makes the report link for {clientName}.", { clientName }),
    make: t("Make a report link"),
    fresh: (clientName) => t("The report link for {clientName}", { clientName }),
    made: (name) => t("Report link made for {name}", { name }),
    revoked: (name) => t("Report link for {name} revoked", { name }),
    revokedDetail: (clientName) =>
      t("It no longer opens the report. Make a new one if {clientName} still needs a link.", {
        clientName,
      }),
    revokeTitle: (name) => t("Revoke the report link for {name}?", { name }),
    revokeText: (clientName) =>
      t(
        "Anyone who has it is shut out at once: it stops opening the report. This can't be undone; make a new link if {clientName} still needs one.",
        { clientName },
      ),
  },
  CONTRACT: {
    links: (clientName) => t("{clientName}: contract links", { clientName }),
    managersOnly: (clientName) =>
      t("A manager or admin makes the contract link for {clientName}.", { clientName }),
    make: t("Make a contract link"),
    fresh: (clientName) => t("The contract link for {clientName}", { clientName }),
    made: (name) => t("Contract link made for {name}", { name }),
    revoked: (name) => t("Contract link for {name} revoked", { name }),
    revokedDetail: (clientName) =>
      t("It no longer opens the contract. Make a new one if {clientName} still needs a link.", {
        clientName,
      }),
    revokeTitle: (name) => t("Revoke the contract link for {name}?", { name }),
    revokeText: (clientName) =>
      t(
        "Anyone who has it is shut out at once: it stops opening the contract. This can't be undone; make a new link if {clientName} still needs one.",
        { clientName },
      ),
  },
};

/** The address the client opens: the web app's origin plus the link's path. */
export function absoluteShareUrl(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}

/** The words that go with a link, ready to paste into a chat. */
export function shareMessage(kind: ShareKind, clientName: string, url: string): string {
  switch (kind) {
    case "APPROVAL":
      return t(
        "Hello {clientName}. Your posts are ready to review. Approve each one, or tell us what to change:\n{url}",
        { clientName, url },
      );
    case "REPORT":
      return t("Hello {clientName}. Your report is ready to read:\n{url}", { clientName, url });
    case "CONTRACT":
      return t("Hello {clientName}. Your agreement is ready to read and accept:\n{url}", {
        clientName,
        url,
      });
  }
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
