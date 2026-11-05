import { ManagerOnboardInput, ManagerOnboardOutput } from "@enmo/shared";
import type { AgentDefinition } from "../definition";
import { renderBrandBlock } from "../prompts/index";
import {
  MANAGER_ONBOARD_PROMPT_VERSION,
  MANAGER_ONBOARD_SYSTEM_PROMPT,
  renderOnboardUserMessage,
} from "../prompts/manager-onboard";
import { validateOnboarding } from "../validators/onboarding";
import { DEFAULT_MAX_TOKENS } from "./manager";

/**
 * Proposes a new client's profile from its website and shelf files, each field with its source,
 * and the questions the material leaves open (roadmap item 2). Pictures ride beside the input as
 * image blocks (runAgent `images`), so the input snapshot stays the text.
 */
export const managerOnboard: AgentDefinition<ManagerOnboardInput, ManagerOnboardOutput> = {
  agent: "MANAGER",
  action: "onboard",
  promptVersion: MANAGER_ONBOARD_PROMPT_VERSION,
  // Reading a deck, a guideline and a transcript into one profile takes more thought than the
  // website-only profile; the same effort as the intake.
  effort: "medium",
  maxTokens: DEFAULT_MAX_TOKENS,
  input: ManagerOnboardInput,
  output: ManagerOnboardOutput,
  systemPrompt: MANAGER_ONBOARD_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderOnboardUserMessage,
  validate: validateOnboarding,
};
