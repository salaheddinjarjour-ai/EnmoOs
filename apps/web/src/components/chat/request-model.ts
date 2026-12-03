import { t } from "@/i18n";
import type { CreationIntent } from "@enmo/shared";
import { START_TEXT } from "./conversation-model";

/*
 * Help with writing a request (NewConversation, MessageField): a ready request is a few labelled
 * lines to fill in, put in the message box itself, so what is sent is what the person reads there.
 * A line left empty is never sent, Enter goes to the next one, and changing from a reel to a post
 * keeps what was filled in. The questions "Improve the request" comes back with are lines of the
 * same sort. Pure, so it is unit-tested.
 */

export type RequestKind = "reel" | "post" | "carousel" | "story" | "picture" | "week";

type LineKey =
  | "about"
  | "goal"
  | "show"
  | "slides"
  | "end"
  | "when"
  | "place"
  | "light"
  | "shape"
  | "count"
  | "start";

interface RequestLine {
  key: LineKey;
  label: string;
}

export interface ReadyRequest {
  kind: RequestKind;
  /** The button. */
  name: string;
  intent: CreationIntent;
  /** What is sent when the first line is left empty and others aren't. */
  bare: string;
  /** The first says what it is and what it is about. */
  lines: readonly [RequestLine, ...RequestLine[]];
}

const GOAL: RequestLine = { key: "goal", label: t("The goal") };
const SHOW: RequestLine = { key: "show", label: t("What must appear") };
const END: RequestLine = { key: "end", label: t("How it ends") };
const WHEN: RequestLine = { key: "when", label: t("Where and when it is posted") };

export const READY_REQUESTS: readonly ReadyRequest[] = [
  {
    kind: "reel",
    name: t("Reel"),
    intent: "campaign",
    bare: t("A reel"),
    lines: [{ key: "about", label: t("A reel about") }, GOAL, SHOW, END, WHEN],
  },
  {
    kind: "post",
    name: t("Post##request-kind"),
    intent: "campaign",
    bare: t("A post"),
    lines: [{ key: "about", label: t("A post about") }, GOAL, SHOW, WHEN],
  },
  {
    kind: "carousel",
    name: t("Carousel"),
    intent: "campaign",
    bare: t("A carousel"),
    lines: [
      { key: "about", label: t("A carousel about") },
      GOAL,
      { key: "slides", label: t("What each slide says") },
      END,
      WHEN,
    ],
  },
  {
    kind: "story",
    name: t("Story"),
    intent: "campaign",
    bare: t("A story"),
    lines: [{ key: "about", label: t("A story about") }, SHOW, END, WHEN],
  },
  {
    kind: "picture",
    name: t("Picture##request-kind"),
    intent: "image",
    bare: t("A picture"),
    lines: [
      { key: "about", label: t("A picture of") },
      { key: "place", label: t("The place") },
      { key: "light", label: t("The light and mood") },
      { key: "shape", label: t("The shape (square, vertical)") },
    ],
  },
  {
    kind: "week",
    name: t("A week of posts"),
    intent: "campaign",
    bare: t("A week of posts"),
    lines: [
      { key: "about", label: t("A week of posts about") },
      { key: "count", label: t("How many, and on which platforms") },
      GOAL,
      { key: "start", label: t("Starts on") },
    ],
  },
];

/** Every line a ready request can have; the same words mean the same line in each of them. */
const LINES: readonly RequestLine[] = READY_REQUESTS.flatMap((request) => request.lines);

const opening = (line: RequestLine) => `${line.label}:`;

/** The line of a ready request that this line of text is, with what was filled in. */
function filledLine(text: string): { line: RequestLine; value: string } | null {
  const said = text.trim();
  for (const line of LINES) {
    if (said.startsWith(opening(line))) {
      return { line, value: said.slice(opening(line).length).trim() };
    }
  }
  return null;
}

/** A line still waiting to be filled in: one of a ready request's, or a question with no answer. */
function isOpenLine(text: string, questions: readonly string[]): boolean {
  return filledLine(text)?.value === "" || (questions.includes(text.trim()) && text.trim() !== "");
}

