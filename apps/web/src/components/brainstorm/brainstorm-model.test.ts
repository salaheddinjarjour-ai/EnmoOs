import type { BrainstormItemDto } from "@enmo/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { briefHandoffHref, setBriefHandoff, takeBriefHandoff } from "@/lib/brief-handoff";
import {
  boardSearch,
  briefTarget,
  CHOOSE_CLIENT_TO_CAPTURE,
  ideaFlow,
  briefTextFromItems,
  clip,
  itemHeading,
  kindFromParam,
  previewByline,
  safeLinkHref,
  withScheme,
  youtubeFrameSrc,
} from "./brainstorm-model";

const NOW = "2026-10-11T09:00:00.000Z";

function item(fields: Partial<BrainstormItemDto> = {}): BrainstormItemDto {
  return {
    id: "i1",
    client: { id: "c1", name: "Qahwa Co" },
    kind: "NOTE",
    title: "",
    text: "",
    url: null,
    provider: null,
    embed: null,
    uploadId: null,
    pinned: false,
    commentCount: 0,
    createdBy: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...fields,
  };
}

const video = item({
  id: "i2",
  kind: "LINK",
  url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  provider: "YOUTUBE",
  embed: {
    provider: "YOUTUBE",
    title: "How we roast",
    authorName: "Qahwa Co",
    thumbnailUrl: "https://i.ytimg.com/vi/x/hq.jpg",
  },
});

describe("from idea to work", () => {
  it("names the client whose Brief the ideas go to, and says nothing is sent by itself", () => {
    const steps = ideaFlow(createElement("bdi", null, "Qahwa Co"));
    expect(steps.map((step) => step.title)).toEqual([
      "Save an idea",
      "Turn it into a brief",
      "Make it in Brief",
    ]);
    // The client's name comes as the screen shows it: isolated, whatever it is written in.
    expect(renderToStaticMarkup(steps[1]!.body)).toBe(
      "Choose ideas and they open in <bdi>Qahwa Co</bdi>&#x27;s Brief as your message, sent only when you send it.",
    );
    expect(ideaFlow(null)[1]!.body).toBe(
      "Choose ideas and they open in the client's Brief as your message, sent only when you send it.",
    );
    expect(CHOOSE_CLIENT_TO_CAPTURE).toMatch(/Choose a client in the bar above/);
  });
});

describe("kindFromParam and boardSearch", () => {
  it("reads a kind from the address, and ignores a bad one", () => {
    expect(kindFromParam("LINK")).toBe("LINK");
    expect(kindFromParam("POEM")).toBeNull();
    expect(kindFromParam(null)).toBeNull();
  });

  it("writes only what is chosen", () => {
    expect(boardSearch(null, null)).toBe("");
    expect(boardSearch("c1", null)).toBe("?client=c1");
    expect(boardSearch("c1", "NOTE")).toBe("?client=c1&kind=NOTE");
    expect(boardSearch(null, "VOICE")).toBe("?kind=VOICE");
  });
});

describe("how a card names itself", () => {
  it("prefers the team's title, then the preview's, then the site", () => {
    expect(itemHeading(item({ title: "Dawn shoot", text: "x" }))).toBe("Dawn shoot");
    expect(itemHeading(video)).toBe("How we roast");
    expect(itemHeading({ ...video, title: "Our pick" })).toBe("Our pick");
    expect(
      itemHeading(item({ kind: "LINK", url: "https://example.com/a/b", provider: null })),
    ).toBe("example.com");
  });

  it("falls back to the first words of a note, then to the kind", () => {
    expect(itemHeading(item({ text: "Shoot the roastery at dawn\nwith the new rig" }))).toBe(
      "Shoot the roastery at dawn with the new rig",
    );
    expect(itemHeading(item({ kind: "VOICE" }))).toBe("Voice note");
  });

  it("clips on letters, not bytes", () => {
    expect(clip("  a   b  ", 10)).toBe("a b");
    expect(clip("قهوة".repeat(30), 10)).toHaveLength(10);
    expect(clip("قهوة".repeat(30), 10).endsWith("…")).toBe(true);
  });

  it("bylines a preview with its site and author", () => {
    expect(previewByline(video)).toBe("YouTube · Qahwa Co");
    expect(previewByline({ ...video, embed: null })).toBe("YouTube");
    expect(previewByline(item())).toBeNull();
  });
});

