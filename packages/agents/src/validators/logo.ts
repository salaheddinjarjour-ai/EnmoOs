import {
  validateLogo as validate,
  type Issue,
  type LogoInput,
  type LogoOutput,
} from "@enmo/shared";

/* manager.logo business rules: the shared validateLogo. */
export function validateLogo(output: LogoOutput, input: LogoInput): Issue[] {
  return validate(output, input);
}
