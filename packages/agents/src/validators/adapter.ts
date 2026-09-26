import { validateAdapter, type AdapterInput, type AdapterOutput, type Issue } from "@enmo/shared";

/*
 * ADAPTER.adapt business rules (DESIGN §C): the shared validateAdapter, with the brand's banned
 * words, so the runner, the orchestrator and tests all hold a plan to the same rules.
 */
export function validateAdapterOutput(output: AdapterOutput, input: AdapterInput): Issue[] {
  return validateAdapter(input, output, input.brand.bannedWords);
}
