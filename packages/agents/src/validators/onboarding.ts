import {
  validateOnboarding as validate,
  type Issue,
  type ManagerOnboardInput,
  type ManagerOnboardOutput,
} from "@enmo/shared";

/*
 * manager.onboard business rules (DESIGN §C): the shared validateOnboarding. Every value names a
 * source that was given, an empty field has none, lists are short and unique, at most five
 * questions and only about open fields, and no banned word appears outside the lists of words to
 * avoid.
 */
export function validateOnboarding(
  output: ManagerOnboardOutput,
  input: ManagerOnboardInput,
): Issue[] {
  return validate(output, input);
}
