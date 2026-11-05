import { AnswerInput, AnswerOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  MANAGER_ANSWER_PROMPT_VERSION,
  MANAGER_ANSWER_SYSTEM_PROMPT,
  renderAnswerUserMessage,
  renderBrandBlock,
} from "../prompts/index";
import { validateAnswer } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/** A question about a client, answered from its profile, with the parts the answer rests on. */
export const managerAnswer: AgentDefinition<AnswerInput, AnswerOutput> = {
  agent: "MANAGER",
  action: "answer",
  promptVersion: MANAGER_ANSWER_PROMPT_VERSION,
  effort: defaultEffort("MANAGER", "answer"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: AnswerInput,
  output: AnswerOutput,
  systemPrompt: MANAGER_ANSWER_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderAnswerUserMessage,
  validate: validateAnswer,
};
