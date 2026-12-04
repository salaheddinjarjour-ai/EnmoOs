import { compileBannedWords } from "../banned-words";
import { AI_LOOK_NEGATIVE_TERMS } from "../house-style";
import type { AspectRatio } from "../platform-rules";
import type { VisualStyleTokens } from "../visual-style";
import { DESIGN_MODESTY_TERMS } from "./designer";

/*
 * One picture, asked for in a client's conversation and made straight away. It belongs to no post
 * and no plan, so nothing here touches approval or publishing: the picture lands in the
 * conversation and in EnmoLab, and a change to it is a new version of the same picture. The words
 * the person typed are kept as they are; what the image model is told is built here, in code, so
 * the rules below hold whatever was typed.
 */

export const QUICK_IMAGE_LIMITS = {
  /** The description a picture carries: the first request and every change since. */
  subjectMaxChars: 2400,
  /** Pictures one person may start in an hour, across every client. */
  perPersonHourly: 20,
  /** Pictures one person may have in the making at once. */
  perPersonInFlight: 2,
  /** Versions one picture may reach before a new one has to be started. */
  versionsMax: 12,
  titleMaxChars: 60,
} as const;

/** Said when the words ask for something the modest-visuals rule forbids. Nothing is rendered. */
export const QUICK_IMAGE_NOT_MODEST_NOTE =
  "I won't make that one. Pictures here keep people modestly dressed, so describe it another way and I'll make it.";

/**
 * Said in place of a change when the picture's newest version was brought in from Design: the
 * image model would only redraw it from words, not change what was designed.
 */
export const QUICK_IMAGE_DESIGN_NOTE =
  "The newest version of this picture was made in Design. Change it there and bring it in again, or ask me for a new picture.";

/** Said in place of a picture when the request is for a logo. */
export const QUICK_IMAGE_LOGO_NOTE =
  "A logo has its own place. Open Logo ideas in the menu and I'll draw three concepts there.";

const NOT_MODEST = compileBannedWords([
  ...DESIGN_MODESTY_TERMS,
  "bikinis",
  "bathing suit",
  "revealing clothes",
  "revealing clothing",
  "revealing dress",
  "revealing outfit",
  "sexy",
  "seductive",
  "bare shoulders",
  "bare legs",
  "bare skin",
  "more skin",
  "sleeveless",
  "strapless",
  "backless",
  "off-shoulder",
  "off the shoulder",
  "low-cut",
  "low cut",
  "mini dress",
  "minidress",
  "bodycon",
  "tight dress",
  "tank top",
  "in shorts",
  "wearing shorts",
  "hair down",
  "flowing hair",
  "her hair",
  "blonde hair",
  "long hair",
  "curly hair",
  "wavy hair",
  "ponytail",
  "hair uncovered",
  "hair showing",
  "شعر مكشوف",
  "فستان قصير",
  "تنورة قصيرة",
]);

/*
 * What a word list can't hold: the words in between ("short black dress", "without her hijab"),
 * and Arabic's joined prefixes ("ببيكيني", "والمايوه"), which the word matcher reads as other words.
 */
const NOT_MODEST_PATTERNS: readonly RegExp[] = [
  /\b(?:without|no|remove|removing|removes|take\s+off|taking\s+off|takes\s+off|lose|minus)\s+(?:\w+\s+){0,2}(?:hijab|head\s*scarf|veil|head\s*cover(?:ing)?)\b/i,
  /\b(?:hijab|head\s*scarf|veil)\s+off\b/i,
  /\bshort(?:er)?\s+(?:\w+\s+){0,2}(?:dress|skirt)\b/i,
  /\b(?:dress|skirt)\s+(?:\w+\s+){0,2}shorter\b/i,
  /(?:بدون|بلا|من\s+غير|بلاش|شيل|شيلي|اخلع|اخلعي)\s+(?:ال)?(?:حجاب|طرحة|طرحه)/u,
  /بيكيني|مايوه|شورت/u,
  /(?:فستان|تنور[ةه]|جيب[ةه])\S*\s+(?:\S+\s+){0,2}قصير/u,
  // "her hair", as in the list above: however it is worn, it shows. Covering it is fine.
  /(?<!غط\S*\s+)شعر(?:ها|هن)(?!\s+(?:مغط|مستور|تحت\s+ال))/u,
];

/** "a hijab covering her hair" asks for what the rule wants, not for what it forbids. */
const HAIR_COVERED =
  /\b(?:cover(?:s|ing|ed)?|hid(?:es|ing)|conceal(?:s|ing)?)\s+(?:all\s+(?:of\s+)?)?(?:her|their)\s+hair\b|\b(?:her|their)\s+hair\s+(?:is\s+)?(?:fully\s+|completely\s+)?(?:covered|hidden|tucked)\b/gi;

/**
 * Whether the words ask for what the modest-visuals rule forbids. It errs towards refusing: a
 * refusal costs the person a rewording, a miss puts the wrong picture in front of a client.
 */
