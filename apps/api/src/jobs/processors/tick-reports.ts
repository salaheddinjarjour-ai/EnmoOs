import type { JobProcessor } from "../types";

/**
 * tick.reports: a Phase 2 stub (docs/PHASE_2_PLAN.md), registered by Step A and filled in by unit E.
 * Until then it does nothing, so a job queued early is simply dropped.
 */
export const tickReportsProcessor: JobProcessor = () =>
  Promise.resolve({ skipped: "not built yet" });
