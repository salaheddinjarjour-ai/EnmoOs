import { t } from "@/i18n";
import { slugify } from "@enmo/shared";

/*
 * The "New client" dialog's check on the name being typed. The API accepts two clients with the
 * same name (the second gets a "-2" slug), because two businesses can share a name; a person
 * making a client by hand almost never means that, so the dialog says so before they continue.
 */

export interface NamedClient {
  name: string;
  slug: string;
  archivedAt: string | null;
}

/** Why the name needs a second look: another client has it, or its slug; null when neither. */
export function nameClash(name: string, clients: readonly NamedClient[]): string | null {
  const typed = name.trim();
  if (!typed) return null;
  const key = typed.toLocaleLowerCase();
  const sameName = clients.find((client) => client.name.trim().toLocaleLowerCase() === key);
  if (sameName) {
    return sameName.archivedAt
      ? t(
          "A client called “{name}” (archived) already exists. Continue only if this is a different business.",
          { name: sameName.name },
        )
      : t(
          "A client called “{name}” already exists. Continue only if this is a different business.",
          { name: sameName.name },
        );
  }
  const slug = slugify(typed);
  const sameSlug = clients.find((client) => client.slug === slug);
  if (sameSlug) {
    return t("{address} belongs to “{name}”, so this client would be {next}.", {
      address: `/${slug}`,
      name: sameSlug.name,
      next: `/${slug}-2`,
    });
  }
  return null;
}
