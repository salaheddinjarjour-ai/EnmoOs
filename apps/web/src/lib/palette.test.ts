import { describe, expect, it } from "vitest";
import { visibleNavItems } from "./nav";
import {
  matchScore,
  moveHighlight,
  normalizeForSearch,
  paletteEntries,
  paletteResults,
  PALETTE_MAX_RESULTS,
  type PaletteEntry,
} from "./palette";

const CLIENTS = [
  { id: "c1", name: "Barada Pack - بردى باك" },
  { id: "c2", name: "Café Qahwa" },
  { id: "c3", name: "Opera Holding" },
];

const ITEMS = visibleNavItems(["clients.read"]);

const find = (entries: readonly PaletteEntry[], id: string): PaletteEntry => {
  const entry = entries.find((row) => row.id === id);
  if (!entry) throw new Error(`no palette entry ${id}`);
  return entry;
};

describe("paletteEntries", () => {
  it("keeps the screen and swaps the client on a screen that works on one client", () => {
    const entries = paletteEntries({
      clients: CLIENTS,
      items: ITEMS,
      pathname: "/calendar",
      clientId: "c3",
    });
    const barada = find(entries, "client:c1");
    expect(barada.href).toBe("/calendar?client=c1");
    expect(barada.hint).toBe("Open on Calendar");
  });

  it("opens the client's own page from a screen that is about every client", () => {
    const entries = paletteEntries({
      clients: CLIENTS,
      items: ITEMS,
      pathname: "/command",
      clientId: null,
    });
    const barada = find(entries, "client:c1");
    expect(barada.href).toBe("/clients/c1");
    expect(barada.hint).toBe("Open the client");
  });

  it("offers All clients only while a client is filtering a per-client screen", () => {
    const filtered = paletteEntries({
      clients: CLIENTS,
      items: ITEMS,
      pathname: "/lab",
      clientId: "c1",
    });
    expect(find(filtered, "client:all").href).toBe("/lab");
    expect(find(filtered, "client:all").hint).toBe("Clear the client on ENMO Lab");

    const unfiltered = paletteEntries({
      clients: CLIENTS,
      items: ITEMS,
      pathname: "/lab",
      clientId: null,
    });
    expect(unfiltered.some((entry) => entry.kind === "all")).toBe(false);

    const everyClientScreen = paletteEntries({
      clients: CLIENTS,
      items: ITEMS,
      pathname: "/clients",
      clientId: "c1",
    });
    expect(everyClientScreen.some((entry) => entry.kind === "all")).toBe(false);
  });

  it("carries the current client to the screens and shows the chord that already opens them", () => {
    const entries = paletteEntries({
      clients: CLIENTS,
      items: ITEMS,
      pathname: "/command",
      clientId: "c2",
    });
    const brief = find(entries, "screen:/brief");
    expect(brief.href).toBe("/brief?client=c2");
    expect(brief.hint).toBe("G then B");
    // Command Center is about every client, so it is never filtered to one.
    expect(find(entries, "screen:/command").href).toBe("/command");
  });

  it("lists the clients before the screens", () => {
    const entries = paletteEntries({
      clients: CLIENTS,
      items: ITEMS,
      pathname: "/command",
      clientId: null,
    });
    expect(entries.slice(0, CLIENTS.length).map((entry) => entry.kind)).toEqual([
      "client",
      "client",
      "client",
    ]);
    expect(entries.at(-1)?.kind).toBe("screen");
  });
});

describe("normalizeForSearch", () => {
  it("ignores case and Latin accents", () => {
    expect(normalizeForSearch("Café  Qahwa")).toBe("cafe qahwa");
  });

  it("ignores Arabic vowel marks, tatweel and the alef and ya spellings", () => {
    expect(normalizeForSearch("بَرْدى")).toBe(normalizeForSearch("بردي"));
    expect(normalizeForSearch("أحمد")).toBe(normalizeForSearch("احمد"));
  });
});

describe("matchScore", () => {
  it("ranks the start of the label above the start of a word above anywhere", () => {
    expect(matchScore("bar", "Barada Pack")).toBe(3);
    expect(matchScore("pack", "Barada Pack")).toBe(2);
    expect(matchScore("ack", "Barada Pack")).toBe(1);
    expect(matchScore("zzz", "Barada Pack")).toBe(0);
  });

  it("matches an Arabic name typed without its marks", () => {
    expect(matchScore("بردي", "Barada Pack - بردى باك")).toBeGreaterThan(0);
  });

  it("treats an empty query as no match, so the caller shows everything instead", () => {
    expect(matchScore("   ", "Barada Pack")).toBe(0);
  });
});

describe("paletteResults", () => {
  const entries = paletteEntries({
    clients: CLIENTS,
    items: ITEMS,
    pathname: "/command",
    clientId: null,
  });

  it("shows everything in its natural order while nothing is typed", () => {
    expect(paletteResults("", entries, 3).map((entry) => entry.id)).toEqual([
      "client:c1",
      "client:c2",
      "client:c3",
    ]);
  });

  it("puts the better match first and a client before a screen on a tie", () => {
    // "Café Qahwa" and "Calendar" both start with "ca"; "The Brief" does not match at all.
    const ids = paletteResults("ca", entries).map((entry) => entry.id);
    expect(ids[0]).toBe("client:c2");
    expect(ids).toContain("screen:/calendar");
    expect(ids).not.toContain("screen:/brief");
  });

  it("beats a tie with the score, not the kind", () => {
    // "Clients" starts with "cl"; no client name does, so the screen leads.
    expect(paletteResults("cl", entries)[0]?.id).toBe("screen:/clients");
  });

  it("finds a client by a word inside its name", () => {
    expect(paletteResults("holding", entries).map((entry) => entry.id)).toEqual(["client:c3"]);
  });

  it("never shows more than the limit", () => {
    const many = Array.from({ length: 40 }, (_, index) => ({
      kind: "client" as const,
      id: `client:c${index}`,
      label: `Client ${index}`,
      hint: "Open the client",
      href: `/clients/c${index}`,
    }));
    expect(paletteResults("client", many)).toHaveLength(PALETTE_MAX_RESULTS);
    expect(paletteResults("", many)).toHaveLength(PALETTE_MAX_RESULTS);
  });
});

describe("moveHighlight", () => {
  it("stops at both ends instead of wrapping", () => {
    expect(moveHighlight(0, -1, 5)).toBe(0);
    expect(moveHighlight(4, 1, 5)).toBe(4);
    expect(moveHighlight(2, 1, 5)).toBe(3);
  });

  it("stays at zero when there is nothing to highlight", () => {
    expect(moveHighlight(3, 1, 0)).toBe(0);
  });
});
