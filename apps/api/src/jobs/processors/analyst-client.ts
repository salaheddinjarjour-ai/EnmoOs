import { runAnalyst } from "../../learning/analyst";
import { JOB, parseJobData } from "../queues";
import { runAttempt, type JobProcessor } from "../types";

/**
 * analyst.client (agents queue, DESIGN §F "Weekly Analyst"). Parses AnalystClientJob; for one
 * client and week: overdue metrics, fresh baselines and scores, the feature table, ANALYST.weekly,
 * lifts recomputed from the evidence, the AnalystReport with its LearningLogs, learning.created
 * (learning/analyst.ts).
 */
export const analystClientProcessor: JobProcessor = (job, deps) =>
  runAnalyst(deps, parseJobData(JOB.analystClient, job.data), runAttempt(job));
