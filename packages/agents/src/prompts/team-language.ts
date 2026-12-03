import type { AppLanguage } from "@enmo/shared";
import type { AgentDefinition } from "../definition";
import { LOGO_REFERRAL, WEBSITE_REFERRAL } from "./manager-intake";

/*
 * The team works in English or Arabic (User.language). What an agent writes FOR THE TEAM (a chat
 * reply, a plan's summary, QA notes, the reason for a slot) comes in the reader's language; what the
 * audience reads stays in the client's, and what an image model reads stays English. English is how
 * the prompts are written, so only Arabic adds anything: one block after the client's brand, which
 * leaves the frozen prompt (and its cache) alone.
 *
 * MANAGER.steer, MANAGER.answer, MANAGER.read, MANAGER.improve and MANAGER.logo aren't here: they
 * already reply in the language the person wrote in.
 */

/** The intake's two fixed sentences, as the Manager says them in Arabic. */
export const WEBSITE_REFERRAL_AR =
  "نظام إنمو لا يصمّم المواقع، لذلك لم يدخل الموقع في هذا البريف. من أجل الموقع تواصل مع فريق إنمو.";
export const LOGO_REFERRAL_AR =
  "الشعار ليس منشورًا، لذلك لم يدخل في هذا البريف. يمكن تصميمه من «أفكار الشعار» في القائمة.";

const CONTENT_LANGUAGE =
  "What the audience reads is not for the team. Write it in the language the brand speaks to its audience in: the one the request or the brief's constraints ask for, else the one the brand voice, the discovery answers or the skill file call for or are quoted in. An Arabic brief, plan or note from the team says nothing about it. Only when nothing at all shows the language, write it in Arabic.";

const IMAGE_MODEL_ENGLISH =
  "Everything an image or video model reads is English, whatever language the brief, the copy and the notes are in: never put Arabic words in it.";

/** Per action: the fields the team reads, and what else in the reply needs a word about language. */
const TEAM_FIELDS: Readonly<Record<string, { fields: string | null; also?: readonly string[] }>> = {
  "MANAGER.intake": {
    fields:
      "confirmation, question, and every free text of the brief and the draft (title, objective, productFocus, audience, keyMessages, cadenceNotes, constraints, assumptions)",
    also: [
      "When the request or the client's brand shows which language the posts are written in, say it as one line in constraints, e.g. «لغة المنشورات: الإنجليزية».",
      `The two fixed sentences are said in Arabic, word for word. For a website: "${WEBSITE_REFERRAL_AR}" instead of "${WEBSITE_REFERRAL}" For a logo: "${LOGO_REFERRAL_AR}" instead of "${LOGO_REFERRAL}"`,
    ],
  },
  "MANAGER.plan": {
    fields: "summary, each post's angle and pillarHint, and each node's instructions",
    also: [
      "When the posts are in another language than Arabic, say so in the write nodes' instructions.",
    ],
  },
  "MANAGER.qa": {
    fields: "summaryForReviewer, and each issue's problem and instruction",
    also: [
      "When an instruction gives replacement words for the post itself, those words are in the post's language.",
    ],
  },
  "MANAGER.profile": {
    fields: "voiceSummary, keywords, and what stands under each heading of skillFile",
    also: [
      "The headings of skillFile stay exactly as the rules above give them.",
      "Say in voiceSummary which language, and which dialect if it shows, the brand speaks to its audience in: the Copywriter follows it.",
    ],
  },
  "MANAGER.onboard": {
    fields:
      "every value and list item that describes the client (business, products, audience, goals, voice, keywords, imagery, avoid, themes), and each question",
    also: [
      "A source's quote is copied word for word from the material, in its own language. Banned words are listed in the languages the audience reads.",
      "Say in voice which language, and which dialect if it shows, the brand speaks to its audience in: the Copywriter follows it.",
    ],
  },
  "MANAGER.teach": {
    fields: "summary, and each proposal's title, summary and reason",
    also: ["A proposal's body stays in the language of the material."],
  },
  "STRATEGIST.plan": {
    fields: "each pillar's name and description, and each angle's angle and rationale",
    also: [
      "A pillar that a learning names as its category keeps that name exactly, in the language it is in.",
      `The hook is what the audience reads. ${CONTENT_LANGUAGE}`,
    ],
  },
  "COPYWRITER.write": {
    fields: "each scene's visualNote",
    also: [
      `Every other text is what the audience reads: captions, hashtags, cta, altText, voiceover, overlayText, hookText, slides and onScreenText. ${CONTENT_LANGUAGE}`,
    ],
  },
  "VISUAL_DIRECTOR.direct": { fields: null, also: [IMAGE_MODEL_ENGLISH] },
  "VISUAL_DIRECTOR.review": {
    fields: "issues",
    also: [`revisedPrompt is for the image model. ${IMAGE_MODEL_ENGLISH}`],
  },
  "VISUAL_DIRECTOR.design": {
    fields: "notes",
    also: ["Every word on screen comes from the copy, in the copy's own language."],
  },
  "VISUAL_DIRECTOR.designReview": { fields: "issues and notes" },
  "VISUAL_DIRECTOR.clips": {
    fields: "each clip's reason",
    also: ["title and hook stay in the language of the recording."],
  },
  "PUBLISHER.schedule": { fields: "each assignment's reason" },
  "ANALYST.weekly": {
    fields: "summary, each learning's takeaway and recommendation, and strategistBrief",
    also: ["A pillar's name is written exactly as the posts carry it."],
  },
  "ANALYST.report": { fields: "summary" },
  "MEDIA_BUYER.plan": {
    fields:
      "summary, objective, every reason, each audience's name and description, placements, each test's name, hypothesis, variable, variants and successMeasure, and assumptions",
    also: [`adCopy is what the audience reads. ${CONTENT_LANGUAGE}`],
  },
};

