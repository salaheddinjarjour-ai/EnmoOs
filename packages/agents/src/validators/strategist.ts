import {
  validateStrategist,
  type Issue,
  type StrategistInput,
  type StrategistOutput,
} from "@enmo/shared";

/*
 * STRATEGIST.plan business rules (DESIGN §C): the shared validateStrategist, so the runner, the
 * orchestrator and tests hold a strategy to the same rules.
 */
export function validateStrategistOutput(
  output: StrategistOutput,
  input: StrategistInput,
): Issue[] {
  return validateStrategist(input, output);
}
