import type { JobProcessor } from "../types";

/**
 * report.build: a Phase 2 stub (docs/PHASE_2_PLAN.md), registered by Step A and filled in by unit E.
 * Until then it does nothing, so a job queued early is simply dropped.
 */
export const reportBuildProcessor: JobProcessor = () =>
  Promise.resolve({ skipped: "not built yet" });
