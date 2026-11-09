import { rendersPlaceholders } from "@enmo/providers";
import {
  ACTIVITY_MAX_EVENTS,
  AGENT_LABEL,
  Brief,
  CLIP_ASSET_PROVIDER,
  Feedback,
  oneLine,
  PipelineAction,
  summariseOutput,
  type ActivityEventDto,
  type ActivityKind,
  type AgentName,
  type AgentResultDto,
  type AgentResultItem,
  type AgentResultState,
  type CampaignActivityResponse,
  type CampaignDecisions,
  type CampaignResultsResponse,
  type TaskStatus,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { notFound } from "../lib/errors";
import { nodeKeyOrder } from "./agent-tasks";

/*
 * A campaign's record (packages/shared/src/campaign-record.ts): what each agent produced, and what
 * happened in order. Both are read from stored rows only: tasks and their outputs, plans,
 * approvals and renders. Nothing here is generated for the reader, and no model reasoning, prompt
 * or task input is included: a task's stored output is summarised by code, in the output's own
 * words and counts. Where a row doesn't record something (who started a plan that started on its
 * own, when a render failed), the record doesn't say it.
 */

/** The order the agents work in; an agent with no task in the plan isn't listed. */
const AGENT_ORDER: readonly AgentName[] = [
  "STRATEGIST",
  "COPYWRITER",
  "VISUAL_DIRECTOR",
  "ADAPTER",
  "MANAGER",
];

const STUCK: ReadonlySet<TaskStatus> = new Set(["ESCALATED", "FAILED"]);
const SENT_BACK_MAX = 20;

/**
 * Assets that are not renders: a clip a person cut from an upload, an imported file, a cut frame,
 * a version a person brought in from Design. None is agent work.
 */
const NOT_RENDERED: readonly string[] = [CLIP_ASSET_PROVIDER, "import", "sharp", "opendesign"];

const ACTION_DOING: Readonly<Record<PipelineAction, string>> = {
  strategy: "working out the angles",
  write: "writing",
  direct: "the visuals for",
  adapt: "the platform versions of",
  qa: "checking",
};

const ACTION_DONE: Readonly<Record<PipelineAction, string>> = {
  strategy: "finished the strategy",
  write: "finished writing",
  // The task ends when its takes are rendered and accepted, not when the shots are planned.
  direct: "finished the visuals for",
  adapt: "finished the platform versions of",
  qa: "finished checking",
};

/** Cause before effect when two records carry the same time. */
const KIND_ORDER: readonly ActivityKind[] = [
  "brief_started",
  "brief_confirmed",
  "plan_proposed",
  "plan_approved",
  "plan_started",
  "task_started",
  "render_queued",
  "task_finished",
  "task_stuck",
  "sent_for_approval",
  "approved",
  "changes_requested",
];
const KIND_RANK = new Map(KIND_ORDER.map((kind, index) => [kind, index]));

function pipelineAction(action: string): PipelineAction | null {
  const parsed = PipelineAction.safeParse(action);
  return parsed.success ? parsed.data : null;
}

function about(postRef: string | null): string {
  return postRef ? ` ${postRef}` : "";
}

/** "n7.r1" → "n7": the planned node a task (or a revision of it) belongs to. */
function baseNode(nodeKey: string): string {
  return nodeKey.replace(/\.r\d+$/, "");
}

function byPlanOrder<T extends { nodeKey: string }>(a: T, b: T): number {
  const [aNode, aRevision] = nodeKeyOrder(a.nodeKey);
  const [bNode, bRevision] = nodeKeyOrder(b.nodeKey);
  return aNode - bNode || aRevision - bRevision || (a.nodeKey < b.nodeKey ? -1 : 1);
}

/** The newest revision of each planned node that finished, in plan order. */
function newestFinished<T extends { nodeKey: string; status: TaskStatus }>(
  tasks: readonly T[],
): T[] {
  const byNode = new Map<string, T>();
  // Plan order puts a node's revisions after it, so the last one seen is the newest.
  for (const task of [...tasks].sort(byPlanOrder)) {
    if (task.status === "SUCCEEDED") byNode.set(baseNode(task.nodeKey), task);
  }
  return [...byNode.values()].sort(byPlanOrder);
}

function assumptionsOf(campaign: { brief: unknown }): string[] {
  const brief = Brief.safeParse(campaign.brief);
  return brief.success ? brief.data.assumptions : [];
}

function stateOf(counts: {
  total: number;
  done: number;
  running: number;
  stuck: number;
  waitingForBudget: number;
  cancelled: number;
}): AgentResultState {
  if (counts.stuck > 0 || counts.waitingForBudget > 0) return "needs_attention";
  if (counts.done === counts.total) return "done";
  if (counts.running > 0) return "working";
  // Nothing is running and something was cancelled: the campaign was archived mid-way.
  if (counts.cancelled > 0 && counts.done + counts.cancelled === counts.total) return "stopped";
  return "waiting";
}

/**
 * GET /campaigns/:id/results. What each agent of the approved plan has produced so far, from its
 * finished tasks' stored outputs, and what was decided along the way. `started` is false until a
 * plan is approved. NOT_FOUND when the campaign is missing.
 */
export async function getCampaignResults(
  deps: Deps,
  campaignId: string,
): Promise<CampaignResultsResponse> {
  const campaign = await deps.prisma.campaign.findUnique({
    where: { id: campaignId },
    select: {
      id: true,
      brief: true,
      taskGraphs: {
        where: { status: "APPROVED" },
        orderBy: { version: "desc" },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!campaign) throw notFound("Campaign");
  const decisions: CampaignDecisions = {
    assumptions: assumptionsOf(campaign),
    sentBack: [],
    learningsApplied: 0,
  };
  const graph = campaign.taskGraphs[0];
  if (!graph) return { started: false, agents: [], decisions };

  const [tasks, learningsApplied] = await Promise.all([
    deps.prisma.agentTask.findMany({
      where: { graphId: graph.id },
      select: {
        id: true,
        nodeKey: true,
        agent: true,
        action: true,
        status: true,
        output: true,
        feedback: true,
        finishedAt: true,
        post: { select: { ref: true } },
      },
    }),
    // The stored fact, not the model's own count: a finding is marked applied once, by the
    // campaign that applied it first.
    deps.prisma.learningLog.count({ where: { appliedInCampaignId: campaignId } }),
  ]);
  tasks.sort(byPlanOrder);
  decisions.learningsApplied = learningsApplied;

  const agents: AgentResultDto[] = [];
  for (const agent of AGENT_ORDER) {
    const mine = tasks.filter((task) => task.agent === agent);
    if (mine.length === 0) continue;
    const counts = {
      total: mine.length,
      done: mine.filter((task) => task.status === "SUCCEEDED").length,
      running: mine.filter((task) => task.status === "RUNNING" || task.status === "WAITING").length,
      stuck: mine.filter((task) => STUCK.has(task.status)).length,
      waitingForBudget: mine.filter((task) => task.status === "BLOCKED_BUDGET").length,
      cancelled: mine.filter((task) => task.status === "CANCELLED").length,
    };
    const outputs: AgentResultItem[] = [];
    for (const task of newestFinished(mine)) {
      const action = pipelineAction(task.action);
      if (!action || !task.finishedAt) continue;
      const summary = summariseOutput(action, task.output);
      outputs.push({
        taskId: task.id,
        action,
        postRef: task.post?.ref ?? null,
        title: summary?.title ?? "Finished",
        detail: summary?.detail ?? null,
        finishedAt: task.finishedAt.toISOString(),
      });
    }
    agents.push({ agent, state: stateOf(counts), ...counts, outputs });
  }

  // Sent back is what the record shows was sent back: a revision that was started with the
  // check's feedback. The check's verdict alone doesn't say so (see summariseOutput).
  for (const task of tasks) {
    if (decisions.sentBack.length >= SENT_BACK_MAX) break;
    const feedback = Feedback.safeParse(task.feedback);
    if (!feedback.success || feedback.data.source !== "QA") continue;
    decisions.sentBack.push({
      postRef: task.post?.ref ?? null,
      problem: oneLine(feedback.data.verbatim),
    });
  }

  return { started: true, agents, decisions };
}

type NewEvent = Pick<ActivityEventDto, "id" | "kind" | "title"> & { at: Date } & Partial<
    Omit<ActivityEventDto, "id" | "kind" | "title" | "at">
  >;

/**
 * GET /campaigns/:id/activity. What happened in the campaign, oldest first, one event per stored
 * record: the brief started and confirmed, each plan proposed and approved (or started on its
 * own), each task started and finished (or stuck), each render queued, each post sent for approval
 * and each decision on it. A task still waiting has no event: nothing has happened to it yet. A
 * task's events are those of its latest attempt. Keeps the newest ACTIVITY_MAX_EVENTS. NOT_FOUND
 * when the campaign is missing.
 */
export async function getCampaignActivity(
  deps: Deps,
  campaignId: string,
): Promise<CampaignActivityResponse> {
  const campaign = await deps.prisma.campaign.findUnique({
    where: { id: campaignId },
    select: {
      id: true,
      status: true,
      createdAt: true,
      briefLockedAt: true,
      createdBy: { select: { id: true, name: true } },
      taskGraphs: {
        select: {
          id: true,
          version: true,
          createdAt: true,
          approvedAt: true,
          approvedBy: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!campaign) throw notFound("Campaign");

  const [tasks, rounds, renders] = await Promise.all([
    // Without the outputs: they are read below, for the events that are kept.
    deps.prisma.agentTask.findMany({
      where: { graph: { campaignId } },
      select: {
        id: true,
        agent: true,
        action: true,
        status: true,
        startedAt: true,
        finishedAt: true,
        updatedAt: true,
        post: { select: { ref: true } },
      },
    }),
    deps.prisma.approvalRequest.findMany({
      where: { post: { campaignId } },
      select: {
        id: true,
        round: true,
        createdAt: true,
        post: { select: { ref: true } },
        decisions: {
          select: {
            id: true,
            decision: true,
            createdAt: true,
            user: { select: { id: true, name: true } },
          },
        },
      },
    }),
    deps.prisma.asset.findMany({
      where: { campaignId, role: "SHOT", provider: { notIn: [...NOT_RENDERED] } },
      select: {
        id: true,
        kind: true,
        status: true,
        provider: true,
        shotId: true,
        version: true,
        createdAt: true,
        post: { select: { ref: true } },
      },
    }),
  ]);

  const events: ActivityEventDto[] = [];
  const add = (event: NewEvent) => {
    events.push({
      agent: null,
      actor: null,
      postRef: null,
      detail: null,
      taskId: null,
      durationMs: null,
      standIn: false,
      ...event,
      at: event.at.toISOString(),
    });
  };

  add({
    id: `brief_started:${campaign.id}`,
    kind: "brief_started",
    at: campaign.createdAt,
    actor: campaign.createdBy,
    title: `${campaign.createdBy.name} started the brief`,
  });
  if (campaign.briefLockedAt) {
    add({
      id: `brief_confirmed:${campaign.id}`,
      kind: "brief_confirmed",
      at: campaign.briefLockedAt,
      title: "The brief was confirmed",
    });
  }
  for (const graph of campaign.taskGraphs) {
    add({
      id: `plan_proposed:${graph.id}`,
      kind: "plan_proposed",
      at: graph.createdAt,
      agent: "MANAGER",
      title: `The Manager proposed plan v${graph.version}`,
    });
    if (!graph.approvedAt) continue;
    if (graph.approvedBy) {
      add({
        id: `plan_approved:${graph.id}`,
        kind: "plan_approved",
        at: graph.approvedAt,
        actor: graph.approvedBy,
        title: `${graph.approvedBy.name} approved plan v${graph.version}`,
      });
    } else {
      // No approver is recorded: a small plan that started on its own, or an approver whose
      // account is gone. Either way nobody is named.
      add({
        id: `plan_started:${graph.id}`,
        kind: "plan_started",
        at: graph.approvedAt,
        title: `Plan v${graph.version} started with no sign-off on record`,
      });
    }
  }

  const archived = campaign.status === "ARCHIVED";
  for (const task of tasks) {
    const action = pipelineAction(task.action);
    if (!action) continue;
    const postRef = task.post?.ref ?? null;
    const who = AGENT_LABEL[task.agent];
    // A task cancelled by archiving has no ending to pair a start with.
    if (task.startedAt && task.status !== "CANCELLED") {
      add({
        id: `task_started:${task.id}`,
        kind: "task_started",
        at: task.startedAt,
        agent: task.agent,
        postRef,
        taskId: task.id,
        title: `${who} started ${ACTION_DOING[action]}${about(postRef)}`.trimEnd(),
      });
    }
    if (task.status === "SUCCEEDED" && task.finishedAt) {
      add({
        id: `task_finished:${task.id}`,
        kind: "task_finished",
        at: task.finishedAt,
        agent: task.agent,
        postRef,
        taskId: task.id,
        title: `${who} ${ACTION_DONE[action]}${about(postRef)}`.trimEnd(),
        durationMs: task.startedAt
          ? Math.max(0, task.finishedAt.getTime() - task.startedAt.getTime())
          : null,
      });
    } else if (STUCK.has(task.status)) {
      add({
        id: `task_stuck:${task.id}`,
        kind: "task_stuck",
        at: task.finishedAt ?? task.updatedAt,
        agent: task.agent,
        postRef,
        taskId: task.id,
        title: `${who} couldn't finish ${ACTION_DOING[action]}${about(postRef)}`.trimEnd(),
        detail: archived ? null : "It is waiting for a person to retry it or decide.",
      });
    }
  }

  for (const render of renders) {
    const standIn = rendersPlaceholders(render.provider);
    const what = render.kind === "VIDEO" ? "video shot" : "image";
    const label = [render.post?.ref, render.shotId, `v${render.version}`]
      .filter(Boolean)
      .join(" · ");
    // When a render failed isn't stored, so its failure is said here and not as an event of its own.
    const ended =
      render.status === "FAILED"
        ? "It failed."
        : render.status === "REJECTED"
          ? "It was not kept."
          : null;
    add({
      id: `render_queued:${render.id}`,
      kind: "render_queued",
      at: render.createdAt,
      agent: "VISUAL_DIRECTOR",
      postRef: render.post?.ref ?? null,
      title: `Render queued: ${what} ${label}`,
      detail:
        [standIn ? "A stand-in drawn by the test server, not a real render." : null, ended]
          .filter(Boolean)
          .join(" ") || null,
      standIn,
    });
  }

  for (const round of rounds) {
    add({
      id: `sent_for_approval:${round.id}`,
      kind: "sent_for_approval",
      at: round.createdAt,
      postRef: round.post.ref,
      title: `${round.post.ref} was sent for approval${round.round > 1 ? ` (round ${round.round})` : ""}`,
    });
    for (const decision of round.decisions) {
      const approved = decision.decision === "APPROVE";
      add({
        id: `${approved ? "approved" : "changes_requested"}:${decision.id}`,
        kind: approved ? "approved" : "changes_requested",
        at: decision.createdAt,
        actor: decision.user,
        postRef: round.post.ref,
        title: approved
          ? `${decision.user.name} approved ${round.post.ref}`
          : `${decision.user.name} asked for changes to ${round.post.ref}`,
      });
    }
  }

  events.sort(
    (a, b) =>
      (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) ||
      (KIND_RANK.get(a.kind) ?? 0) - (KIND_RANK.get(b.kind) ?? 0) ||
      (a.id < b.id ? -1 : 1),
  );
  const truncated = events.length > ACTIVITY_MAX_EVENTS;
  const kept = truncated ? events.slice(-ACTIVITY_MAX_EVENTS) : events;

  // What each finished task produced, read only for the events that are shown.
  const finished = kept.filter((event) => event.kind === "task_finished" && event.taskId);
  if (finished.length > 0) {
    const outputs = await deps.prisma.agentTask.findMany({
      where: { id: { in: finished.map((event) => event.taskId as string) } },
      select: { id: true, action: true, output: true },
    });
    const byId = new Map(outputs.map((row) => [row.id, row]));
    for (const event of finished) {
      const row = byId.get(event.taskId as string);
      const action = row ? pipelineAction(row.action) : null;
      const summary = row && action ? summariseOutput(action, row.output) : null;
      event.detail = summary ? [summary.title, summary.detail].filter(Boolean).join(". ") : null;
    }
  }
  return { events: kept, truncated };
}
