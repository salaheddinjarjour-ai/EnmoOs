import {
  validateProfile as validate,
  type Issue,
  type ManagerProfileInput,
  type ManagerProfileOutput,
} from "@enmo/shared";

/*
 * manager.profile business rules (DESIGN §C): the shared validateProfile. Colours and fonts must be
 * ones the site uses, nothing is empty or over its limit, and no banned word appears.
 */
export function validateProfile(output: ManagerProfileOutput, input: ManagerProfileInput): Issue[] {
  return validate(output, input);
}
