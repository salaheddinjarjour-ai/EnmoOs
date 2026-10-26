import { ClipsPickInput, ClipsPickOutput } from "@enmo/shared";
import type { AgentDefinition } from "../definition";
import {
  VISUAL_DIRECTOR_CLIPS_PROMPT_VERSION,
  VISUAL_DIRECTOR_CLIPS_SYSTEM_PROMPT,
  renderBannedWordsBlock,
  renderClipsUserMessage,
} from "../prompts/index";
import { validateClipsPick } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/**
 * Reads the transcript of an uploaded recording (numbered sentences with their times) and proposes
 * ranked clips of 15 to 60 seconds, each named by its first and last sentence. The pick job turns
 * the sentence numbers into times and drops anything outside the rules (resolveClipPicks).
 */
export const visualDirectorClips: AgentDefinition<ClipsPickInput, ClipsPickOutput> = {
  agent: "VISUAL_DIRECTOR",
  action: "clips",
  promptVersion: VISUAL_DIRECTOR_CLIPS_PROMPT_VERSION,
  // Choosing well from a long transcript is judgement, but the sentence numbers do the heavy lifting.
  effort: "medium",
  maxTokens: DEFAULT_MAX_TOKENS,
  input: ClipsPickInput,
  output: ClipsPickOutput,
  systemPrompt: VISUAL_DIRECTOR_CLIPS_SYSTEM_PROMPT,
  // Titles and hooks may reach a post, so the banned words bind; the voice is the speaker's own.
  brandBlock: (input) => renderBannedWordsBlock(input.client),
  userMessage: renderClipsUserMessage,
  validate: validateClipsPick,
};
