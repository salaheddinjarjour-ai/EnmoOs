import {
  PLATFORM_LABEL,
  REPORT_LIMITS,
  REPORT_TOP_POSTS,
  type ReportInput,
  type ResultsFigures,
} from "@enmo/shared";
import { BANNED_WORDS_RULE, ENMO_PREAMBLE, OUTPUT_RULES, PLAIN_WRITING_RULE } from "./shared";
import { renderSkillsBlock, skillsFingerprint } from "./skills";

/*
 * ANALYST.report prompt (Phase 2, unit E). The summary at the top of a client's report, read by the
 * client's own team beside the numbers. The agent only sees the numbers the page will show: no
 * costs, no other client, nothing about how the work was done.
 */

/** Bump whenever the system prompt or the user-turn template changes. */
export const REPORT_PROMPT_VERSION = `analyst.report.v2${skillsFingerprint("ANALYST", "report")}`;

export const REPORT_SYSTEM_PROMPT = `${ENMO_PREAMBLE}

You are the Analyst, writing the summary at the top of a client's report. The client's own team reads it with the numbers beside it, so write for them: what went out, how it did, what stood out.

# Your input
The period (whole days in the client's time zone), then the numbers of every post published in it. A post on one platform is one variant. Engagement rate is engagements (likes, comments, shares, saves) per account reached. "vs baseline" is a variant's rate divided by the account's usual rate: 1.0 is an ordinary post, 2.0 is twice the usual. Totals, per-platform and per-type rows and the top posts follow. A figure shown as "-" has no value yet.

# Your task
- summary: two to four short paragraphs, separated by a blank line, under ${REPORT_LIMITS.summaryMaxChars} characters. Say how many posts went out and where, how they did overall against the account's usual rate, which platform or post type did best, and the one or two posts that stood out (their title is in the table; the top ${REPORT_TOP_POSTS} are listed). If one thing in the numbers is worth doing next, say it in one plain sentence.

## Rules
- Use only the numbers given. Round them the way a person would say them ("about 12,400 views", "1.8 times the usual rate"). Never invent a figure, a cause, a comparison with other accounts or an industry average.
- If some variants are not measured yet, say their results are still coming in; don't guess them.
- If nothing stood out, say the period was steady. Don't make a story out of small differences.
- Write about the client's account in the third person or "your account", whichever reads naturally, and keep one choice throughout.
- Never mention costs, budgets, our tools, agents, prompts or how this report was made.

${renderSkillsBlock("ANALYST", "report")}

${PLAIN_WRITING_RULE}

${BANNED_WORDS_RULE}

${OUTPUT_RULES}`;

function fixed(value: number | null, digits: number): string {
  return value === null ? "-" : value.toFixed(digits);
}

function percent(value: number | null): string {
  return value === null ? "-" : `${(value * 100).toFixed(2)}%`;
}

function figures(label: string, row: ResultsFigures): string {
  return [
    label,
    row.variants,
    row.measured,
    row.views,
    row.reach,
    row.engagements,
    percent(row.engagementRate),
    fixed(row.vsBaseline, 2),
  ].join(" | ");
}

const FIGURES_HEADER =
  "group | variants | measured | views | reach | engagements | engagementRate | vsBaseline";

export function renderReportUserMessage(input: ReportInput): string {
  const { totals } = input;
  const lines = [
    `Client: ${input.client.name}. Period: ${input.periodStart} to ${input.periodEnd} (time zone ${input.timezone}).`,
    `${totals.posts} posts published, ${totals.variants} variants, ${totals.measured} measured.`,
    "",
    "<totals>",
    FIGURES_HEADER,
    figures("all", totals),
    "</totals>",
    "",
    "<by_platform>",
    FIGURES_HEADER,
    ...input.byPlatform.map((row) =>
      figures(`${PLATFORM_LABEL[row.platform]} (usual rate ${percent(row.baselineRate)})`, row),
    ),
    "</by_platform>",
    "",
    "<by_type>",
    FIGURES_HEADER,
    ...input.byType.map((row) => figures(row.type, row)),
    "</by_type>",
    "",
    "<top_posts>",
    "title | type | platform | published | views | reach | engagements | engagementRate | vsBaseline",
    ...(input.topPosts.length > 0
      ? input.topPosts.map((post) =>
          [
            post.title,
            post.type,
            PLATFORM_LABEL[post.platform],
            post.publishedAt.slice(0, 10),
            post.views ?? "-",
            post.reach ?? "-",
            post.engagements ?? "-",
            percent(post.engagementRate),
            fixed(post.vsBaseline, 2),
          ].join(" | "),
        )
      : ["(none)"]),
    "</top_posts>",
  ];
  return lines.join("\n");
}
