import { t } from "@/i18n";
import type { ClientDto } from "@enmo/shared";

/*
 * What happens once "Create client" succeeds: the new client's page opens with a short
 * confirmation, which says the website is being read when one was given (the API queues the
 * brand-kit scan with the client).
 */

/** The client's page. */
export function clientPath(clientId: string): string {
  return `/clients/${encodeURIComponent(clientId)}`;
}

/** The note about the website scan a new client starts with; null without a website. */
export function websiteNote(client: ClientDto): string | null {
  if (!client.website) return null;
  let site = client.website;
  try {
    site = new URL(client.website).hostname.replace(/^www\./, "");
  } catch {
    // Kept as given: the API only stores https addresses, so this is not expected.
  }
  return t(
    "Reading {site} for a logo, colours and fonts. You review what it finds on the Profile tab before anything is applied.",
    { site },
  );
}

/** The toast on the new client's page. */
export function createdNotice(client: ClientDto): { title: string; description: string } {
  return {
    title: t("{client} added", { client: client.name }),
    description: websiteNote(client) ?? t("Refine its voice, look and approval chain here."),
  };
}
