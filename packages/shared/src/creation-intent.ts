import { z } from "zod";

/*
 * What a message in a client's conversation asks ENMO to do. Three things can happen: one picture
 * is made now, a campaign is planned (and waits for its plan to be approved before anything is
 * rendered), or a question is answered. The rules below only decide when the words are plain. When
 * they aren't, the answer is "unclear" and the person is asked one short question: guessing wrong
 * either spends render credit nobody asked for or buries a one-line request under a plan.
 *
 * A picture costs money, so the rules lean away from it: a picture is made only when the words ask
 * for one to be made ("make a picture of…", "a photo of the shop") or, once the conversation has a
 * picture, when they ask for a change ("make it warmer"). A remark about a picture, a thank-you, a
 * word like "picture" in passing: none of them starts a render.
 *
 * The rules never move a message between kinds of conversation: a campaign's conversation keeps
 * going to the campaign (services/campaigns.ts), whatever its words are.
 */

export const CreationIntent = z.enum(["image", "campaign", "question"]);
export type CreationIntent = z.infer<typeof CreationIntent>;

/**
 * "unclear": the words could mean more than one thing, so the person is asked. "none": the words
 * ask for nothing ("thanks!", "perfect"), so nothing is made and nothing is asked.
 */
export type ResolvedIntent = CreationIntent | "unclear" | "none";

export interface IntentContext {
  /** The conversation already holds a picture a change could apply to. */
  hasImage: boolean;
}

/** What the person is asked when the words could mean either. */
export const INTENT_QUESTION = "Do you want one image now, or a campaign I plan with you first?";

export const INTENT_LABEL: Readonly<Record<CreationIntent, string>> = {
  image: "One image now",
  campaign: "Plan a campaign",
  question: "Just answer me",
};

const BEFORE = "(?<![\\p{L}\\p{N}])";
const AFTER = "(?![\\p{L}\\p{N}])";
/** Arabic words take "and", "for", "with" and "the" as prefixes. */
const AR_PREFIX = "(?:[وف])?(?:ال|لل|ل|ب)?";

function alternation(english: readonly string[], arabic: readonly string[] = []): string {
  return [
    ...(english.length > 0 ? [`${BEFORE}(?:${english.join("|")})${AFTER}`] : []),
    ...(arabic.length > 0 ? [`${BEFORE}${AR_PREFIX}(?:${arabic.join("|")})${AFTER}`] : []),
  ].join("|");
}

function words(english: readonly string[], arabic: readonly string[] = []): RegExp {
  return new RegExp(alternation(english, arabic), "iu");
}

function startsWith(pattern: RegExp, text: string): boolean {
  return new RegExp(`^\\s*(?:${pattern.source})`, "iu").test(text);
}

/** Asking for something to be made, not asking about it. */
const MAKE_EN = [
  "make",
  "create",
  "generate",
  "design",
  "draw",
  "produce",
  "plan",
  "write",
  "build",
  "prepare",
  "need",
  "want",
  // "Do a poster", but not "do they post on Fridays".
  "do\\s+(?:me\\s+)?(?:an?|the|one|some)",
  "give\\s+me",
  "get\\s+me",
  "show\\s+me",
];
const MAKE_AR = [
  "اعمل",
  "اعملي",
  "تعمل",
  "تعملي",
  "سوي",
  "تسوي",
  "سو",
  "صمم",
  "صممي",
  "تصمم",
  "ارسم",
  "ترسم",
  "انشئ",
  "أنشئ",
  "اكتب",
  "جهز",
  "خطط",
  "ابغى",
  "أبغى",
  "ابي",
  "أبي",
  "اريد",
  "أريد",
  "عايز",
  "عايزة",
  "محتاج",
  "محتاجة",
];
const MAKE = words(MAKE_EN, MAKE_AR);

/** Asks about something. Whatever else it says, it is a question. */
const ASKS_ABOUT = words(
  [
    "what",
    "who",
    "whom",
    "whose",
    "when",
    "where",
    "why",
    "how",
    "which",
    "tell\\s+me",
    "explain",
    "summari[sz]e",
    "remind\\s+me",
  ],
  // Not "من" or a bare "ما": they also open "من فضلك" (please) and a negation.
  [
    "ماذا",
    "ما\\s+هو",
    "ما\\s+هي",
    "متى",
    "أين",
    "اين",
    "لماذا",
    "ليش",
    "كيف",
    "كم",
    "اشرح",
    "وش",
    "ايش",
  ],
);

/** Opens a yes-or-no question. */
const YES_NO = words(
  ["is", "are", "was", "were", "does", "do", "did", "can", "could", "should", "would", "will"],
  ["هل"],
);

