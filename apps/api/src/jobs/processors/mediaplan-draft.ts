import { draftMediaPlan } from "../../services/media-plan-draft";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * mediaplan.draft (agents queue, Phase 2 unit H). Parses MediaPlanDraftJob; for that plan version:
 * MEDIA_BUYER.plan writes the plan, code checks it, and it is stored as PROPOSED, or the version
 * is marked FAILED (services/media-plan-draft.ts). Advisory only: nothing is sent to an ad platform.
 */
export const mediaPlanDraftProcessor: JobProcessor = (job, deps) =>
  draftMediaPlan(deps, parseJobData(JOB.mediaPlanDraft, job.data).mediaPlanId, runAttempt(job));
