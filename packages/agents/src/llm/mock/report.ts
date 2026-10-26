import { PLATFORM_LABEL, type ReportInput, type ReportOutput } from "@enmo/shared";
import { joinList } from "./text";

/*
 * analyst.report for MockLlm: a plain, honest summary written from the numbers alone (no model,
 * deterministic), so tests and the local demo see a real-looking report. Every figure it quotes
 * is one in the input.
 */

const count = (value: number) => value.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
const times = (value: number) => `${value.toFixed(1)} times`;

/** The Analyst's summary for a client's period. */
export function mockReport(input: ReportInput): ReportOutput {
  const { totals, byPlatform, topPosts } = input;
  const platforms = joinList(byPlatform.map((row) => PLATFORM_LABEL[row.platform]));
  const paragraphs: string[] = [
    totals.posts === 0
      ? `${input.client.name} had no posts published between ${input.periodStart} and ${input.periodEnd}.`
      : `${input.client.name} published ${plural(totals.posts, "post")} between ${input.periodStart} and ${input.periodEnd}, counted as ${plural(totals.variants, "platform post")} across ${platforms}.`,
  ];

  if (totals.measured > 0) {
    const usual =
      totals.vsBaseline === null
        ? ""
        : totals.vsBaseline > 1.1
          ? ` That is ${times(totals.vsBaseline)} the account's usual rate.`
          : totals.vsBaseline < 0.9
            ? ` That is ${times(totals.vsBaseline)} the account's usual rate, below what we normally see.`
            : " That is in line with the account's usual rate.";
    const rate =
      totals.engagementRate === null
        ? ""
        : ` The average engagement rate was ${(totals.engagementRate * 100).toFixed(1)}%.`;
    paragraphs.push(
      `Together they drew ${plural(totals.views, "view")}, reached ${plural(totals.reach, "account")} and earned ${plural(totals.engagements, "like, comment, share and save", "likes, comments, shares and saves")}.${rate}${usual}`,
    );

    const ranked = byPlatform
      .filter((row) => row.vsBaseline !== null)
      .sort((a, b) => (b.vsBaseline ?? 0) - (a.vsBaseline ?? 0));
    const best = ranked[0];
    const top = topPosts[0];
    const standouts = [
      best && ranked.length > 1
        ? `${PLATFORM_LABEL[best.platform]} did best, at ${times(best.vsBaseline ?? 0)} its usual rate.`
        : null,
      top && top.vsBaseline !== null
        ? `The strongest post was "${top.title}" on ${PLATFORM_LABEL[top.platform]}, at ${times(top.vsBaseline)} the usual rate.`
        : null,
    ].filter((part): part is string => part !== null);
    if (standouts.length > 0) paragraphs.push(standouts.join(" "));
  }

  if (totals.measured < totals.variants) {
    const waiting = totals.variants - totals.measured;
    paragraphs.push(
      `Results for ${plural(waiting, "platform post")} ${waiting === 1 ? "is" : "are"} still coming in and ${waiting === 1 ? "is" : "are"} not counted above.`,
    );
  }
  return { summary: paragraphs.join("\n\n") };
}

/** What MockLlm "thought" while writing it, for the activity drawer. */
export function narrateReport(input: ReportInput, output: object): string {
  const summary = (output as Partial<ReportOutput>).summary ?? "";
  return [
    `Writing the report summary for ${input.client.name}, ${input.periodStart} to ${input.periodEnd}.`,
    `${plural(input.totals.posts, "post")} went out and ${plural(input.totals.measured, "platform post")} ${input.totals.measured === 1 ? "has" : "have"} numbers. I will only use figures the page shows.`,
    summary ? `${plural(summary.split(/\n\n/).length, "paragraph")} drafted.` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
