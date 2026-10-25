import { ReportInput, ReportOutput, validateReport } from "@enmo/shared";
import type { AgentDefinition } from "../definition";
import {
  REPORT_PROMPT_VERSION,
  REPORT_SYSTEM_PROMPT,
  renderReportUserMessage,
} from "../prompts/analyst-report";
import { renderBannedWordsBlock } from "../prompts/shared";
import { DEFAULT_MAX_TOKENS } from "./manager";

/**
 * Reads one client's numbers for a period and writes the summary of its report. A person edits it
 * before the client sees it.
 */
export const analystReport: AgentDefinition<ReportInput, ReportOutput> = {
  agent: "ANALYST",
  action: "report",
  promptVersion: REPORT_PROMPT_VERSION,
  // A few paragraphs from numbers already computed: nothing here needs the weekly analysis's depth.
  effort: "low",
  maxTokens: DEFAULT_MAX_TOKENS,
  input: ReportInput,
  output: ReportOutput,
  systemPrompt: REPORT_SYSTEM_PROMPT,
  // The client reads what it writes: its banned words bind, its voice is the team's to add.
  brandBlock: (input) => renderBannedWordsBlock(input.client),
  userMessage: renderReportUserMessage,
  validate: (output, input) => validateReport(input, output),
};
