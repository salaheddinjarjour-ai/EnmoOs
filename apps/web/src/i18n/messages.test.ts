import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as shared from "@enmo/shared";
import { afterEach, describe, expect, it } from "vitest";
import { collectLeaks, collectMessages, placeholders } from "../../scripts/i18n.mjs";
import { AR, PARTS } from "./ar";
import { activate, rich, t, tMessage, tPlural, type Entry } from "./index";

/*
 * Every text a person can see has its Arabic, and says the same thing with the same values. What
 * fails here names the text and where it is used; docs/ARABIC.md says how to write one.
 */

const APP = path.join(import.meta.dirname, "../app");
const forms = (entry: Entry): string[] =>
  typeof entry === "string"
    ? [entry]
    : Object.entries(entry).flatMap(([form, text]) => (form === "by" || !text ? [] : [text]));

const { messages, problems } = collectMessages();

describe("the Arabic dictionary", () => {
  it("has every text of the app", () => {
    const missing = messages.filter(({ message }) => AR[message] === undefined);
    expect(missing.map(({ message, places }) => `${places[0]}  ${message}`)).toEqual([]);
    expect(problems).toEqual([]);
  });

  it("keeps every value and tag of the English", () => {
    const wrong = messages.flatMap(({ message, one }) => {
      const entry = AR[message];
      if (entry === undefined) return [];
      const allowed = new Set([...placeholders(message), ...placeholders(one ?? "")]);
      const needed = placeholders(message).filter((name) => name !== "{count}");
      return forms(entry).flatMap((text) => {
        const has = placeholders(text);
        const bad = [
          ...has.filter((name) => !allowed.has(name)),
          ...needed.filter((name) => !has.includes(name)),
        ];
        return bad.length > 0 ? [`${message} → ${text}: ${bad.join(" ")}`] : [];
      });
    });
    expect(wrong).toEqual([]);
  });

  it("is in one file per text, with nothing left over", () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const [part, entries] of Object.entries(PARTS)) {
      for (const key of Object.keys(entries)) {
        if (seen.has(key)) twice.push(`${key}: ${seen.get(key)} and ${part}`);
        seen.set(key, part);
      }
    }
    expect(twice).toEqual([]);
    const used = new Set([...messages.map(({ message }) => message), ...TITLES, ...SHARED]);
    const unused = Object.entries(PARTS)
      // The server's messages are found by what arrives, not by a call in this code.
      .filter(([part]) => part !== "server")
      .flatMap(([, entries]) => Object.keys(entries).filter((key) => !used.has(key)));
    expect(unused).toEqual([]);
  });

  it("is Arabic", () => {
    const latin = Object.entries(AR).filter(([key, entry]) =>
      forms(entry).some((text) => text === key && /[a-z]{3}/.test(text) && / /.test(text)),
    );
    expect(latin.map(([key]) => key)).toEqual([]);
    // A letter spaced out with tatweel, English punctuation after Arabic, a straight quote.
    const untidy = Object.entries(AR).flatMap(([, entry]) =>
      forms(entry).filter((text) => /ـ{2}|[؀-ۿ]\s?[,;?]|[؀-ۿ]"/.test(text)),
    );
    expect(untidy).toEqual([]);
  });
});

/** The names pages give their browser tab. */
const TITLES = (() => {
  const found = new Set<string>();
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "page.tsx") {
        for (const [, title] of readFileSync(full, "utf8").matchAll(/title: "([^"]+)"/g)) {
          for (const part of title!.split(" · ")) found.add(part);
        }
      }
    }
  };
  walk(APP);
  return found;
})();

/** The shared package's words that the web shows (i18n/shared.ts). */
const SHARED = (() => {
  const found = new Set<string>();
  const words = (value: unknown): void => {
    if (typeof value === "string") {
      if (
        /[A-Za-z]{2}/.test(value) &&
        /[a-z]/.test(value) &&
        !/^[\w.-]*[._/-][\w./-]*$/.test(value)
      )
        found.add(value);
    } else if (value && typeof value === "object") Object.values(value).forEach(words);
  };
  const source = readFileSync(path.join(import.meta.dirname, "shared.ts"), "utf8");
  for (const [, name] of source.matchAll(/tEach\(shared\.([A-Z_]+)\)/g)) {
    words((shared as Record<string, unknown>)[name!]);
  }
  for (const edge of shared.agentHandoffs()) found.add(edge.label);
  return found;
})();

describe("what doesn't come from a t() call", () => {
  it("has its Arabic too: tab names and the shared package's words", () => {
    const missing = [...TITLES, ...SHARED].filter((text) => AR[text] === undefined);
    // Ids, icons and codes inside the shared maps are lower case or one token; these are words.
    expect(missing.filter((text) => /[A-Z]|\s/.test(text))).toEqual([]);
  });

  it("is nowhere in the code as a bare text", () => {
    expect(collectLeaks().map(({ file, line, text }) => `${file}:${line}  ${text}`)).toEqual([]);
  });
});

describe("the engine", () => {
  afterEach(() => activate("en", {}));

  it("shows the English as it is written", () => {
    expect(t("Moved to {date}", { date: "2 Dec" })).toBe("Moved to 2 Dec");
    expect(t("Open##state")).toBe("Open");
    const posts = { one: "{count} post", other: "{count} posts" };
    expect([1, 2].map((count) => tPlural(count, posts))).toEqual(["1 post", "2 posts"]);
    expect(tMessage("Anything at all")).toBe("Anything at all");
  });

  it("gives an Arabic number its own form", () => {
    activate("ar", AR);
    const posts = { one: "{count} post", other: "{count} posts" };
    expect([1, 2, 5, 11, 100].map((count) => tPlural(count, posts))).toEqual([
      "منشور واحد",
      "منشوران",
      "5 منشورات",
      "11 منشورًا",
      "100 منشور",
    ]);
  });

  it("keeps a Latin name apart in an Arabic sentence, and an address whole", () => {
    activate("ar", { "for {x}": "إلى {x}" });
    const inside = t("for {x}", { x: "Barada Pack" });
    expect(inside).toBe(
      `إلى ${String.fromCharCode(0x2068)}Barada Pack${String.fromCharCode(0x2069)}`,
    );
    expect(t("for {x}", { x: "https://enmo.marketing" })).toBe("إلى https://enmo.marketing");
    expect(t("for {x}", { x: "بردى" })).toBe("إلى بردى");
  });

  it("recognises a finished sentence from the server by the message it was made from", () => {
    activate("ar", {
      "{name} is deactivated. Reactivate them first": "حساب {name} معطَّل. أعد تفعيله أولًا",
      Failed: "تعذّر",
    });
    expect(tMessage("سارة is deactivated. Reactivate them first")).toBe(
      "حساب سارة معطَّل. أعد تفعيله أولًا",
    );
    expect(tMessage("Failed")).toBe("تعذّر");
    expect(tMessage("What a person wrote")).toBe("What a person wrote");
  });

  it("puts elements where the Arabic wants them", () => {
    activate("ar", { "Read <link>the plan</link> first": "اقرأ <link>الخطة</link> أولًا" });
    const seen: unknown[] = [];
    const read = rich("Read <link>the plan</link> first", {
      link: (text) => {
        seen.push(text);
        return text;
      },
    });
    expect(read).toBeTruthy();
    expect(seen).toEqual(["الخطة"]);
  });
});
