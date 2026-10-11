import { z } from "zod";
import { compileBannedWords } from "../banned-words";
import { Id, IsoDate } from "../dto/common";
import { ReportNumbers } from "../dto/results";
import type { Issue } from "./issues";

/*
 * ANALYST.report contract (Phase 2, unit E). The written summary at the top of a client report:
 * the Analyst reads the numbers of one client's period (the same ReportData the client will see)
 * and writes a few plain paragraphs for the client's own team, not for ours. A person edits it
 * before the report goes out. Output follows the structured-output rules in ./common.ts.
 */

export const REPORT_LIMITS = {
  /** What the prompt asks for; a person may write more. */
  summaryMaxChars: 1500,
} as const;

/* ─── Input ─────────────────────────────────────────────────────────────────────────────────── */

export const ReportClient = z.object({
  id: Id,
  name: z.string(),
  timezone: z.string(),
  /** Never used in the summary: the client reads it. */
  bannedWords: z.array(z.string()),
});
export type ReportClient = z.infer<typeof ReportClient>;

export const ReportInput = ReportNumbers.extend({
  client: ReportClient,
  periodStart: IsoDate,
  periodEnd: IsoDate,
});
export type ReportInput = z.infer<typeof ReportInput>;

/* ─── Output ────────────────────────────────────────────────────────────────────────────────── */

export const ReportOutput = z.object({
  /** Plain paragraphs separated by a blank line; no Markdown. */
  summary: z.string().min(1),
});
export type ReportOutput = z.infer<typeof ReportOutput>;

/* ─── Validation ────────────────────────────────────────────────────────────────────────────── */

/**
 * ANALYST.report business rules; [] when the summary can be stored. It stays within
 * REPORT_LIMITS.summaryMaxChars and uses none of the client's banned words.
 */
export function validateReport(input: ReportInput, output: ReportOutput): Issue[] {
  const issues: Issue[] = [];
  if (output.summary.length > REPORT_LIMITS.summaryMaxChars) {
    issues.push({
      path: "summary",
      message: `Is ${output.summary.length} characters; keep it under ${REPORT_LIMITS.summaryMaxChars}.`,
    });
  }
  for (const hit of compileBannedWords(input.client.bannedWords).find(output.summary)) {
    const as = hit.match.toLowerCase() === hit.term.toLowerCase() ? "" : ` (as "${hit.match}")`;
    issues.push({
      path: "summary",
      message: `Uses the banned word "${hit.term}"${as}. Rewrite without it.`,
    });
  }
  return issues;
}
