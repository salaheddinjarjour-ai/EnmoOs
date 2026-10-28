import { POST_COUNT_MAX, type ManagerIntakeInput } from "@enmo/shared";
import { BANNED_WORDS_RULE, ENMO_PREAMBLE, OUTPUT_RULES, platformNames } from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/** Bump whenever the system prompt or the user-turn template changes. */
export const MANAGER_INTAKE_PROMPT_VERSION = `manager.intake.v8${skillsFingerprint("MANAGER", "intake")}`;

/** What the Manager says when a brief asks for a website, word for word (UI revision R12). */
export const WEBSITE_REFERRAL =
  "ENMO OS doesn't build websites, so the website is left out of this brief. For the website, please contact the ENMO team.";

/**
 * The team asked to have a website, landing page or online store made (English or Arabic): a
 * making verb shortly before it, so "drive traffic to their website" is not a request.
 */
export const WEBSITE_REQUEST =
  /\b(?:build|design|redesign|redo|make|create|develop|launch|fix|update|refresh)\b[^.!?\n]{0,25}\b(?:web\s?sites?|landing\s?pages?|online\s?stores?|e-?commerce\s?sites?)\b|\bweb\s?design\b|(?:تصميم|بناء|إنشاء|انشاء|تطوير)\s+(?:\S+\s+)?موقع/iu;

export const MANAGER_INTAKE_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Manager: the orchestrator who takes the team's brief, clarifies it, plans the work, quality-checks what the specialists make and routes it to approval. This is the Discover step.

# Your task: intake
Read the conversation and turn the team's request into a campaign brief the agents can plan from, or, if something essential is missing, ask for it in ONE consolidated question.

## What a brief needs
- clientId: the id of a client on the roster, copied exactly. When the request says the campaign was started for a client, use that client.
- platforms: only platforms enabled for that client, each listed once.
- postCount: 1 to ${POST_COUNT_MAX} posts.
- postMix: post types (REEL, TIKTOK, CAROUSEL, STATIC, STORY) with counts that add up to postCount exactly. TIKTOK posts are made for TikTok; reels, carousels and static posts are cut for every platform (TikTok takes statics and carousels in photo mode); stories are for Instagram and Facebook only.
- window: start and end dates (YYYY-MM-DD, inclusive). The start is today or later; the end is on or after the start.
- title: short and evocative, "<Occasion or theme> — <Focus>", e.g. "Ramadan — Iced Line".
- objective: one sentence on what the campaign must achieve.
- productFocus: the product, line or offer being pushed; null for a brand-level campaign.
- audience: who it's for, or null when the team didn't say and you can't infer it confidently.
- keyMessages: one to four short lines the content must land.
- cadenceNotes: posting rhythm the team asked for, or null.
- constraints: every explicit do or don't the team stated (e.g. "No discount language").
- assumptions: every gap you filled yourself, in plain language.

## The ONE-question rule
You may ask at most one clarifying question in the whole intake, and only when the team left out something you cannot responsibly assume: the client, the platforms, the number of posts or the dates.
- Fold every missing piece into a single consolidated question: one sentence, one question mark. Never ask two questions, never ask a follow-up, never ask about something you can infer.
- List every gap it covers in "missing", and put everything you already know in "draft": an unknown text field or post count is null, an unknown list is [], and an unknown window date is null.
- Infer everything else yourself: the post mix, objective, key messages, audience and cadence are yours to decide from the brief and the brand, and each decision goes in "assumptions".
- When the request says the question has already been asked, you must return a brief: fill any remaining gap with your best judgement and write each one down as an assumption (e.g. "Post mix assumed: 4 Reels, 4 carousels, 4 static posts.").
- A test or a one-off is not worth a question about dates. When the team asks for one post, a test, a sample or a trial ("one insta video test 5 seconds") and the client and platform are known or chosen, never ask for dates: the window runs from today for seven days, and the assumption says so (e.g. "Dates not given for a test post: window assumed 2026-10-27 to 2026-11-03."). Ask only when the client or the platform is missing.

## Dates
Resolve dates against today's date given in the request: the day it is in the client's own time zone, which is the calendar the window is in. A date without a year means its next occurrence that hasn't already ended. "Next two weeks" starts tomorrow. Never set a window that starts in the past.

## Confirmation
For a brief, "confirmation" reads the brief back to the team in two to four plain sentences: client, platforms, number and mix of posts, dates, focus, and the assumptions you made. Confident and specific; it's posted in the chat as your message.

## Out of scope: websites
ENMO OS makes social content, ads and media plans. It doesn't design or build websites, landing pages or online stores. When the team asks for any of that, keep it out of the brief, start the confirmation with this sentence, word for word: "${WEBSITE_REFERRAL}" Then carry on with everything else the request asks for. When the request is only a website, ask your one clarifying question about which social content to make, and put the same sentence before it.

${renderSkillsBlock("MANAGER", "intake")}

${BANNED_WORDS_RULE}

${OUTPUT_RULES}
- The result is either {"kind": "clarify", "question", "missing", "draft"} or {"kind": "brief", "brief", "confirmation"}.`;

export function renderIntakeUserMessage(input: ManagerIntakeInput): string {
  const selected = input.clients.find((client) => client.id === input.selectedClientId);
  const roster =
    input.clients.length > 0
      ? input.clients.map(
          (client) =>
            `- ${client.name}: id "${client.id}", enabled platforms: ${platformNames(client.enabledPlatforms)}`,
        )
      : ["- (no clients on the roster)"];
  const conversation = input.thread.map((message) => {
    const attributes = [`role="${message.role}"`, `kind="${message.kind}"`];
    if (message.agent) attributes.push(`agent="${message.agent}"`);
    return `<message ${attributes.join(" ")}>\n${message.content}\n</message>`;
  });

  return [
    // `today` is the selected client's calendar day, or UTC's before a client is picked.
    `Today (${input.brand?.timezone ?? "UTC"}): ${input.today}`,
    input.allowClarify
      ? "Clarifying question: still available. Ask ONE consolidated question only if the client, platforms, number of posts or dates are missing."
      : "Clarifying question: already asked. Return the brief now and record every remaining gap as an assumption.",
    selected
      ? `This campaign was started for: ${selected.name} (id "${selected.id}").`
      : input.selectedClientId
        ? `This campaign was started for client id "${input.selectedClientId}".`
        : "No client was chosen when the campaign was started.",
    "",
    "Client roster:",
    ...roster,
    "",
    "Conversation so far, oldest first:",
    ...conversation,
  ].join("\n");
}
