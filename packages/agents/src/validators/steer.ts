import {
  validateSteer as validate,
  type Issue,
  type SteerInput,
  type SteerOutput,
} from "@enmo/shared";

/* manager.steer business rules: the shared validateSteer. */
export function validateSteer(output: SteerOutput, input: SteerInput): Issue[] {
  return validate(output, input);
}
