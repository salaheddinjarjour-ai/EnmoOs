import { AnalystInput, AnalystOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  ANALYST_PROMPT_VERSION,
  ANALYST_SYSTEM_PROMPT,
  renderAnalystUserMessage,
  renderBannedWordsBlock,
} from "../prompts/index";
import { validateAnalystOutput } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/**
 * Reads one client's weekly feature table and writes the AnalystReport's summary, learnings and
 * strategist brief. The orchestrator recomputes each learning's lift from its evidence.
 */
export const analystWeekly: AgentDefinition<AnalystInput, AnalystOutput> = {
  agent: "ANALYST",
  action: "weekly",
  promptVersion: ANALYST_PROMPT_VERSION,
  effort: defaultEffort("ANALYST", "weekly"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: AnalystInput,
  output: AnalystOutput,
  systemPrompt: ANALYST_SYSTEM_PROMPT,
  // The numbers carry the analysis and the brand's voice matters to the Strategist, not here; its
  // banned words still bind, since the Analyst's notes reach the threads, the feed and the Strategist.
  brandBlock: (input) => renderBannedWordsBlock(input.client),
  userMessage: renderAnalystUserMessage,
  validate: validateAnalystOutput,
};
