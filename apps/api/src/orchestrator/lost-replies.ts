import { AUDIT_ACTIONS, VerbatimText } from "@enmo/shared";
import type { Deps } from "../deps";
import { JOB, jobIds, type ManagerIntakeJob, type ManagerPlanJob } from "../jobs/queues";
import { DAY_MS, MINUTE_MS } from "../lib/clock";
import { recordSystemEvent } from "../services/health/system-events";
import {
  INTAKE_UNAVAILABLE_REPLY,
  PLAN_UNAVAILABLE_REPLY,
  reportJobFailure,
} from "./agent-failure";
import { enqueuePlanDraft } from "./plan";

/*
 * A Manager reply that was lost (audit C1). While a brief or a plan waits on the Manager the
 * campaign's chat shows it thinking, with the message box closed, until the Manager writes
 * something. If the job that would write it dies outside its own handler (the server restarted
 * mid-call, Redis lost it), nothing ever does: the processors report their own failures, but a
 * job that is simply gone reports nothing. The sweeper covered tasks, renders and pictures, not
 * this.
 *
 * Each sweep: a campaign in briefing or planning whose chat ends on a turn the Manager owes an
 * answer to, older than LOST_REPLY_AFTER_MS, with no manager job waiting, delayed or running for
 * it, AND with proof that a job for it was lost, has that job queued again, once. Lost a second
 * time, the Manager says so in the chat (the same words as when a job runs out of retries), which
 * opens the message box and stands as an alert.
 *
 * What the Manager owes follows what the API queues for a message, no more:
 *   - while the brief is open, every team message gets an intake;
 *   - a locked brief with nothing after it gets its first plan;
 *   - a team message when no plan is on the table (the last attempt produced none) is what to
 *     adjust, and gets the next plan version;
 *   - a team message while a plan IS on the table is conversation (services/campaigns.ts queues
 *     nothing for it) unless it was sent as a change to that plan.
 *
 * Proof that a job was lost, without which nothing is queued. A chat that merely looks unanswered
 * is not proof: rows written outside the API (an import, a seed) look exactly like that, and
 * answering them would spend on work nobody asked for.
 *   - the job the API queued for that message is on record in BullMQ as failed (a job that died
 *     with its worker ends there, and failed jobs are kept for days); or
 *   - Redis lost its keys after the message was written: the scheduler keeper noticed the timed
 *     jobs gone and put them back (a schedulers.restored event newer than the message); or
 *   - for a change to a plan, the record requestPlanChanges leaves (a plan.request_changes audit
 *     row naming the message). That record is also what tells a change from conversation.
 *
 * Left alone: a chat that ends on the Manager's own words (its question, a plan, a note that it
 * could not finish, the budget notice), and a turn older than LOST_REPLY_MAX_AGE_MS, which is a
 * brief nobody came back to, not one worth spending on now.
 *
 * Known limits: a Redis that is emptied and whose server restarts before the keeper's next check
 * leaves no proof, so a brief or first plan lost in it is not picked up. And when a second
 * message arrives while a plan is still being drafted, and that draft is then lost, the plan is
 * drafted again from the second message.
 */

/** Longer than the gap between a message being stored and its job being queued. */
export const LOST_REPLY_AFTER_MS = 3 * MINUTE_MS;
export const LOST_REPLY_MAX_AGE_MS = DAY_MS;

/** Job states in which a manager job will still run (or is running). */
const LIVE_JOB_STATES = [
  "active",
  "waiting",
  "delayed",
  "prioritized",
  "waiting-children",
] as const;

interface Owed {
  /** The id the API queued this turn's job under. */
  originalJobId: string;
}

export type OwedJob =
  | ({ action: "intake"; data: ManagerIntakeJob } & Owed)
  | ({
      action: "plan";
      data: ManagerPlanJob;
      /**
       * True when a plan is on the table: the message is then owed a plan only if it was sent as
       * a change to that plan (it has a plan.request_changes record).
       */
      onlyIfChangeRequest: boolean;
    } & Owed);

