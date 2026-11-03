import { runSteer, runSteerApply } from "../../orchestrator/steer";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/** manager.steer: a message to the Manager during production (orchestrator/steer.ts). */
export const managerSteerProcessor: JobProcessor = async (job, deps) => {
  await runSteer(deps, parseJobData(JOB.managerSteer, job.data), runAttempt(job));
};

/** manager.steerApply: a change waiting for its post's draft (orchestrator/steer.ts). */
export const managerSteerApplyProcessor: JobProcessor = async (job, deps) => {
  await runSteerApply(deps, parseJobData(JOB.managerSteerApply, job.data));
};