/** "Do a poster" is an order, not a question. */
const ORDER_WITH_DO = /^\s*do\s+(?:me\s+)?(?:an?|the|one|some)\b/iu;

/** A question that is really a request: "can you make…", "ممكن تعمل…". */
const POLITE_REQUEST =
  /^\s*(?:(?:can|could|would|will)\s+(?:you|u)\b|please\b|ممكن|لو\s+سمحت|من\s+فضلك)/iu;

/** Work that has copy, an approval and a publishing slot: all of it goes through a plan. */
const CAMPAIGN = words(
  [
    "campaigns?",
    "content\\s+(?:plan|calendar)",
    "calendar",
    "posts?",
    "reels?",
    "videos?",
    "clips?",
    "carousels?",
    "stor(?:y|ies)",
    "tiktoks?",
    "captions?",
    "series",
    "schedule",
    "publish",
    "launch",
  ],
  [
    "حملة",
    "حمله",
    "حملات",
    "منشور",
    "منشورات",
    "بوست",
    "بوستات",
    "ريل",
    "ريلز",
    "فيديو",
    "فيديوهات",
    "كاروسيل",
    "ستوري",
    "ستوريات",
    "كابشن",
    "خطة\\s+محتوى",
    "جدول",
    "نشر",
  ],
);

// Not "visual" or "background": "their visual style" and "some background on them" are no picture.
const IMAGE_NOUNS = [
  "image",
  "picture",
  "photo",
  "pic",
  "illustration",
  "poster",
  "banner",
  "graphic",
  "wallpaper",
  "thumbnail",
];
const IMAGE_NOUNS_AR = ["صورة", "صوره", "بوستر", "رسمة", "رسمه"];
/** "Photo shoot", "picture quality", "image style": the word names something else. */
const NOT_A_PICTURE =
  "(?!\\s+(?:shoot|shooting|session|quality|styles?|credits?|library|gallery|album|editor|editing|size|sizes|format|rights))";
const NOUN_EN = `(?:${IMAGE_NOUNS.join("|")})${AFTER}${NOT_A_PICTURE}`;
const NOUN_AR = `${AR_PREFIX}(?:${IMAGE_NOUNS_AR.join("|")})${AFTER}`;

const ONE_IMAGE = new RegExp(`${BEFORE}${NOUN_EN}|${BEFORE}${NOUN_AR}`, "iu");
const MANY_IMAGES = words(
  [
    ...IMAGE_NOUNS.map((noun) => `${noun}s`),
    `(?:\\d+|two|three|four|five|six|several|some|a\\s+few|multiple)\\s+(?:\\w+\\s+){0,2}?(?:${IMAGE_NOUNS.join("|")})`,
  ],
  ["صور", "بوسترات", "رسومات"],
);

/** Words between a verb and its picture that turn it into talk about a picture. */
const NOT_BETWEEN = "(?!(?:what|whether|if|why|how|know|that|about)\\b)";

/**
 * The words ask for a picture to be made: a make-verb with the picture as what it makes ("make me
 * a warm photo of…"), or a message that opens by naming the picture ("a photo of the shop front",
 * "poster for Friday", "صورة لفنجان قهوة").
 */
const ASKS_FOR_PICTURE = new RegExp(
  [
    `${BEFORE}(?:${MAKE_EN.join("|")})\\s+(?:${NOT_BETWEEN}[\\w'’-]+[\\s,]+){0,5}?${NOUN_EN}`,
    `^\\s*(?:(?:an?|one)\\s+)?(?:[\\w'’-]+\\s+){0,3}?${NOUN_EN}\\s+(?:of|for|with|showing|about)\\b`,
    `${BEFORE}${AR_PREFIX}(?:${MAKE_AR.join("|")})\\s+(?:\\S+\\s+){0,3}?${NOUN_AR}`,
    `^\\s*(?:${IMAGE_NOUNS_AR.join("|")})\\s+\\S`,
  ].join("|"),
  "iu",
);

