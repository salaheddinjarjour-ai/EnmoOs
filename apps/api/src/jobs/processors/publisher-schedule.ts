import { schedulePost } from "../../publishing/schedule";
import { awaitingClientApproval } from "../../services/client-reviews";
import { JOB, parseJobData } from "../queues";
import type { JobProcessor } from "../types";

/**
 * publisher.schedule (agents queue, DESIGN §C "Publisher", §F "Slot optimizer"). Parses
 * PublisherScheduleJob; does nothing unless the post is still APPROVED on that round. Creates a
 * PostVariant per platform that takes the post type, scores slot candidates for each (the
 * optimizer's top SLOT_RULES.candidates in the client's time zone), asks the Publisher to pick one
 * per variant (falling back to the top candidate with slotSource "optimizer" once its retries run
 * out), creates one SCHEDULED PublishJob per variant (dryRun forecast now) and moves the post to
 * SCHEDULED. Idempotent: variants that already have a job keep it (publishing/schedule.ts).
 *
 * A client that requires its own approval (Client.requireClientApproval) holds the post first: the
 * job ends without scheduling, and the client's approval of the same version queues it again
 * (services/client-reviews.ts), so the two approvals can come in either order.
 */
export const publisherScheduleProcessor: JobProcessor = async (job, deps) => {
  const data = parseJobData(JOB.publisherSchedule, job.data);
  if (await awaitingClientApproval(deps, data.postId)) {
    deps.logger.info({ postId: data.postId }, "publisher.schedule held for the client's approval");
    return;
  }
  return schedulePost(deps, data);
};
