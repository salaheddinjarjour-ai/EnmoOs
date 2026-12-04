import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as shared from "@enmo/shared";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { collectLeaks, collectMessages, placeholders } from "../../scripts/i18n.mjs";
import { AR, ARRIVING, PARTS } from "./ar";
import { activate, rich, richPlural, t, tMessage, tPlural, type Entry } from "./index";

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
      // The server says some of the app's own words too; the app's Arabic is the one shown.
      if (part === "server") continue;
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

/** The parts of the shared maps that only code reads: names of fields, not words. */
const CODES = new Set(["clientFields"]);

/** The shared package's words that the web shows (i18n/shared.ts). */
const SHARED = (() => {
  const found = new Set<string>();
  const words = (value: unknown): void => {
    if (typeof value === "string") {
      if (
        /[A-Za-z]{2}/.test(value) &&
        (/[a-z]/.test(value) || value === "QA") &&
        !/^[\w.-]*[._/-][\w./-]*$/.test(value)
      )
        found.add(value);
    } else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) if (!CODES.has(key)) words(item);
    }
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
    // It reads every file of the app, which takes a busy machine more than the usual five seconds.
  }, 30_000);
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

  it("takes only a number for a number", () => {
    activate("ar", {
      "{count} posts archived": { few: "أُرشفت {count} منشورات", other: "أُرشف {count}" },
    });
    expect(tMessage("3 posts archived")).toBe("أُرشفت 3 منشورات");
    expect(tMessage("The posts archived")).toBe("The posts archived");
  });

  it("recognises only what can arrive finished, not every sentence of the app", () => {
    activate("ar", { "Started at {time}": "بدأ في {time}", Failed: "تعذّر" }, { Failed: "تعذّر" });
    expect(tMessage("Started at the corner café")).toBe("Started at the corner café");
    expect(tMessage("Failed")).toBe("تعذّر");
  });

  it("leaves what people and agents write alone, and quickly", () => {
    activate("ar", AR, ARRIVING);
    const written = [
      "Started with the hook, then moved to the offer: two posts, one reel and a story for the weekend.",
      "Barada Pack's rolls are ready. Please check the second post: the price looks wrong, and the logo is small.",
      "I've kept the campaign to one idea per post. The first shows the roll on a pallet, the second a pair of hands at the bench.",
      "Can we move Thursday's post to Friday at 6 pm?",
      "Yes, approve the plan.",
    ];
    for (const text of written) expect(tMessage(text)).toBe(text);
    const began = performance.now();
    for (let index = 0; index < 40; index += 1) {
      tMessage(
        `${index}: ${written[2]!} ${written[1]!} ${written[0]!} ${written[2]!}`.slice(0, 600),
      );
    }
    expect(performance.now() - began).toBeLessThan(2_000);
  });

  it("counts a number drawn inside an element", () => {
    activate("ar", { "{count} posts wait": { one: "منشور واحد ينتظر", other: "{count} تنتظر" } });
    const bold = createElement("strong", null, 1);
    const forms = { one: "{count} post waits", other: "{count} posts wait" };
    expect(richPlural(1, forms, { count: bold })).toBe("منشور واحد ينتظر");
    expect(tPlural(1, forms, { count: "1" })).toBe("منشور واحد ينتظر");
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
