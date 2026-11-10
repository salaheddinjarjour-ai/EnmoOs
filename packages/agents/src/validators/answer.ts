import {
  validateAnswer as validate,
  type AnswerInput,
  type AnswerOutput,
  type Issue,
} from "@enmo/shared";

/* manager.answer business rules: the shared validateAnswer. */
export function validateAnswer(output: AnswerOutput, input: AnswerInput): Issue[] {
  return validate(output, input);
}
