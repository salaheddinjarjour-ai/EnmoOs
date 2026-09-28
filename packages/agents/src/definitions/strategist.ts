import { StrategistInput, StrategistOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  STRATEGIST_PROMPT_VERSION,
  STRATEGIST_SYSTEM_PROMPT,
  renderBrandBlock,
  renderStrategistUserMessage,
} from "../prompts/index";
import { validateStrategistOutput } from "../validators/index";
import { PLAN_MAX_TOKENS } from "./manager";

/**
 * Sets a campaign's pillars and each post's angle, hook and hook timing before any Copywriter
 * runs, acting on the client's unapplied learnings (the orchestrator marks the ones it lists in
 * appliedLearningIds as applied). One call covers every post, hence the plan-sized budget.
 */
export const strategistPlan: AgentDefinition<StrategistInput, StrategistOutput> = {
  agent: "STRATEGIST",
  action: "plan",
  promptVersion: STRATEGIST_PROMPT_VERSION,
  effort: defaultEffort("STRATEGIST", "plan"),
  maxTokens: PLAN_MAX_TOKENS,
  input: StrategistInput,
  output: StrategistOutput,
  systemPrompt: STRATEGIST_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderStrategistUserMessage,
  validate: validateStrategistOutput,
};