interface OpenCampaign {
  id: string;
  status: string;
  briefLockedAt: Date | null;
  /** Every plan version of the campaign, newest first. */
  graphs: readonly { id: string; version: number; status: string }[];
}

interface LastMessage {
  id: string;
  role: string;
  kind: string;
  content: string;
}

/** The job the chat's last message is still owed, if any. */
export function owedManagerJob(campaign: OpenCampaign, last: LastMessage): OwedJob | null {
  if (campaign.status === "BRIEFING" && campaign.briefLockedAt === null) {
    if (last.role !== "USER") return null;
    const data = { campaignId: campaign.id, messageId: last.id };
    return { action: "intake", data, originalJobId: jobIds.managerIntake(data) };
  }
  if (campaign.status !== "PLANNING" || campaign.briefLockedAt === null) return null;
  const latest = campaign.graphs[0] ?? null;
  // The brief is locked and nothing followed it: the first plan.
  if (last.role === "AGENT" && last.kind === "BRIEF") {
    if (latest !== null) return null;
    const data = {
      campaignId: campaign.id,
      version: 1,
      changeRequest: null,
      previousGraphId: null,
    };
    return {
      action: "plan",
      data,
      onlyIfChangeRequest: false,
      originalJobId: jobIds.managerPlan(data),
    };
  }
  if (last.role !== "USER" || !VerbatimText.safeParse(last.content).success) return null;
  const data: ManagerPlanJob = {
    campaignId: campaign.id,
    version: (latest?.version ?? 0) + 1,
    changeRequest: last.content,
    previousGraphId: latest?.id ?? null,
  };
  return {
    action: "plan",
    data,
    // With a plan on the table a message is conversation, unless it was sent as a change to it.
    onlyIfChangeRequest: campaign.graphs.some(
      (graph) => graph.status === "PROPOSED" || graph.status === "APPROVED",
    ),
    // A re-plan and a change request are both queued under the message that asked.
    originalJobId: `${jobIds.managerPlan(data)}-${last.id}`,
  };
}

/** Campaigns that have a manager.intake or manager.plan job waiting, delayed or running. */
async function campaignsWithLiveJob(deps: Pick<Deps, "queues">): Promise<Set<string>> {
  const jobs = await deps.queues.queue("agents").getJobs([...LIVE_JOB_STATES]);
  const ids = new Set<string>();
  for (const job of jobs) {
    if (job?.name !== JOB.managerIntake && job?.name !== JOB.managerPlan) continue;
    const data: unknown = job.data;
    if (data && typeof data === "object" && "campaignId" in data) {
      ids.add(String(data.campaignId));
    }
  }
  return ids;
}

/** Whether this message was sent as a change to a plan (requestPlanChanges recorded it). */
async function wasChangeRequest(deps: Pick<Deps, "prisma">, messageId: string): Promise<boolean> {
  const recorded = await deps.prisma.auditLog.count({
    where: {
      action: AUDIT_ACTIONS.planRequestChanges,
      data: { path: ["messageId"], equals: messageId },
    },
  });
  return recorded > 0;
}

/** Whether the job with this id is on record as failed (a job gone from Redis is not). */
async function jobFailed(deps: Pick<Deps, "queues">, jobId: string): Promise<boolean> {
  const job = await deps.queues.queue("agents").getJob(jobId);
  return job ? (await job.getState()) === "failed" : false;
}

/** Whether the scheduler keeper found Redis without its timed jobs after `since`. */
async function redisLostKeysSince(deps: Pick<Deps, "prisma">, since: Date): Promise<boolean> {
  const restored = await deps.prisma.systemEvent.count({
    where: { kind: "schedulers.restored", createdAt: { gte: since } },
  });
  return restored > 0;
}

