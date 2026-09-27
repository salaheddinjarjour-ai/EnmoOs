import { renderAdaptFrame } from "../../orchestrator/variants";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * adapt.render (media queue, DESIGN §D/§F). Parses AdaptRenderJob and renders that frame of the
 * variant with sharp (orchestrator/variants.ts renderAdaptFrame): the master cropped around the
 * Adapter's focus and zoom, resized to the variant's native size, the overlay set in the brand's
 * fonts over its scrim, stored as a JPEG; the frame goes READY and the adapt task is told.
 */
export const adaptRenderProcessor: JobProcessor = async (job, deps) => {
  await renderAdaptFrame(deps, parseJobData(JOB.adaptRender, job.data), runAttempt(job));
};
