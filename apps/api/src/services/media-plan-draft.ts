import type { Prisma } from "@enmo/db";
import { AgentEscalation, BudgetExceeded } from "@enmo/agents";
import {
  MediaPlanBody,
  isRevisionRequest,
  validateMediaPlan,
  type MediaPlanInput,
} from "@enmo/shared";
import type { Deps } from "../deps";
import type { RunAttempt } from "../jobs/types";
import { parseStored } from "../lib/stored";
import {
  brandContextOf,
  MissingBriefError,
  postContextOf,
  storedBrief,
} from "../orchestrator/context";
import { runAgentFor } from "../orchestrator/agent-run";
import { entityUpdated } from "../realtime/entity";

/*
 * mediaplan.draft (Phase 2, unit H). Has MEDIA_BUYER.plan write one version of a campaign's media
 * plan from the brief, the client's discovery answers and profile, the planned posts and the
 * request. The runner's checks (validateMediaPlan: the split adds up to the budget to the cent,
 * dates inside the campaign window, enabled platforms, nothing negative) make it retry; a plan
 * that still fails them is marked FAILED with the reason and never shown as valid. The plan is
 * checked once more here before it is stored.
 */

export const BUDGET_SPENT_NOTE =
  "Today's agent budget is spent, so the plan wasn't drafted. Ask again after midnight UTC.";
export const NO_BRIEF_NOTE = "The campaign has no brief to plan from, so no plan was drafted.";
export const PLAN_FAILED_NOTE =
  "The Media Buyer couldn't draft a plan that passed its checks (the budget adding up, dates, platforms). Ask again, or change the request.";
export const DRAFT_FAILED_NOTE = "The plan couldn't be drafted. Try again in a moment.";

/** What the Media Buyer is given for one stored plan row. */
async function inputOf(
  deps: Deps,
  row: {
    id: string;
    campaignId: string;
    version: number;
    currency: string;
    totalBudgetMinor: number;
    request: string;
    client: Parameters<typeof brandContextOf>[0];
    campaign: { id: string; brief: Prisma.JsonValue };
  },
): Promise<MediaPlanInput> {
  const posts = await deps.prisma.post.findMany({
    where: { campaignId: row.campaignId },
    orderBy: [{ targetDate: "asc" }, { ref: "asc" }],
  });
  // Feedback is only meaningful beside the plan it is about.
  const earlier = isRevisionRequest(row.request)
    ? await deps.prisma.mediaPlan.findFirst({
        where: {
          campaignId: row.campaignId,
          version: { lt: row.version },
          status: { in: ["PROPOSED", "APPROVED", "SUPERSEDED"] },
        },
        orderBy: { version: "desc" },
        select: { id: true, plan: true },
      })
    : null;
  return {
    brand: brandContextOf(row.client),
    brief: storedBrief(row.campaign),
    posts: posts.map((post) => postContextOf(post, null)),
    totalBudgetMinor: row.totalBudgetMinor,
    currency: row.currency,
    request: row.request,
    version: row.version,
    previous: earlier?.plan
      ? parseStored(MediaPlanBody, earlier.plan, `MediaPlan ${earlier.id}.plan`)
      : null,
  };
}

async function agentRunIdOf(deps: Deps, campaignId: string): Promise<string | null> {
  const run = await deps.prisma.agentRun.findFirst({
    where: { campaignId, agent: "MEDIA_BUYER", action: "plan", outcome: "OK" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  return run?.id ?? null;
}

/** Marks a plan that is still drafting as failed, and tells open screens. */
async function markFailed(
  deps: Deps,
  row: { id: string; clientId: string; campaignId: string },
  error: string,
): Promise<void> {
  const changed = await deps.prisma.mediaPlan.updateMany({
    where: { id: row.id, status: "DRAFTING" },
    data: { status: "FAILED", error },
  });
  if (changed.count > 0) {
    await entityUpdated(deps, "mediaPlan", {
      id: row.id,
      clientId: row.clientId,
      campaignId: row.campaignId,
    });
  }
}

/** mediaplan.draft: writes the plan and stores it as PROPOSED, or marks the version FAILED. */
export async function draftMediaPlan(deps: Deps, mediaPlanId: string, attempt: RunAttempt) {
  const row = await deps.prisma.mediaPlan.findUnique({
    where: { id: mediaPlanId },
    include: { client: true, campaign: { select: { id: true, brief: true } } },
  });
  if (!row) return { skipped: "the plan is gone" };
  if (row.status !== "DRAFTING") return { skipped: `the plan is ${row.status.toLowerCase()}` };
  if (row.client.archivedAt) return { skipped: "the client is archived" };

  const subject = { id: row.id, clientId: row.clientId, campaignId: row.campaignId };
  try {
    const input = await inputOf(deps, row);
    const { output } = await runAgentFor(
      deps,
      "MEDIA_BUYER.plan",
      input,
      { taskId: null, campaignId: row.campaignId, clientId: row.clientId },
      { readerId: row.requestedById },
    );
    const issues = validateMediaPlan(input, output);
    if (issues.length > 0) {
      await markFailed(deps, subject, `${PLAN_FAILED_NOTE} (${issues[0]?.message ?? ""})`);
      return { failed: true, issues: issues.length };
    }
    const { summary, ...body } = output;
    const stored = await deps.prisma.mediaPlan.updateMany({
      where: { id: row.id, status: "DRAFTING" },
      data: {
        status: "PROPOSED",
        summary: summary.trim(),
        plan: MediaPlanBody.parse(body),
        error: null,
        agentRunId: await agentRunIdOf(deps, row.campaignId),
      },
    });
    await entityUpdated(deps, "mediaPlan", subject);
    return { drafted: stored.count > 0 };
  } catch (error) {
    if (error instanceof BudgetExceeded) {
      await markFailed(deps, subject, BUDGET_SPENT_NOTE);
      return { failed: true, reason: "budget" };
    }
    if (error instanceof MissingBriefError) {
      await markFailed(deps, subject, NO_BRIEF_NOTE);
      return { failed: true, reason: "no brief" };
    }
    if (error instanceof AgentEscalation) {
      const last = error.issues[0]?.message;
      await markFailed(deps, subject, last ? `${PLAN_FAILED_NOTE} (${last})` : PLAN_FAILED_NOTE);
      return { failed: true, reason: "escalated" };
    }
    // BullMQ tries again; only the last attempt shows the team a failure.
    if (attempt.isLast) await markFailed(deps, subject, DRAFT_FAILED_NOTE);
    throw error;
  }
}
