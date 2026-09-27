import { AdapterInput, AdapterOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  ADAPTER_PROMPT_VERSION,
  ADAPTER_SYSTEM_PROMPT,
  renderAdapterUserMessage,
  renderBrandBlock,
} from "../prompts/index";
import { validateAdapterOutput } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/**
 * Plans one post's platform variants from its 9:16 masters: per frame the master, the crop and
 * the overlay. sharp renders the plan (imaging/adapt in @enmo/providers).
 */
export const adapterAdapt: AgentDefinition<AdapterInput, AdapterOutput> = {
  agent: "ADAPTER",
  action: "adapt",
  promptVersion: ADAPTER_PROMPT_VERSION,
  effort: defaultEffort("ADAPTER", "adapt"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: AdapterInput,
  output: AdapterOutput,
  systemPrompt: ADAPTER_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderAdapterUserMessage,
  validate: validateAdapterOutput,
};
