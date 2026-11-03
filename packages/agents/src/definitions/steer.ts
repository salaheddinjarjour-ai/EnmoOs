import { SteerInput, SteerOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  MANAGER_STEER_PROMPT_VERSION,
  MANAGER_STEER_SYSTEM_PROMPT,
  renderSteerUserMessage,
} from "../prompts/index";
import { validateSteer } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/** A message to the Manager during production: a short answer, and the posts it changes. */
export const managerSteer: AgentDefinition<SteerInput, SteerOutput> = {
  agent: "MANAGER",
  action: "steer",
  promptVersion: MANAGER_STEER_PROMPT_VERSION,
  effort: defaultEffort("MANAGER", "steer"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: SteerInput,
  output: SteerOutput,
  systemPrompt: MANAGER_STEER_SYSTEM_PROMPT,
  brandBlock: () => null,
  userMessage: renderSteerUserMessage,
  validate: validateSteer,
};
