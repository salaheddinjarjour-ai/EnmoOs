import { MediaPlanInput, MediaPlanOutput, validateMediaPlan } from "@enmo/shared";
import type { AgentDefinition } from "../definition";
import {
  MEDIA_BUYER_PROMPT_VERSION,
  MEDIA_BUYER_SYSTEM_PROMPT,
  renderMediaBuyerUserMessage,
} from "../prompts/media-buyer";
import { renderBrandBlock } from "../prompts/shared";
import { PLAN_MAX_TOKENS } from "./manager";

/**
 * Drafts a campaign's advisory media plan: the budget split, audiences, placements, flights,
 * KPIs, boosted posts, tests and ad copy. Code checks the sums and dates (validateMediaPlan); a
 * manager approves it and a person applies it by hand. It never writes to an ad platform.
 */
export const mediaBuyerPlan: AgentDefinition<MediaPlanInput, MediaPlanOutput> = {
  agent: "MEDIA_BUYER",
  action: "plan",
  promptVersion: MEDIA_BUYER_PROMPT_VERSION,
  // Arithmetic and trade-offs across platforms, but one call per request: medium is enough.
  effort: "medium",
  // A plan with copy for every boosted post is as long as a content plan.
  maxTokens: PLAN_MAX_TOKENS,
  input: MediaPlanInput,
  output: MediaPlanOutput,
  systemPrompt: MEDIA_BUYER_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderMediaBuyerUserMessage,
  validate: (output, input) => validateMediaPlan(input, output),
};