/** The ready request the text is, if it still is one. */
export function kindOfRequest(text: string): RequestKind | null {
  const there = new Set(text.split("\n").map((line) => filledLine(line)?.line));
  return READY_REQUESTS.find((request) => there.has(request.lines[0]))?.kind ?? null;
}

/** Whether nothing of a ready request has been filled in yet. */
export function isUntouched(text: string): boolean {
  return text.split("\n").every((line) => !line.trim() || isOpenLine(line, []));
}

export interface Typed {
  text: string;
  /** Where typing goes on. */
  caret: number;
}

/**
 * The text as a ready request of this kind. Lines already filled in keep their answers; plain text
 * becomes what the request is about, with anything after its first line kept underneath.
 */
export function asRequest(text: string, kind: RequestKind): Typed {
  const request = READY_REQUESTS.find((item) => item.kind === kind)!;
  const said = text.trim() === START_TEXT.campaign?.trim() ? "" : text;
  const answers = new Map<LineKey, string>();
  const rest: string[] = [];
  for (const line of said.split("\n")) {
    const filled = filledLine(line);
    if (filled?.value) {
      if (request.lines.some(({ key }) => key === filled.line.key)) {
        answers.set(filled.line.key, filled.value);
      } else rest.push(line.trim());
    } else if (!filled && line.trim()) rest.push(line.trim());
  }
  if (!answers.has("about")) {
    const first = rest.findIndex((line) => !filledLine(line));
    if (first >= 0) answers.set("about", rest.splice(first, 1)[0]!);
  }
  const lines = request.lines.map((line) => `${opening(line)} ${answers.get(line.key) ?? ""}`);
  const next = [...lines, ...rest].join("\n");
  return { text: next, caret: nextOpenLine(next, 0, [], true) ?? next.length };
}

/** A question on a line of its own at the end, ready to be answered. */
export function withQuestion(text: string, question: string): Typed {
  const before = text.trimEnd();
  const next = `${before}${before ? "\n" : ""}${question} `;
  return { text: next, caret: next.length };
}

/**
 * Where the next line to fill in ends, after the line the caret is on (or from the first line on);
 * null when there is none.
 */
export function nextOpenLine(
  text: string,
  caret: number,
  questions: readonly string[],
  fromHere = false,
): number | null {
  let start = 0;
  for (const line of text.split("\n")) {
    const end = start + line.length;
    if ((fromHere ? end >= caret : start > caret) && isOpenLine(line, questions)) return end;
    start = end + 1;
  }
  return null;
}

/**
 * What is sent: the text as typed, without the lines nobody filled in. A ready request whose first
 * line is empty still says what it is ("A reel"). Empty when nothing was filled in at all.
 */
export function finishedRequest(text: string, questions: readonly string[] = []): string {
  const lines = text.split("\n");
  if (!lines.some((line) => isOpenLine(line, questions))) return text;
  if (isUntouched(text)) return "";
  return lines
    .flatMap((line) => {
      if (!isOpenLine(line, questions)) return [line.trimEnd()];
      const request = READY_REQUESTS.find((item) => item.lines[0] === filledLine(line)?.line);
      return request ? [request.bare] : [];
    })
    .join("\n")
    .trim();
}

/* ── The language the posts are written in ───────────────────────────────────────────────────── */

export const POST_LANGUAGES = ["egyptian", "levantine", "gulf", "standard", "english"] as const;
export type PostLanguage = (typeof POST_LANGUAGES)[number];

export const POST_LANGUAGE_LABEL: Readonly<Record<PostLanguage, string>> = {
  egyptian: t("Egyptian Arabic"),
  levantine: t("Levantine Arabic"),
  gulf: t("Gulf Arabic"),
  standard: t("Modern Standard Arabic"),
  english: t("English##language"),
};

/** The message with the language the posts should be in; as it is when the client's own will do. */
export function withPostLanguage(text: string, language: PostLanguage | null): string {
  if (!language) return text;
  return `${text.trimEnd()}\n${t("Language of the posts")}: ${POST_LANGUAGE_LABEL[language]}`;
}
