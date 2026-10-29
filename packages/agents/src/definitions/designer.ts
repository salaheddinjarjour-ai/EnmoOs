import { DesignInput, DesignOutput, DesignReviewInput, DesignReviewOutput } from "@enmo/shared";
import { defaultEffort, type AgentDefinition } from "../definition";
import {
  VISUAL_DIRECTOR_DESIGN_PROMPT_VERSION,
  VISUAL_DIRECTOR_DESIGN_REVIEW_PROMPT_VERSION,
  VISUAL_DIRECTOR_DESIGN_REVIEW_SYSTEM_PROMPT,
  VISUAL_DIRECTOR_DESIGN_SYSTEM_PROMPT,
  renderBrandBlock,
  renderDesignReviewUserMessage,
  renderDesignUserMessage,
} from "../prompts/index";
import { validateDesign, validateDesignReview } from "../validators/index";
import { DEFAULT_MAX_TOKENS } from "./manager";

/*
 * The Designer (ADR-0005): the Visual Director's two actions once a reel's takes are accepted.
 * `design` composes the reel's motion as a CompositionSpec; `designReview` judges the rendered
 * design on a contact sheet of its frames.
 */

/** Composes a reel's motion (caption cards, cuts, music, end card) from its copy and takes. */
export const visualDirectorDesign: AgentDefinition<DesignInput, DesignOutput> = {
  agent: "VISUAL_DIRECTOR",
  action: "design",
  promptVersion: VISUAL_DIRECTOR_DESIGN_PROMPT_VERSION,
  effort: defaultEffort("VISUAL_DIRECTOR", "design"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: DesignInput,
  output: DesignOutput,
  systemPrompt: VISUAL_DIRECTOR_DESIGN_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderDesignUserMessage,
  validate: validateDesign,
};

/**
 * Looks at a contact sheet of the designed reel and accepts it or asks for another composition.
 * Run it with `runAgent(visualDirectorDesignReview, input, { ...hooks, images: [sheet] })`: the
 * sheet travels as an image block beside the input.
 */
export const visualDirectorDesignReview: AgentDefinition<DesignReviewInput, DesignReviewOutput> = {
  agent: "VISUAL_DIRECTOR",
  action: "designReview",
  promptVersion: VISUAL_DIRECTOR_DESIGN_REVIEW_PROMPT_VERSION,
  effort: defaultEffort("VISUAL_DIRECTOR", "designReview"),
  maxTokens: DEFAULT_MAX_TOKENS,
  input: DesignReviewInput,
  output: DesignReviewOutput,
  systemPrompt: VISUAL_DIRECTOR_DESIGN_REVIEW_SYSTEM_PROMPT,
  brandBlock: (input) => renderBrandBlock(input.brand),
  userMessage: renderDesignReviewUserMessage,
  validate: validateDesignReview,
};
