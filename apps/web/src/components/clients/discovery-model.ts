import { t, tList } from "@/i18n";
import {
  profileFromDiscovery,
  type ClientDiscovery,
  type ClientDto,
  type DiscoveryPaletteColor,
  type DiscoveryPaletteSlot,
  type DiscoveryProfile,
} from "@enmo/shared";
import { PALETTE_SLOTS, paletteSlotIsSet } from "@/components/profile/profile-model";
import { commaList } from "@/lib/comma-list";

/*
 * The words around a discovery questionnaire, kept apart from the screens: what an import filled
 * in, and what the answers asked for that the profile doesn't hold (platforms EnmoOS doesn't post
 * to, colours named without codes), so nothing the client said is dropped without a word.
 */

/** The fields profileFromDiscovery filled, in words, for the import note. */
export function filledFields(profile: DiscoveryProfile): string[] {
  const fields: string[] = [];
  if (profile.name) fields.push(t("name"));
  if (profile.brandVoice) fields.push(t("brand voice"));
  if (profile.keywords || profile.imagery || profile.avoid) fields.push(t("visual style"));
  if (profile.typography) fields.push(t("fonts"));
  if (profile.platforms) fields.push(t("platforms"));
  return fields;
}

/** The New client dialog's note on a questionnaire it just read. */
export function importNote(discovery: ClientDiscovery, profile: DiscoveryProfile): string {
  const fields = filledFields(profile);
  const sentences = [
    t("{count} answers from {source}.", {
      count: discovery.answers.length,
      source: discovery.source,
    }),
    fields.length > 0
      ? t("Filled in: {fields}.", { fields: commaList(fields) })
      : t("Filled in: nothing recognised."),
  ];
  if (profile.otherPlatforms) {
    sentences.push(
      t("Also asked for {platforms}, which EnmoOS doesn't post to yet.", {
        platforms: tList(profile.otherPlatforms),
      }),
    );
  }
  sentences.push(t("All answers are kept with the client for the agents."));
  return sentences.join(" ");
}

/**
 * The words after a suggested colour in the New client dialog: its name as the questionnaire gave
 * it, and whether it is a guess. Only the text colour picked to read on the background has neither.
 */
export function paletteColorNote(slot: DiscoveryPaletteSlot, color: DiscoveryPaletteColor): string {
  if (!color.guessed) return color.name ?? "";
  if (color.name) return t("{name} (a guess)", { name: color.name });
  return slot === "text" ? t("to read on the background (a guess)") : t("(a guess)");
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
      t("Also asked for {platforms}. EnmoOS doesn't post there yet, so plan those by hand.", {
        platforms: tList(profile.otherPlatforms),
      }),
    );
  }
  const paletteSet = PALETTE_SLOTS.some((slot) => paletteSlotIsSet(client.visualStyle, slot));
  if (profile.colorsNamed && !paletteSet) {
    notes.push(
      t(
        "Colours named: “{colours}”. The palette is still the default greys: set it on the Visual style tab, or read the website on the Profile tab.",
        { colours: profile.colorsNamed },
      ),
    );
  }
  return notes;
}
