import type { JobProcessor } from "../types";

/**
 * clip.render: a Phase 2 stub (docs/PHASE_2_PLAN.md), registered by Step A and filled in by unit G.
 * Until then it does nothing, so a job queued early is simply dropped.
 */
export const clipRenderProcessor: JobProcessor = () =>
  Promise.resolve({ skipped: "not built yet" });
