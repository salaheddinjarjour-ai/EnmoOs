import {
  validateTeach as validate,
  type Issue,
  type TeachInput,
  type TeachOutput,
} from "@enmo/shared";

/*
 * manager.teach business rules (DESIGN §C): the shared validateTeach. Updates name notes the agent
 * really carries, adds don't repeat a title, bodies are bullets in the house voice, material about
 * a client proposes nothing for the agents, and no note touches the modest-visuals rule.
 */
export function validateTeach(output: TeachOutput, input: TeachInput): Issue[] {
  return validate(output, input);
}
