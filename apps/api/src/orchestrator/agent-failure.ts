import { InvalidAgentInput, type AgentEscalation, type BudgetExceeded } from "@enmo/agents";
import type { Prisma } from "@enmo/db";
import { AUDIT_ACTIONS } from "@enmo/shared";
import { z } from "zod";
import type { Deps } from "../deps";
import {
  JOB,
  jobIds,
  RequeueToken,
  type ManagerIntakeJob,
  type ManagerPlanJob,
  type ManagerSteerJob,
} from "../jobs/queues";
import { AUDIT_ENTITY, recordAudit } from "../services/audit";
import { getBudget, nextUtcMidnight, utcDay } from "../services/budget";
import { EventBatch, publishGlobal } from "./events";
import { asSentence, handOffFromEscalation, handOffFromInvalidInput } from "./escalation";
import { createAgentMessage, messageCreated } from "./messages";

/*
 * Failures of the campaign-level Manager calls (intake, plan), which have no AgentTask to park:
 * the Manager says what happened in the thread, an alert goes out and the failure is kept (a
 * manager.failed audit row, which GET /dashboard/alerts lists until the Manager answers the thread
 * again), and a budget stop re-queues the same job for just after UTC midnight. A job that fails
 * its last attempt (the provider or our infrastructure stayed down through every retry) is
 * reported the same way: the thread shows the Manager thinking until an agent message follows the
 * team's turn, and nothing else would come.
 */

interface CampaignRef {
  id: string;
  clientId: string | null;
}

export interface AgentFailureReport {
  threadId: string;
  campaign: CampaignRef;
  /** An InvalidAgentInput is an orchestrator bug; the caller still fails its job for good. */
  error: AgentEscalation | InvalidAgentInput;
  /** What the Manager tells the user to do next. */
  content: string;
}

/** What the Manager says when it could not even build its own input. */
export const INVALID_INPUT_REPLY =
  "Something went wrong on my side before I could work on this, and the team has been alerted. Nothing was spent.";

export async function reportAgentFailure(deps: Deps, report: AgentFailureReport): Promise<void> {
  const handOff =
    report.error instanceof InvalidAgentInput
      ? handOffFromInvalidInput(report.error)
      : handOffFromEscalation(report.error);
  const message = `Manager ${report.error.action} ${handOff.message}`;
  // An escalated job ends normally, so nothing else logs it: the provider's words go in here.
  deps.logger.error(
    { campaignId: report.campaign.id, action: report.error.action, reason: handOff.reason },
    message,
  );
  await tellThread(deps, {
    threadId: report.threadId,
    campaign: report.campaign,
    content: report.content,
    failure: { step: report.error.action, kind: "escalated", reason: handOff.reason, message },
  });
}

/** The manager.failed audit row's data: what the Command Center's alert is built from. */
export const ManagerFailureData = z.object({
  /** The Manager action that failed: intake or plan. */
  step: z.string(),
  kind: z.enum(["escalated", "failed"]),
  /** AgentEscalation.reason, INVALID_INPUT, or FAILED for a job that ran out of retries. */
  reason: z.string(),
  /** The alert's words, the provider's error included (the team's; the audit is the admins'). */
  message: z.string(),
});
export type ManagerFailureData = z.infer<typeof ManagerFailureData>;

/** The alert's words are kept to the length an AgentTask's error is. */
const FAILURE_MESSAGE_MAX_CHARS = 2000;

interface ThreadNotice {
  threadId: string;
  campaign: CampaignRef;
  content: string;
  failure: ManagerFailureData;
}

/**
 * The Manager's TEXT message in the thread plus an alert about the campaign. The failure is kept
 * as an audit row in the same transaction, so the alert outlives the page that saw it live: GET
 * /dashboard/alerts lists it until the Manager answers the thread again (services/dashboard).
 */
async function tellThread(deps: Deps, notice: ThreadNotice): Promise<void> {
  const events = new EventBatch();
  const failure: ManagerFailureData = {
    ...notice.failure,
    message: notice.failure.message.slice(0, FAILURE_MESSAGE_MAX_CHARS),
  };
  const message = await deps.prisma.$transaction(async (tx) => {
    const created = await createAgentMessage(tx, {
      threadId: notice.threadId,
      agent: "MANAGER",
      kind: "TEXT",
      content: notice.content,
      payload: null,
    });
    await recordAudit(tx, {
      actorId: null,
      action: AUDIT_ACTIONS.managerFailed,
      entityType: AUDIT_ENTITY.campaign,
      entityId: notice.campaign.id,
      data: failure,
    });
    return created;
  });
  messageCreated(events, message);
  events.alert({
    kind: failure.kind,
    entityType: "Campaign",
    entityId: notice.campaign.id,
    message: failure.message,
    clientId: notice.campaign.clientId,
    campaignId: notice.campaign.id,
  });
  await events.publish(deps);
}

/** The Manager's answers that close a failed step's alert: its question, the brief, a plan. */
export const MANAGER_ANSWERS = {
  role: "AGENT",
  agent: "MANAGER",
  kind: { in: ["CLARIFY", "BRIEF", "PLAN"] },
} as const satisfies Prisma.ChatMessageWhereInput;

