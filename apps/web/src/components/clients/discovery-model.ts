import { t } from "@/i18n";
import {
  profileFromDiscovery,
  type ClientDiscovery,
  type ClientDto,
  type DiscoveryPaletteColor,
  type DiscoveryPaletteSlot,
  type DiscoveryProfile,
} from "@enmo/shared";
import { PALETTE_SLOTS, paletteSlotIsSet } from "@/components/profile/profile-model";

/*
 * The words around a discovery questionnaire, kept apart from the screens: what an import filled
 * in, and what the answers asked for that the profile doesn't hold (platforms EnmoOS doesn't post
 * to, colours named without codes), so nothing the client said is dropped without a word.
 */

/** The fields profileFromDiscovery filled, in words, for the import note. */
export function filledFields(profile: DiscoveryProfile): string[] {
  const fields: string[] = [];
  if (profile.name) fields.push("name");
  if (profile.brandVoice) fields.push(t("brand voice"));
  if (profile.keywords || profile.imagery || profile.avoid) fields.push(t("visual style"));
  if (profile.typography) fields.push("fonts");
  if (profile.platforms) fields.push("platforms");
  return fields;
}

/** "LinkedIn, X and YouTube". */
function inWords(items: readonly string[]): string {
  return items.length < 2
    ? (items[0] ?? "")
    : t("{items} and {at}", { items: items.slice(0, -1).join(", "), at: items.at(-1) });
}

/** The New client dialog's note on a questionnaire it just read. */
export function importNote(discovery: ClientDiscovery, profile: DiscoveryProfile): string {
  const others = profile.otherPlatforms
    ? t(" Also asked for {inWords}, which EnmoOS doesn't post to yet.", {
        inWords: inWords(profile.otherPlatforms),
      })
    : "";
  return t(
    "{count} answers from {source}. Filled in: {filledFields}.{others} All answers are kept with the client for the agents.",
    {
      count: discovery.answers.length,
      source: discovery.source,
      filledFields: filledFields(profile).join(", ") || t("nothing recognised"),
      others,
    },
  );
}

/**
 * The words after a suggested colour in the New client dialog: its name as the questionnaire gave
 * it, and whether it is a guess. Only the text colour picked to read on the background has neither.
 */
export function paletteColorNote(slot: DiscoveryPaletteSlot, color: DiscoveryPaletteColor): string {
  const picked = slot === "text" && color.guessed && color.name === null;
  const name = picked ? t("to read on the background") : (color.name ?? "");
  return color.guessed ? t("{name} (a guess)", { name }).trim() : name;
}

/** Whether any colour of the suggested palette is a guess from a name, not a code the client gave. */
export function paletteIsGuessed(profile: DiscoveryProfile): boolean {
  return Object.values(profile.palette ?? {}).some((color) => color.guessed);
}

/** The suggested palette as the new client's colours (#RRGGBB per slot); slots it doesn't fill keep the default. */
export function startingPalette(
  profile: DiscoveryProfile,
): Partial<Record<DiscoveryPaletteSlot, string>> {
  const palette: Partial<Record<DiscoveryPaletteSlot, string>> = {};
  for (const slot of PALETTE_SLOTS) {
    const color = profile.palette?.[slot];
    if (color) palette[slot] = color.hex;
  }
  return palette;
}

/** What the client's questionnaire asked for that its profile doesn't hold, for the Discovery tab. */
export function discoveryNotes(client: ClientDto): string[] {
  if (!client.discovery) return [];
  const profile = profileFromDiscovery(client.discovery.answers);
  const notes: string[] = [];
  if (profile.otherPlatforms) {
    notes.push(
      t("Also asked for {inWords}. EnmoOS doesn't post there yet, so plan those by hand.", {
        inWords: inWords(profile.otherPlatforms),
      }),
    );
  }
  const paletteSet = PALETTE_SLOTS.some((slot) => paletteSlotIsSet(client.visualStyle, slot));
  if (profile.colorsNamed && !paletteSet) {
    notes.push(
      t(
        "Colours named: “{colorsNamed}”. The palette is still the default greys: set it on the Visual style tab, or read the website on the Profile tab.",
        { colorsNamed: profile.colorsNamed },
      ),
    );
  }
  return notes;
}