/** Proof that a job for this turn was queued and lost, or that it was a change to a plan. */
async function lostForCertain(
  deps: Pick<Deps, "prisma" | "queues">,
  job: OwedJob,
  message: { id: string; createdAt: Date },
): Promise<boolean> {
  if (job.action === "plan" && job.onlyIfChangeRequest) {
    // Only a change request is owed anything here, and its own record is the proof.
    return wasChangeRequest(deps, message.id);
  }
  return (
    (await jobFailed(deps, job.originalJobId)) ||
    (await redisLostKeysSince(deps, message.createdAt)) ||
    (job.action === "plan" && (await wasChangeRequest(deps, message.id)))
  );
}

export interface LostReplyReport {
  /** Manager jobs queued again for a turn that had none left. */
  requeued: number;
  /** Turns lost a second time: the Manager said so in the chat. */
  gaveUp: number;
}

export async function sweepLostReplies(deps: Deps): Promise<LostReplyReport> {
  const report: LostReplyReport = { requeued: 0, gaveUp: 0 };
  const now = deps.clock.now();
  const newest = new Date(now.getTime() - LOST_REPLY_AFTER_MS);
  const oldest = new Date(now.getTime() - LOST_REPLY_MAX_AGE_MS);
  const campaigns = await deps.prisma.campaign.findMany({
    where: {
      status: { in: ["BRIEFING", "PLANNING"] },
      // The chat's newest message is within the window (older ones never are).
      thread: { messages: { some: { createdAt: { gte: oldest } } } },
    },
    select: {
      id: true,
      status: true,
      briefLockedAt: true,
      taskGraphs: {
        orderBy: { version: "desc" },
        select: { id: true, version: true, status: true },
      },
      thread: {
        select: {
          messages: {
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 1,
            select: { id: true, role: true, kind: true, content: true, createdAt: true },
          },
        },
      },
    },
  });

  const owed = campaigns.flatMap((campaign) => {
    const last = campaign.thread?.messages[0];
    if (!last || last.createdAt > newest || last.createdAt < oldest) return [];
    const job = owedManagerJob({ ...campaign, graphs: campaign.taskGraphs }, last);
    return job ? [{ campaignId: campaign.id, message: last, job }] : [];
  });
  if (owed.length === 0) return report;

  const live = await campaignsWithLiveJob(deps);
  for (const { campaignId, message, job } of owed) {
    if (live.has(campaignId)) continue;
    const before = await deps.prisma.systemEvent.count({
      where: { kind: "manager.requeued", data: { path: ["messageId"], equals: message.id } },
    });
    if (before > 0) {
      // Queued again once already, and still unanswered with no job: no third try.
      await reportJobFailure(deps, {
        campaignId,
        action: job.action,
        error: new Error("its job was lost twice, most likely to a restart while it ran"),
        content: job.action === "intake" ? INTAKE_UNAVAILABLE_REPLY : PLAN_UNAVAILABLE_REPLY,
      });
      report.gaveUp += 1;
      continue;
    }
    if (!(await lostForCertain(deps, job, message))) continue;
    // The marker first: without it this turn would be queued again on every sweep.
    const marked = await recordSystemEvent(deps, {
      kind: "manager.requeued",
      level: "warn",
      message: `The Manager's ${job.action} for a campaign had no job left to run it, most likely lost to a restart. It was queued again.`,
      data: { campaignId, messageId: message.id, action: job.action },
    });
    if (!marked) continue;
    try {
      // One fixed id per message: two sweeps that overlap queue one job between them.
      if (job.action === "intake") {
        await deps.queues.add(JOB.managerIntake, job.data, {
          jobId: `${job.originalJobId}-lost`,
        });
      } else {
        await enqueuePlanDraft(deps, job.data, `lost-${message.id}`);
      }
      report.requeued += 1;
    } catch (error) {
      // The marker stands, so the next sweep tells the chat instead of trying a third time.
      deps.logger.warn({ err: error, campaignId }, "could not queue a lost Manager job again");
    }
  }
  return report;
}
