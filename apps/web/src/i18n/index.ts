import { Fragment, createElement, isValidElement, type ReactNode } from "react";

/*
 * The app's two languages. The English text in the source is the key: `t("New task")` shows "New
 * task" in English and its entry from ./ar in Arabic, so the code stays readable and a text with no
 * Arabic yet falls back to English (messages.test.ts fails while there is one).
 *
 *   t("Moved to {date}", { date })                     a sentence with values
 *   tPlural(n, { one: "{count} post", other: "{count} posts" })   Arabic has six forms, not two
 *   rich("Read the <link>plan</link> for {name}", { link: (text) => <Link …>{text}</Link>, name })
 *   t("Open##state")                                   the same English word, another meaning
 *   tList(names)                                       "a, b and c"
 *   tMessage(error.message)                            a finished sentence from the server
 *
 * A sentence is always one message, never glued from pieces: the words come in another order in
 * Arabic, and agree with each other. The language is fixed while the page is open (./LanguageGate
 * loads the Arabic before anything else runs; switching reloads), so these can be called anywhere,
 * module constants included.
 */

export type Locale = "en" | "ar";
export type PluralForm = "zero" | "one" | "two" | "few" | "many" | "other";
/**
 * An Arabic entry: one text, or the forms its number takes (`other` always). The number is the
 * value called count, or the one named by `by`; English may well say the same for every number.
 */
export type Entry = string | (Partial<Record<PluralForm, string>> & { other: string; by?: string });
export type Dictionary = Readonly<Record<string, Entry>>;

/** Nothing shows as nothing, never as the word "null". */
type Value = string | number | null | undefined;

let active: Locale = "en";
let dictionary: Dictionary = {};
/** The messages that can arrive finished, for tMessage to recognise. */
let arriving: Dictionary = {};

/**
 * LanguageGate's, once per page: the language and, for Arabic, its dictionary, with the part of it
 * that other code than this app's makes sentences from.
 */
export function activate(next: Locale, entries: Dictionary, finished: Dictionary = entries): void {
  active = next;
  dictionary = entries;
  arriving = finished;
  patterns = undefined;
  known.clear();
}

export const currentLocale = (): Locale => active;
export const isArabic = (): boolean => active === "ar";

/**
 * The locale for Intl: the English formats the app has always used, or Arabic with the digits
 * everyone types (0-9) and the same 24-hour clock, which is how the team and its clients write
 * dates, times and prices.
 */
export function intlLocale(english = "en-GB"): string {
  return active === "ar" ? "ar-EG-u-hc-h23-nu-latn" : english;
}

/** "Open##state" is the word "Open"; what follows ## only tells the translation which meaning. */
const withoutContext = (message: string): string => message.replace(/##[\w-]+$/, "");

const FSI = String.fromCharCode(0x2068);
const PDI = String.fromCharCode(0x2069);

/**
 * What the Arabic around it would turn over: Latin text, whose punctuation and next words jump to the
 * other side, and figures held together by a sign (2026-12-08, 1080×1920, +20 100, -5%).
 */
const TURNS = /[A-Za-z]|\d[-×]\d|[+-]\d/;

/** A value inside an Arabic sentence: kept apart if it would turn over. An address is left whole. */
function shown(value: Value): string {
  const text = String(value ?? "");
  if (active !== "ar" || !TURNS.test(text) || /^https?:\/\//.test(text)) return text;
  return `${FSI}${text}${PDI}`;
}

/** The same for a part of a line the code puts together itself: "{name} · {date}". */
export const apart = (value: Value | false): string => shown(value === false ? "" : value);

function fill(text: string, values: Readonly<Record<string, Value>> | undefined): string {
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? shown(values[name]) : whole,
  );
}

const arabicPlural = new Intl.PluralRules("ar");

/** The number a value stands for, also when it is drawn inside an element: <strong>3</strong>. */
function numberOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return value.trim() === "" ? NaN : Number(value.replace(/,/g, ""));
  return isValidElement<{ children?: unknown }>(value) ? numberOf(value.props.children) : NaN;
}

function look(message: string, values: Readonly<Record<string, unknown>> | undefined): string {
  const entry = active === "ar" ? dictionary[message] : undefined;
  if (entry === undefined) return withoutContext(message);
  if (typeof entry === "string") return entry;
  const count = numberOf(values?.[entry.by ?? "count"]);
  return (Number.isFinite(count) ? entry[arabicPlural.select(count)] : undefined) ?? entry.other;
}

/** The text in the app's language, with its {values} filled in. */
export function t(message: string, values?: Readonly<Record<string, Value>>): string {
  return fill(look(message, values), values);
}

export interface Forms {
  one: string;
  other: string;
}

/** The message a plural is kept under in the dictionary: its `other` form. */
function pluralMessage(
  count: number,
  forms: Forms,
  values: Readonly<Record<string, unknown>>,
): string {
  if (active === "ar" && dictionary[forms.other] !== undefined) return look(forms.other, values);
  return withoutContext(count === 1 ? forms.one : forms.other);
}

