import { t } from "@/i18n";
import { withClient } from "./client-param";
import { activeNavItem, navHref, type NavItem } from "./nav";

/*
 * The command palette as plain data (operator review, 25 Oct): one list that mixes the clients a
 * person works for with the screens they work on, ranked against what they have typed.
 *
 * Running many clients at once means switching context dozens of times a day, and until now only
 * the screens had a keyboard route ("G then a letter"); a client could be reached only by finding
 * it in a list on whichever screen was open. Choosing a client here keeps the screen and swaps the
 * client, the way the navigation carries the current client from screen to screen
 * (lib/current-client.ts). On a screen that is about every client (Overview, Clients,
 * Developer) there is no such screen to keep, so the client's own page opens instead.
 *
 * Pure, so it is unit-tested.
 */

export type PaletteKind = "client" | "all" | "screen";

export interface PaletteEntry {
  kind: PaletteKind;
  /** Stable key for React and for the tests. */
  id: string;
  label: string;
  /** The second line: what choosing it does, or the shortcut that already does it. */
  hint: string;
  href: string;
  /** What it is also found by: a screen's English name, for whoever types it in the Arabic app. */
  alsoFoundBy?: string;
}

/** How many rows the palette shows at once; the rest are reached by typing more. */
export const PALETTE_MAX_RESULTS = 12;

/** Clients first: the screens already have "G then a letter", the clients have nothing. */
const KIND_ORDER: Record<PaletteKind, number> = { client: 0, all: 1, screen: 2 };

export interface PaletteSource {
  clients: readonly { id: string; name: string }[];
  /** The nav items this session can see (visibleNavItems), in nav order. */
  items: readonly NavItem[];
  pathname: string;
  clientId: string | null;
}

/** The English names of the screens whose address is another word, joined as in an address. */
const ENGLISH_NAME: Readonly<Record<string, string>> = {
  "/command": "overview",
  "/lab": "enmolab",
  "/logo": "logo-ideas",
  "/team": "the-team",
};

/** "/calendar" is "calendar", "/logo" is "logo ideas". */
function englishName(href: string): string {
  return (ENGLISH_NAME[href] ?? href.split("/")[1] ?? "").replaceAll("-", " ");
}

/** Everything the palette can open from where the person is standing, before any filtering. */
export function paletteEntries({
  clients,
  items,
  pathname,
  clientId,
}: PaletteSource): PaletteEntry[] {
  const screen = activeNavItem(pathname);
  const onClientScreen = screen !== undefined && screen.takesClient === true;

  const clientEntries: PaletteEntry[] = clients.map((client) => ({
    kind: "client",
    id: `client:${client.id}`,
    label: client.name,
    hint: onClientScreen ? t("Open on {screen}", { screen: screen.label }) : t("Open the client"),
    href: onClientScreen
      ? withClient(screen.href, client.id)
      : `/clients/${encodeURIComponent(client.id)}`,
  }));

  // Only worth offering when a client is actually filtering the screen.
  const allClients: PaletteEntry[] =
    onClientScreen && clientId !== null
      ? [
          {
            kind: "all",
            id: "client:all",
            label: t("All clients"),
            hint: t("Clear the client on {screen}", { screen: screen.label }),
            href: screen.href,
          },
        ]
      : [];

  const screenEntries: PaletteEntry[] = items.map((item) => ({
    kind: "screen",
    id: `screen:${item.href}`,
    label: item.label,
    hint: t("G then {key}", { key: item.shortcut.toUpperCase() }),
    href: navHref(item, clientId),
    alsoFoundBy: englishName(item.href),
  }));

  return [...clientEntries, ...allClients, ...screenEntries];
}

const LATIN_MARKS = /[̀-ͯ]/g;
// Arabic short vowels and the other marks a person never types, plus the tatweel stretch character.
const ARABIC_MARKS = /[ً-ٰٟـ]/g;
const ALEF_FORMS = /[آأإٱ]/g;

/**
 * A label or a query reduced to what matching should care about: case, Latin accents, Arabic
 * vowel marks and the alef, ya and ta marbuta spellings that differ between keyboards. So "Café"
 * is found by "cafe", and a client written بردى is found by typing بردي.
 */
export function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(LATIN_MARKS, "")
    .replace(ARABIC_MARKS, "")
    .replace(ALEF_FORMS, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * How well a label answers a query: 3 when the label starts with it, 2 when a word in it does,
 * 1 when it appears anywhere, 0 when it does not appear at all.
 */
export function matchScore(query: string, label: string): number {
  const needle = normalizeForSearch(query);
  if (needle === "") return 0;
  const haystack = normalizeForSearch(label);
  if (haystack.startsWith(needle)) return 3;
  const at = haystack.indexOf(needle);
  if (at < 0) return 0;
  return haystack[at - 1] === " " ? 2 : 1;
}

/**
 * The rows to show for what has been typed: everything, in its natural order, while the box is
 * empty; otherwise the entries that match, best first, clients before screens on a tie.
 */
export function paletteResults(
  query: string,
  entries: readonly PaletteEntry[],
  limit: number = PALETTE_MAX_RESULTS,
): PaletteEntry[] {
  if (normalizeForSearch(query) === "") return entries.slice(0, limit);
  return entries
    .map((entry, index) => ({
      entry,
      index,
      score: Math.max(
        matchScore(query, entry.label),
        entry.alsoFoundBy ? matchScore(query, entry.alsoFoundBy) : 0,
      ),
    }))
    .filter((row) => row.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind] ||
        a.index - b.index,
    )
    .slice(0, limit)
    .map((row) => row.entry);
}

/** Where the highlight lands after an arrow key: it stops at both ends rather than wrapping. */
export function moveHighlight(current: number, delta: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, current + delta));
}
