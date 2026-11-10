import { runManagerAnswer } from "../../orchestrator/answer";
import { runImageRender } from "../../orchestrator/quick-image";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/** image.render: one picture asked for in a conversation: submit, poll, store. */
export const imageRenderProcessor: JobProcessor = async (job, deps) => {
  await runImageRender(deps, parseJobData(JOB.imageRender, job.data), runAttempt(job));
};

/** manager.answer: the Manager answers a question asked in a quick conversation. */
export const managerAnswerProcessor: JobProcessor = async (job, deps) => {
  await runManagerAnswer(deps, parseJobData(JOB.managerAnswer, job.data), runAttempt(job));
};