/**
 * After a Manager job: when its answer closed the campaign's failed-step alert (the newest failure
 * came after the answer before this one), every open page is told with a global alert.resolved.
 * The answer's own message.created reaches only the tabs watching the thread, so another PM's bell
 * and Command Center would keep the alert. One read when the campaign never failed; best-effort,
 * like the alert it closes.
 */
export async function announceManagerAnswered(deps: Deps, campaignId: string): Promise<void> {
  try {
    const failure = await deps.prisma.auditLog.findFirst({
      where: {
        action: AUDIT_ACTIONS.managerFailed,
        entityType: AUDIT_ENTITY.campaign,
        entityId: campaignId,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { createdAt: true },
    });
    if (!failure) return;
    const campaign = await deps.prisma.campaign.findUnique({
      where: { id: campaignId },
      select: {
        clientId: true,
        thread: {
          select: {
            messages: {
              where: MANAGER_ANSWERS,
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 2,
              select: { createdAt: true },
            },
          },
        },
      },
    });
    const [answer, before] = campaign?.thread?.messages ?? [];
    if (!campaign || !answer || answer.createdAt <= failure.createdAt) return;
    if (before && before.createdAt > failure.createdAt) return;
    await publishGlobal(deps, "alert.resolved", {
      entityType: "Campaign",
      entityId: campaignId,
      clientId: campaign.clientId,
    });
  } catch (error) {
    deps.logger.error({ err: error, campaignId }, "could not announce the Manager's answer");
  }
}

/** What the Manager says when an intake job failed every attempt. */
export const INTAKE_UNAVAILABLE_REPLY =
  "I couldn't work on this just now: the model or our systems were unavailable, even after a few retries. Send your message again and I'll pick it up.";

/** What the Manager says when a plan job failed every attempt. */
export const PLAN_UNAVAILABLE_REPLY =
  "I couldn't draft the plan just now: the model or our systems were unavailable, even after a few retries. Send your request again and I'll plan it.";

export interface JobFailure {
  campaignId: string;
  action: "intake" | "plan" | "steer";
  error: unknown;
  content: string;
}

/**
 * A manager.intake or manager.plan job failed its last attempt. Reporting is best-effort: when
 * the database is what's down it can't be written either, and the job's own error is what BullMQ
 * records.
 */
export async function reportJobFailure(deps: Deps, failure: JobFailure): Promise<void> {
  try {
    const campaign = await deps.prisma.campaign.findUnique({
      where: { id: failure.campaignId },
      select: { id: true, clientId: true, status: true, thread: { select: { id: true } } },
    });
    if (!campaign?.thread || campaign.status === "ARCHIVED") return;
    const reason = (
      failure.error instanceof Error ? failure.error.message : String(failure.error)
    ).slice(0, 300);
    await tellThread(deps, {
      threadId: campaign.thread.id,
      campaign,
      content: failure.content,
      failure: {
        step: failure.action,
        kind: "failed",
        reason: "FAILED",
        message: asSentence(`Manager ${failure.action} failed after every retry: ${reason}`),
      },
    });
  } catch (error) {
    deps.logger.error(
      { err: error, campaignId: failure.campaignId, action: failure.action },
      "could not report a failed Manager job",
    );
  }
}

type DeferredJob =
  | { name: typeof JOB.managerIntake; data: ManagerIntakeJob }
  | { name: typeof JOB.managerSteer; data: ManagerSteerJob }
  | { name: typeof JOB.managerPlan; data: ManagerPlanJob };

export interface BudgetDeferral {
  threadId: string;
  campaign: CampaignRef;
  error: BudgetExceeded;
  job: DeferredJob;
}

/** Posts the budget notice and re-queues the job to run right after the next UTC midnight. */
export async function deferForBudget(deps: Deps, deferral: BudgetDeferral): Promise<void> {
  const now = deps.clock.now();
  const resumeAt = nextUtcMidnight(now);
  const token = RequeueToken.parse(`budget-${utcDay(resumeAt)}`);
  const { job } = deferral;
  const delayMs = Math.max(0, resumeAt.getTime() - now.getTime()) + 5_000;
  if (job.name === JOB.managerIntake) {
    await deps.queues.add(job.name, job.data, {
      jobId: `${jobIds.managerIntake(job.data)}-${token}`,
      delayMs,
    });
  } else if (job.name === JOB.managerSteer) {
    await deps.queues.add(job.name, job.data, {
      jobId: `${jobIds.managerSteer(job.data)}-${token}`,
      delayMs,
    });
  } else {
    await deps.queues.add(job.name, job.data, {
      jobId: `${jobIds.managerPlan(job.data)}-${token}`,
      delayMs,
    });
  }

  const events = new EventBatch();
  const message = await createAgentMessage(deps.prisma, {
    threadId: deferral.threadId,
    agent: "MANAGER",
    kind: "TEXT",
    content: `Today's token budget is spent (${deferral.error.used.toLocaleString("en-US")}/${deferral.error.cap.toLocaleString("en-US")} tokens). I'll pick this up after UTC midnight.`,
    payload: null,
  });
  messageCreated(events, message);
  events.alert({
    kind: "budget",
    entityType: "Campaign",
    entityId: deferral.campaign.id,
    message: `Daily token budget reached on ${deferral.error.day}; the Manager resumes after UTC midnight.`,
    clientId: deferral.campaign.clientId,
    campaignId: deferral.campaign.id,
  });
  events.global("budget.updated", await getBudget(deps));
  await events.publish(deps);
}
