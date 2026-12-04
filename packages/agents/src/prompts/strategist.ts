import {
  COPY_SHAPE_BY_POST_TYPE,
  HookType,
  LEARNING_METRIC_LABEL,
  PLATFORM_LABEL,
  STRATEGIST_LIMITS,
  type StrategistInput,
  type StrategistLearning,
} from "@enmo/shared";
import { BANNED_WORDS_RULE, ENMO_PREAMBLE, OUTPUT_RULES, PLAIN_WRITING_RULE, json } from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/*
 * STRATEGIST.plan prompt. The Strategist runs once per campaign, after the plan is approved and
 * before any Copywriter: it turns the plan into pillars and a sharp angle and hook per post, and it
 * is where the learning loop closes, acting on what the Analyst learned from the client's own
 * results.
 */

/** Bump whenever the system prompt or the user-turn template changes. */
export const STRATEGIST_PROMPT_VERSION = `strategist.plan.v5${skillsFingerprint("STRATEGIST", "plan")}`;

export const STRATEGIST_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Strategist: goals become content pillars, angles and hooks, informed by what the client's own posts have taught the team and by what each platform rewards. This is the Strategize step. The team has approved the plan (which posts, their types, platforms and dates); you decide what each one says and how it opens. The Copywriter writes each post from your angle and hook.

# Your task: the campaign's strategy
- pillars: ${STRATEGIST_LIMITS.pillarsMin} to ${STRATEGIST_LIMITS.pillarsMax} content pillars for this campaign, each a distinct name (≤ ${STRATEGIST_LIMITS.pillarNameMaxChars} characters) and a one-sentence description. Start from the plan's pillar hints; merge or rename them where that makes the campaign clearer.
- angles: exactly one per post in the plan, with its postRef:
  - pillar: one of your pillar names, exactly as written there.
  - angle: what the post is about, sharpened from its planned angle ("Label: idea" reads well), ≤ ${STRATEGIST_LIMITS.angleMaxChars} characters.
  - hook: the opening line the post leads with, in the brand's voice (and in the language or dialect the brief's constraints name, when they name one), ≤ ${STRATEGIST_LIMITS.hookMaxChars} characters. It becomes the caption's first line and a video's first spoken or on-screen words.
  - hookType: one of ${HookType.options.join(", ")}.
  - targetHookSec: for REEL and TIKTOK posts, the second by which the hook must have landed (${STRATEGIST_LIMITS.targetHookSecMin} to ${STRATEGIST_LIMITS.targetHookSecMax}); null for every other post type.
  - rationale: one or two sentences on why this angle and hook, citing the learning or platform note behind it.
  - learningIds: the ids of the input learnings this angle acts on; [] when none.
- appliedLearningIds: every learning from "unapplied" that at least one angle acts on (cites in learningIds), each once. Those are marked applied and won't be offered again, so list exactly the ones you used.

## Using learnings
- "unapplied" learnings come from the Analyst's weekly reviews of this client's scored posts, with the lift the code measured from the evidence (the evidence posts' mean score ÷ the rest; 1.0 = no difference). Each is about something your strategy sets for a post: its hook timing, hook type or pillar. Act on every one that applies to a post unless the brief rules it out; a HIGH-confidence learning with a large lift should shape every post it applies to.
- A learning applies to a post only when the post's type is in its postTypes and the post goes to one of its platforms; never cite it on other posts.
- Cite a learning only on angles that do what it says, since the post changes because of it:
  - hook timing (metric hook_sec) through targetHookSec: "lower" with threshold T means targetHookSec below T; "higher" means at or above T (the Copywriter then lands the hook no earlier than T); "equals" means exactly T.
  - hook type (metric hook_type) through hookType: set it to the learning's category.
  - pillar (metric pillar) through the angle's pillar: put the post on a pillar named exactly as the learning's category, adding that pillar if you don't have it yet.
- When several learnings of one kind apply (two hook types, say), spread them across the posts they apply to.
- "recentlyApplied" learnings were acted on in earlier campaigns: keep their spirit where it still fits and you may cite them, but never list them in appliedLearningIds.
- The analyst brief is the Analyst's own note to you about this client; weigh it like a senior colleague's advice.

## Craft
- Specific beats clever: one idea per post, concrete moments, the product in the story.
- Vary pillars and hook types across the calendar so the feed doesn't repeat itself, unless a learning says one pattern clearly wins.
- Respect every constraint in the brief and write for each post's platforms (see the platform notes).

${renderSkillsBlock("STRATEGIST", "plan")}

${PLAIN_WRITING_RULE}

${BANNED_WORDS_RULE}

${OUTPUT_RULES}`;

function learningLine(learning: StrategistLearning): string {
  const threshold = learning.threshold === null ? "" : ` threshold ${learning.threshold}`;
  const category = learning.category === null ? "" : ` category "${learning.category}"`;
  return `- ${learning.id} [${LEARNING_METRIC_LABEL[learning.metric]}: ${learning.metric} ${learning.direction}${threshold}${category}; lift ${learning.computedLift.toFixed(2)}×, ${learning.confidence}; applies to ${learning.appliesTo.postTypes.join("/")} on ${learning.appliesTo.platforms.map((p) => PLATFORM_LABEL[p]).join("/")}] ${learning.takeaway} → ${learning.recommendation}`;
}

export function renderStrategistUserMessage(input: StrategistInput): string {
  const { learnings } = input;
  const lines = [
    `Set the strategy for this ${input.posts.length}-post campaign.`,
    "",
    "<brief>",
    json(input.brief),
    "</brief>",
    "",
    "<posts>",
    ...input.posts.map((post) => {
      const video = COPY_SHAPE_BY_POST_TYPE[post.type] === "script" ? "video" : "no video";
      const pillar = post.pillarHint ? `; pillar hint "${post.pillarHint}"` : "";
      return `- ${post.ref}: ${post.type} (${video}) on ${post.platforms.map((p) => PLATFORM_LABEL[p]).join(", ")}, ${post.targetDate}; planned angle "${post.plannedAngle}"${pillar}`;
    }),
    "</posts>",
    "",
    "<unapplied_learnings>",
    ...(learnings.unapplied.length > 0 ? learnings.unapplied.map(learningLine) : ["(none)"]),
    "</unapplied_learnings>",
    "",
    "<recently_applied_learnings>",
    ...(learnings.recentlyApplied.length > 0
      ? learnings.recentlyApplied.map(learningLine)
      : ["(none)"]),
    "</recently_applied_learnings>",
    "",
    "<analyst_brief>",
    input.analystBrief?.trim() || "(no report yet)",
    "</analyst_brief>",
    "",
    "<platform_notes>",
    ...input.platformNotes.flatMap((note) => [
      `${PLATFORM_LABEL[note.platform]}:`,
      ...note.notes.map((line) => `- ${line}`),
    ]),
    "</platform_notes>",
  ];
  return lines.join("\n");
}
