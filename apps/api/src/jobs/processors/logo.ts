import { runLogoMake, runLogoRender } from "../../orchestrator/logo";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/** logo.make: the Manager writes three ideas, and each goes to the media queue. */
export const logoMakeProcessor: JobProcessor = async (job, deps) => {
  await runLogoMake(deps, parseJobData(JOB.logoMake, job.data), runAttempt(job));
};

/** logo.render: one idea at the image provider: submit, poll, store. */
export const logoRenderProcessor: JobProcessor = async (job, deps) => {
  await runLogoRender(deps, parseJobData(JOB.logoRender, job.data), runAttempt(job));
};