/** Asks for the picture in the conversation to be different. */
const CHANGE = words(
  [
    "change",
    "make\\s+(?:it|this|that|them|the)",
    "more",
    "less",
    "warmer",
    "cooler",
    "darker",
    "lighter",
    "brighter",
    "bigger",
    "smaller",
    "closer",
    "wider",
    "taller",
    "softer",
    "sharper",
    "remove",
    "add",
    "replace",
    "move",
    "swap",
    "crop",
    "zoom",
    "rotate",
    "flip",
    "blur",
    "sharpen",
    "without",
    "instead",
    "try\\s+again",
    "redo",
    "regenerate",
    "fix",
    "adjust",
    // Not "use", "keep", "put" or "too": "use this one", "keep it" and "too late" change nothing.
    "vertical",
    "square",
    "portrait",
  ],
  [
    "غير",
    "غيري",
    "تغيير",
    "خلي",
    "خليها",
    "خليه",
    "زود",
    "زودي",
    "قلل",
    "شيل",
    "شيلي",
    "ضيف",
    "اضف",
    "أضف",
    "بدل",
    "حرك",
    "كبر",
    "صغر",
    "أفتح",
    "افتح",
    "أغمق",
    "اغمق",
    "بدون",
    "عدل",
    "عدلي",
  ],
);

/** A thank-you, an OK, a "never mind": the whole message, and a short one. */
const NOTHING_ASKED =
  /^\s*(?:thanks?(?:\s+you)?|thank\s+you|thx|ty|ok(?:ay)?|great|perfect|nice|good|lovely|beautiful|cool|awesome|amazing|wonderful|love\s+it|i\s+(?:love|like)\s+(?:it|this|that)|looks?\s+(?:great|good|nice|perfect|amazing)|well\s+done|got\s+it|done|no|nope|stop|cancel|never\s*mind|forget\s+it|hi|hello|hey|شكرا|شكراً|تمام|حلو|حلوة|ممتاز|ممتازة|جميل|جميلة|رائع|رائعة|لا|خلاص|مرحبا|اهلا|أهلا)(?![\p{L}\p{N}])/iu;
const SHORT_MESSAGE_WORDS = 6;

function wordCount(text: string): number {
  return text.split(/\s+/u).filter(Boolean).length;
}

/** A different picture, not a change to the one in the conversation. */
const NEW_IMAGE = new RegExp(
  [
    `${BEFORE}(?:new|another|different|second|separate)\\s+(?:\\w+\\s+){0,2}?(?:${IMAGE_NOUNS.join("|")}|one)${AFTER}`,
    `${BEFORE}(?:an?|one)\\s+(?:\\w+\\s+){0,2}?(?:${IMAGE_NOUNS.join("|")})${AFTER}`,
    `${BEFORE}(?:start\\s+over|from\\s+scratch)${AFTER}`,
    // Arabic without "the": "صورة ..." is a picture, "الصورة" is the one they are looking at.
    `${BEFORE}(?:[وف])?(?:صور[ةه]|بوستر|رسم[ةه])${AFTER}`,
  ].join("|"),
  "iu",
);

/**
 * What `text` asks for. In order:
 * - "what", "how" and the like open a question, and so does a yes-or-no question, unless it is a
 *   polite request to make something ("can you make…");
 * - words that mean posts, video or a calendar are a campaign. When a single picture is named too,
 *   or the conversation has a picture and nothing asks for a campaign to be made ("post it"), the
 *   person is asked;
 * - several pictures are asked about, because only one is made at a time;
 * - one picture is made only when the words ask for it to be made;
 * - in a conversation that has a picture, words that ask for a change are a change to it;
 * - a short thank-you or OK asks for nothing;
 * - anything else is unclear.
 */
export function resolveIntent(
  text: string,
  context: IntentContext = { hasImage: false },
): ResolvedIntent {
  const said = text.trim();
  if (!said) return "unclear";
  if (startsWith(ASKS_ABOUT, said)) return "question";
  const make = MAKE.test(said);
  const question =
    /[?؟]\s*$/u.test(said) || (startsWith(YES_NO, said) && !ORDER_WITH_DO.test(said));
  if (question && !(make && POLITE_REQUEST.test(said))) return "question";

  const many = MANY_IMAGES.test(said);
  const one = !many && ONE_IMAGE.test(said);
  if (CAMPAIGN.test(said)) {
    if (one || many) return "unclear";
    return context.hasImage && !make ? "unclear" : "campaign";
  }
  if (many) return "unclear";
  if (one && ASKS_FOR_PICTURE.test(said)) return "image";
  const nothing = NOTHING_ASKED.test(said) && wordCount(said) <= SHORT_MESSAGE_WORDS;
  if (context.hasImage && !nothing && CHANGE.test(said)) return "image";
  if (nothing && !make) return "none";
  return "unclear";
}

/**
 * In a conversation that already has a picture: whether the words ask for a different picture
 * ("another image of the shop", "a poster for Friday") and not for a change to that one ("make it
 * warmer", "the picture needs more light").
 */
export function asksForNewImage(text: string): boolean {
  return NEW_IMAGE.test(text);
}
