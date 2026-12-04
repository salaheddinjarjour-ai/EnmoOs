import {
  validateImprove as validateImproved,
  validateRead as validateReading,
  type ImproveInput,
  type ImproveOutput,
  type Issue,
  type ReadInput,
  type ReadOutput,
} from "@enmo/shared";

/* manager.read and manager.improve business rules: the shared validators. */
export function validateRead(output: ReadOutput, input: ReadInput): Issue[] {
  return validateReading(output, input);
}

export function validateImprove(output: ImproveOutput, _input: ImproveInput): Issue[] {
  return validateImproved(output);
}
