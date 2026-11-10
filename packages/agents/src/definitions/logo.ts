import { LogoInput, LogoOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  MANAGER_LOGO_PROMPT_VERSION,
  MANAGER_LOGO_SYSTEM_PROMPT,
  renderLogoUserMessage,
} from "../prompts/index";
import { validateLogo } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/** Logo ideas: three different concept marks for a business, as image prompts. */
export const managerLogo: AgentDefinition<LogoInput, LogoOutput> = {
  agent: "MANAGER",
  action: "logo",
  promptVersion: MANAGER_LOGO_PROMPT_VERSION,
  effort: defaultEffort("MANAGER", "logo"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: LogoInput,
  output: LogoOutput,
  systemPrompt: MANAGER_LOGO_SYSTEM_PROMPT,
  brandBlock: () => null,
  userMessage: renderLogoUserMessage,
  validate: validateLogo,
};
