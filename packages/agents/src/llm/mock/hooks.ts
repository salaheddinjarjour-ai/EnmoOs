import { COPY_LIMITS } from "@enmo/shared";

/*
 * Default hook timings for MockLlm. With no learning to act on, the Strategist (and a Copywriter
 * working without a strategy) spread their hooks across both sides of the 1.2s line
 * SyntheticMetrics rewards, so a first campaign produces the evidence the Analyst learns from.
 * The spread follows the post ref rather than a seed: consecutive refs cycle through it, and five
 * is coprime with the plan's 3- and 4-type rotations, so every post type gets fast and slow hooks.
 */

/** Two of every five hooks land before 1.2s. */
export const MOCK_HOOK_SPREAD = [1.6, 0.8, 2.0, 1.4, 1.0] as const;

/** The spread's timing for post `ref` ("p1" → 1.6s, "p2" → 0.8s, …). */
export function spreadHookSec(ref: string): number {
  const n = Number(/^p(\d+)$/.exec(ref)?.[1] ?? 1);
  const index = (Math.max(1, n) - 1) % MOCK_HOOK_SPREAD.length;
  return Math.min(COPY_LIMITS.hookMaxSec, MOCK_HOOK_SPREAD[index]!);
}
