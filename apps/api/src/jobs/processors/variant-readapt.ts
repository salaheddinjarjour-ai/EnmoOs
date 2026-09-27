import { reAdaptForPost } from "../../orchestrator/variants";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * variant.readapt (agents queue): a post outside any plan whose frames are out of step with it (a
 * Vault take replaced a master, a copy edit changed their words). Parses VariantReAdaptJob; the
 * Adapter plans the variants again from what the post shows now, the changed frames are cut as
 * their next version, and the post's approval round opens once they can all publish.
 */
export const variantReAdaptProcessor: JobProcessor = async (job, deps) => {
  const data = parseJobData(JOB.variantReAdapt, job.data);
  await reAdaptForPost(deps, data, runAttempt(job));
};