const HOW_TO_WRITE = [
  "- Plain Modern Standard Arabic, the way a colleague writes to a colleague in Damascus, Cairo or Riyadh: short sentences, everyday words, nothing that reads translated from English.",
  "- Arabic punctuation (، ؛ ؟ and «…»), the digits 0 to 9, no diacritics beyond what a word needs to be read right. A date inside a sentence is written as people say it (4 ديسمبر, with the year only when it isn't this one), never 2026-12-04.",
  "- The team's own words: منشور for a post, ريل, ستوري, كاروسيل, كابشن for a caption, هاشتاغ, بريف, حملة, لقطة for a shot, مشهد for a scene, شريحة for a slide, الافتتاحية for a hook, نبرة العلامة for the brand voice; إنستغرام، فيسبوك، تيك توك. Names of people, brands, files and tools stay as they are written.",
  "- Nobody has a gender here: word it so that no verb or adjective has to agree with the reader or with a teammate.",
  "- Character limits and every other rule above still hold. Ids, refs, dates, colours, enum values and JSON keys stay exactly as the schema gives them, and anything quoted stays word for word.",
] as const;

/** The block an action gets when the person it writes to works in Arabic; "" when it needs none. */
export function renderTeamLanguageBlock(key: string, language: AppLanguage): string {
  const entry = language === "ar" ? TEAM_FIELDS[key] : undefined;
  if (!entry) return "";
  const also = (entry.also ?? []).map((line) => `- ${line}`);
  if (entry.fields === null) return ["# Language", ...also].join("\n");
  return [
    "# Language: your words to the team are Arabic",
    `The person on Enmo's team who reads this works in Arabic. Write these fields in Arabic: ${entry.fields}.`,
    ...HOW_TO_WRITE,
    ...also,
  ].join("\n");
}

/** Marks an AgentRun's prompt version as one that wrote to the team in Arabic. */
const VERSION_MARK = ".ar";

/** The prompt version without that mark: what the step's instructions are, whoever they wrote to. */
export function promptVersionOf(version: string): string {
  return version.endsWith(VERSION_MARK) ? version.slice(0, -VERSION_MARK.length) : version;
}

/** The definition as it writes to someone who works in `language`; itself when nothing changes. */
export function withTeamLanguage<I, O>(
  definition: AgentDefinition<I, O>,
  language: AppLanguage,
): AgentDefinition<I, O> {
  const block = renderTeamLanguageBlock(`${definition.agent}.${definition.action}`, language);
  if (block === "") return definition;
  return {
    ...definition,
    promptVersion: `${definition.promptVersion}${VERSION_MARK}`,
    brandBlock: (input) => {
      const brand = definition.brandBlock(input);
      return brand === null ? block : `${brand}\n\n${block}`;
    },
  };
}
