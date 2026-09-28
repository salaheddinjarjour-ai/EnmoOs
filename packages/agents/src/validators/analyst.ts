import { validateAnalyst, type AnalystInput, type AnalystOutput, type Issue } from "@enmo/shared";

/*
 * ANALYST.weekly business rules (DESIGN §C): the shared validateAnalyst. The lift itself is not
 * checked here: the orchestrator recomputes it from the evidence (computeLift) and stores both.
 */
export function validateAnalystOutput(output: AnalystOutput, input: AnalystInput): Issue[] {
  return validateAnalyst(input, output);
}
