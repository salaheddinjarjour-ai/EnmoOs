import type { JobProcessor } from "../types";

/**
 * upload.transcribe: a Phase 2 stub (docs/PHASE_2_PLAN.md), registered by Step A and filled in by unit B.
 * Until then it does nothing, so a job queued early is simply dropped.
 */
export const uploadTranscribeProcessor: JobProcessor = () =>
  Promise.resolve({ skipped: "not built yet" });