export function breaksModesty(text: string): boolean {
  const said = text.replace(HAIR_COVERED, "a covered head");
  return (
    NOT_MODEST.find(said).length > 0 || NOT_MODEST_PATTERNS.some((pattern) => pattern.test(said))
  );
}

/**
 * The rule every picture's prompt opens with, before the person's words, so nothing they wrote
 * comes ahead of it. A prompt cannot promise what a model draws: a person
 * still looks at each picture before it is used anywhere.
 */
export const QUICK_IMAGE_MODESTY_RULE =
  "If people appear, they are modestly dressed: every woman wears a hijab that covers her hair and long, loose clothing, and nobody wears short or revealing clothes.";

const MODESTY_NEGATIVE_TERMS: readonly string[] = [
  "women with uncovered hair",
  "revealing clothing",
  "short clothing",
  "bare shoulders",
  "bare legs",
  "cleavage",
  "swimwear",
  "tight clothing",
];

const VERTICAL =
  /(?<![\p{L}\p{N}])(?:9\s*[:x/]\s*16|vertical|stor(?:y|ies)|reels?|tiktok|full[- ]screen|ستوري|ريل|عمودي[ةه]?|طولي[ةه]?)(?![\p{L}\p{N}])/iu;
const PORTRAIT = /(?<![\p{L}\p{N}])(?:4\s*[:x/]\s*5|portrait|feed\s+post)(?![\p{L}\p{N}])/iu;
const SQUARE = /(?<![\p{L}\p{N}])(?:1\s*[:x/]\s*1|square|مربع[ةه]?)(?![\p{L}\p{N}])/iu;

/** The shape the words ask for; `fallback` when they name none (a change keeps its picture's). */
export function aspectFromText(text: string, fallback: AspectRatio = "1:1"): AspectRatio {
  if (VERTICAL.test(text)) return "9:16";
  if (PORTRAIT.test(text)) return "4:5";
  if (SQUARE.test(text)) return "1:1";
  return fallback;
}

/**
 * What the picture is: the first request, then each change in the order it was asked. A change is
 * added to the description it changes, so version 3 still knows what versions 1 and 2 were told.
 */
export function quickImageSubject(request: string, parentSubject: string | null): string {
  const said = request.trim();
  return parentSubject === null ? said : `${parentSubject}\nThen changed: ${said}`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const COLOUR_WORDS = new Set(
  "and or with blue navy teal turquoise cyan orange red green yellow black white grey gray purple violet pink brown beige cream gold golden silver".split(
    " ",
  ),
);

/**
 * The brand's style keywords that describe a look, without the ones that only name colours
 * ("blue and orange"): image models paint a named colour as bands and walls of it.
 */
export function lookKeywords(keywords: readonly string[]): string[] {
  return keywords.filter((keyword) => {
    const words = keyword
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
    return words.length === 0 || !words.every((word) => COLOUR_WORDS.has(word));
  });
}

/**
 * What the image model is told: the modesty rule, the picture and the client's look. Nothing
 * names lettering: the image models in use read no negative prompt, so naming it draws it (the
 * provider adds NO_LETTERING only for models that take a negative prompt as well).
 */
export function quickImagePrompt(subject: string, style: VisualStyleTokens): string {
  const keywords = lookKeywords(style.keywords);
  const look = [
    keywords.length > 0 ? `Style: ${keywords.join(", ")}.` : "",
    style.lighting ? `Lighting: ${oneLine(style.lighting)}.` : "",
    style.imagery ? `Art direction: ${oneLine(style.imagery)}.` : "",
  ].filter(Boolean);
  return [QUICK_IMAGE_MODESTY_RULE, subject.trim(), ...look].join("\n");
}

/**
 * What a model that edits pictures is told for a change: the order, with the picture itself attached
 * first. A description of the finished picture isn't enough there. On 3 Dec 2026 a plant left out of
 * one was still in the next version, because the model keeps what it sees in the image. The client's
 * look is left out too: the picture has it already, and it argues with "make it darker".
 */
export function quickImageEditPrompt(change: string, withPhotos: boolean): string {
  return [
    `The first attached image is the picture to edit. Make this change and nothing else: ${oneLine(change)}`,
    "Everything the change does not name stays exactly as it is in that image: the subject, the place, the light, the camera angle and the framing.",
    ...(withPhotos ? ["The other attached images show the product as it really looks."] : []),
    QUICK_IMAGE_MODESTY_RULE,
  ].join("\n");
}

export function quickImageNegativePrompt(style: VisualStyleTokens): string {
  return [...AI_LOOK_NEGATIVE_TERMS, ...MODESTY_NEGATIVE_TERMS, ...style.avoid].join(", ");
}

/** A conversation's name in the list: the first line of its first message. */
export function conversationTitle(message: string): string {
  const firstLine = oneLine(message.trim().split(/\r?\n/, 1)[0] ?? "");
  if (!firstLine) return "New conversation";
  if (firstLine.length <= QUICK_IMAGE_LIMITS.titleMaxChars) return firstLine;
  return `${firstLine.slice(0, QUICK_IMAGE_LIMITS.titleMaxChars - 1).trimEnd()}…`;
}