/** A text that depends on a number. `{count}` is the number itself. */
export function tPlural(
  count: number,
  forms: Forms,
  values?: Readonly<Record<string, Value>>,
): string {
  const all = { count, ...values };
  return fill(pluralMessage(count, forms, all), all);
}

type RichValue = ReactNode | ((children: ReactNode) => ReactNode);

/** `<link>words</link>` goes to the function named link; `{name}` is any node. */
function build(text: string, values: Readonly<Record<string, RichValue>>): ReactNode {
  const nodes: ReactNode[] = [];
  const pattern = /<(\w+)>([\s\S]*?)<\/\1>|\{(\w+)\}/g;
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > from) nodes.push(text.slice(from, match.index));
    const [whole, tag, inner, name] = match;
    const value = values[(tag ?? name)!];
    if (tag !== undefined) {
      const children = build(inner!, values);
      nodes.push(typeof value === "function" ? value(children) : children);
    } else if (value === undefined) {
      nodes.push(whole);
    } else {
      nodes.push(typeof value === "string" ? shown(value) : (value as ReactNode));
    }
    from = match.index + whole.length;
  }
  if (from < text.length) nodes.push(text.slice(from));
  if (nodes.length === 1) return nodes[0];
  return nodes.map((node, index) => createElement(Fragment, { key: index }, node));
}

/** A sentence with elements inside it. */
export function rich(message: string, values: Readonly<Record<string, RichValue>>): ReactNode {
  return build(look(message, values), values);
}

/** A sentence with elements inside it that depends on a number. */
export function richPlural(
  count: number,
  forms: Forms,
  values: Readonly<Record<string, RichValue>> = {},
): ReactNode {
  const all = { count, ...values };
  return build(pluralMessage(count, forms, all), all);
}

/** "a, b and c", in the app's language. */
export function tList(items: readonly string[]): string {
  if (active === "ar") return items.map(shown).join(" و");
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
}

/* ── Texts the code didn't write ─────────────────────────────────────────────────────────────── */

interface Pattern {
  match: RegExp;
  /** Its longest run of fixed words: a text without it can't be this message. */
  fixed: string;
  names: string[];
  message: string;
}

/** Values that are always a number, whatever the entry does with them. */
const NUMBERS = new Set(
  "count number version seconds minutes hours days limit max min size least most done total year".split(
    " ",
  ),
);

let patterns: Pattern[] | undefined;
const known = new Map<string, string>();

/** Every message with {values} in it that can arrive, as what it looks like once they are filled in. */
function messagePatterns(): Pattern[] {
  patterns ??= Object.keys(arriving)
    .filter((message) => /\{\w+\}/.test(message) && !/<\w+>/.test(message))
    // The one with the most words of its own is tried first: it says the most about the text.
    .sort((a, b) => b.replace(/\{\w+\}/g, "").length - a.replace(/\{\w+\}/g, "").length)
    .map((message) => {
      const names: string[] = [];
      const entry = arriving[message]!;
      const counted = typeof entry === "string" ? undefined : (entry.by ?? "count");
      const fixed = withoutContext(message)
        .split(/\{\w+\}/)
        .reduce((longest, part) => (part.length > longest.length ? part : longest), "");
      const source = withoutContext(message)
        .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
        .replace(/\{(\w+)\}/g, (_whole, name: string) => {
          names.push(name);
          return name === counted || NUMBERS.has(name) ? "(\\d[\\d,.]*)" : "([\\s\\S]+?)";
        });
      return { match: new RegExp(`^${source}$`), fixed, names, message };
    })
    // A message that is nearly all values would match anything.
    .filter(({ message }) => message.replace(/\{\w+\}|[^A-Za-z]/g, "").length >= 6);
  return patterns;
}

/**
 * A finished English sentence from outside this code: the server's error or alert, a label of the
 * shared package. Found whole in the dictionary, or by the message it was made from ("{name} is
 * deactivated"), whose values are then translated the same way. Anything else (what a person or an
 * agent wrote) comes back as it is.
 */
export function tMessage(text: string): string {
  if (active !== "ar" || !/[A-Za-z]{2}/.test(text)) return text;
  const seen = known.get(text);
  if (seen !== undefined) return seen;
  let answer = text;
  if (dictionary[text] !== undefined) {
    answer = look(text, undefined);
  } else if (text.length <= 600) {
    for (const { match, fixed, names, message } of messagePatterns()) {
      const found = text.includes(fixed) ? match.exec(text) : null;
      if (!found) continue;
      const values: Record<string, Value> = {};
      names.forEach((name, index) => {
        const value = found[index + 1]!;
        values[name] = /^\d[\d,.]*$/.test(value) ? value : tMessage(value);
      });
      answer = t(message, values);
      break;
    }
  }
  if (known.size > 2000) known.clear();
  known.set(text, answer);
  return answer;
}

/** The same for every text inside a label map or list, keeping its shape. */
export function tEach<T>(value: T): T {
  if (active !== "ar") return value;
  if (typeof value === "string") return tMessage(value) as T;
  if (Array.isArray(value)) return (value as unknown[]).map(tEach) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, tEach(item)])) as T;
  }
  return value;
}