describe("what may be opened or played", () => {
  it("opens only plain http(s) links", () => {
    expect(safeLinkHref(" https://example.com/a ")).toBe("https://example.com/a");
    expect(safeLinkHref("javascript:alert(1)")).toBeNull();
    expect(safeLinkHref("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeLinkHref(null)).toBeNull();
  });

  it("plays YouTube links from the no-cookie host, by parsed id", () => {
    expect(youtubeFrameSrc(video)).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(youtubeFrameSrc({ kind: "LINK", url: "https://youtu.be/dQw4w9WgXcQ?si=1" })).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
  });

  it("plays nothing else", () => {
    expect(youtubeFrameSrc({ kind: "LINK", url: "https://vimeo.com/76979871" })).toBeNull();
    expect(
      youtubeFrameSrc({
        kind: "LINK",
        url: "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
      }),
    ).toBeNull();
    expect(youtubeFrameSrc({ kind: "NOTE", url: "https://youtu.be/dQw4w9WgXcQ" })).toBeNull();
    expect(youtubeFrameSrc({ kind: "LINK", url: null })).toBeNull();
  });
});

describe("withScheme", () => {
  it.each([
    ["youtu.be/dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ"],
    ["  www.instagram.com/p/abc/ ", "https://www.instagram.com/p/abc/"],
    ["example.com", "https://example.com"],
    ["http://example.com/a", "http://example.com/a"],
    ["HTTPS://example.com", "HTTPS://example.com"],
    ["javascript:alert(1)", "javascript:alert(1)"],
    ["just some words", "just some words"],
    ["", ""],
  ])("turns %j into %j", (raw, expected) => {
    expect(withScheme(raw)).toBe(expected);
  });
});

describe("the hand-off to the Brief", () => {
  it("needs cards, all from one client", () => {
    expect(briefTarget([])).toMatchObject({ ok: false });
    const mixed = briefTarget([
      item(),
      item({ id: "i3", client: { id: "c2", name: "Dar Beauty" } }),
    ]);
    expect(mixed).toMatchObject({ ok: false });
    expect(briefTarget([item(), video])).toEqual({
      ok: true,
      clientId: "c1",
      clientName: "Qahwa Co",
    });
  });

  it("lists the cards in order, each with its link and words", () => {
    const text = briefTextFromItems("Qahwa Co", [
      item({ title: "Dawn shoot", text: "Shoot the roastery\nat dawn" }),
      { ...video, text: "The pacing is what we want" },
      item({ id: "i4", kind: "VOICE" }),
      item({ id: "i5", kind: "NOTE", text: "Ramadan hours" }),
    ]);
    expect(text).toBe(
      [
        "Ideas saved in Brainstorm for Qahwa Co. Use them as the starting point for a brief:",
        "1. Note: Dawn shoot\n   Shoot the roastery at dawn",
        "2. Link: How we roast\n   https://www.youtube.com/watch?v=dQw4w9WgXcQ\n   The pacing is what we want",
        "3. Voice note",
        "4. Note\n   Ramadan hours",
      ].join("\n\n"),
    );
  });

  describe("through lib/brief-handoff", () => {
    afterEach(() => vi.unstubAllGlobals());

    function stubSessionStorage() {
      const store = new Map<string, string>();
      vi.stubGlobal("window", {
        sessionStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => void store.set(key, value),
          removeItem: (key: string) => void store.delete(key),
        },
      });
    }

    it("hands the Brief the client and the text, once", () => {
      stubSessionStorage();
      const chosen = [item({ title: "Dawn shoot", text: "Shoot at dawn" }), video];
      const target = briefTarget(chosen);
      if (!target.ok) throw new Error(target.reason);

      setBriefHandoff({
        clientId: target.clientId,
        text: briefTextFromItems(target.clientName, chosen),
      });
      // The Brief opens on the client under the one address name (lib/client-param.ts).
      expect(briefHandoffHref(target.clientId)).toBe("/brief?client=c1");
      const taken = takeBriefHandoff();
      expect(taken?.clientId).toBe("c1");
      expect(taken?.text).toContain("Qahwa Co");
      expect(taken?.text).toContain("1. Note: Dawn shoot");
      expect(taken?.text).toContain("2. Link: How we roast");
      expect(takeBriefHandoff()).toBeNull();
    });
  });

  it("never puts an unsafe address in the brief, and cuts a long note", () => {
    const text = briefTextFromItems("Qahwa Co", [
      item({ kind: "LINK", url: "javascript:alert(1)", text: "x".repeat(900) }),
    ]);
    expect(text).not.toContain("javascript:");
    expect(text).toContain("x".repeat(599) + "…");
    expect(text).not.toContain("x".repeat(601));
  });
});
