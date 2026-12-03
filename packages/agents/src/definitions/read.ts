import { ImproveInput, ImproveOutput, ReadInput, ReadOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  MANAGER_IMPROVE_PROMPT_VERSION,
  MANAGER_IMPROVE_SYSTEM_PROMPT,
  MANAGER_READ_PROMPT_VERSION,
  MANAGER_READ_SYSTEM_PROMPT,
  renderBrandBlock,
  renderImproveUserMessage,
  renderReadUserMessage,
} from "../prompts/index";
import { validateImprove, validateRead } from "../validators/index";

/** Both answer while a person waits: a short reply, and little room to think. */
const SHORT_REPLY_TOKENS = 3_000;

/** What a message in a client's conversation asks for, and the picture it describes. */
export const managerRead: AgentDefinition<ReadInput, ReadOutput> = {
  agent: "MANAGER",
  action: "read",
  promptVersion: MANAGER_READ_PROMPT_VERSION,
  effort: defaultEffort("MANAGER", "read"),
  maxTokens: SHORT_REPLY_TOKENS,
  input: ReadInput,
  output: ReadOutput,
  systemPrompt: MANAGER_READ_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderReadUserMessage,
  validate: validateRead,
};

/** A rough note as a clear request, for its writer to read before sending. */
export const managerImprove: AgentDefinition<ImproveInput, ImproveOutput> = {
  agent: "MANAGER",
  action: "improve",
  promptVersion: MANAGER_IMPROVE_PROMPT_VERSION,
  effort: defaultEffort("MANAGER", "improve"),
  maxTokens: SHORT_REPLY_TOKENS,
  input: ImproveInput,
  output: ImproveOutput,
  systemPrompt: MANAGER_IMPROVE_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderImproveUserMessage,
  validate: validateImprove,
};
