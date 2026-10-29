import { TeachInput, TeachOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  MANAGER_TEACH_PROMPT_VERSION,
  MANAGER_TEACH_SYSTEM_PROMPT,
  renderTeachUserMessage,
} from "../prompts/index";
import { validateTeach } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/**
 * Teach the team (roadmap item 6): reads an upload against the notes the agents carry and
 * proposes, per agent, a rewritten note, a new one or nothing. No client, so no brand block.
 */
export const managerTeach: AgentDefinition<TeachInput, TeachOutput> = {
  agent: "MANAGER",
  action: "teach",
  promptVersion: MANAGER_TEACH_PROMPT_VERSION,
  effort: defaultEffort("MANAGER", "teach"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: TeachInput,
  output: TeachOutput,
  systemPrompt: MANAGER_TEACH_SYSTEM_PROMPT,
  brandBlock: () => null,
  userMessage: renderTeachUserMessage,
  validate: validateTeach,
};
