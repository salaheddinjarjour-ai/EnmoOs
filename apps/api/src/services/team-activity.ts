import type { Prisma } from "@enmo/db";
import {
  TEAM_ACTIVITY_RECENT_MS,
  TEAM_ACTIVITY_TASK_LIMIT,
  TEAM_HANDOFF_WINDOW_MS,
  type AgentName,
  type TaskStatus,
  type TeamActivityQuery,
  type TeamActivityResponse,
  type TeamHandoffDto,
  type TeamLastRunDto,
  type TeamRunStepDto,
  type TeamTaskDto,
} from "@enmo/shared";
import type { Deps } from "../deps";
import { nodeKeyOrder } from "./agent-tasks";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * What the agent map draws (roadmap item 5): the tasks that are live right now (or just finished),
 * the handoffs of the last half minute, and the last approved plan's run for the replay. One read,
 * from the AgentTask rows the orchestrator already keeps: no table of its own. A handoff is a task
 * that became ready (queuedAt) once the tasks it depended on had SUCCEEDED: its upstream agents
 * handed it the work. A task with no dependency was queued by the plan's approval: the Manager's.
 */

/** Statuses a task is live in. */
const LIVE_STATUSES: readonly TaskStatus[] = [
  "QUEUED",
  "RUNNING",
  "WAITING",
  "ESCALATED",
  "BLOCKED_BUDGET",
];

const TASK_SELECT = {
  id: true,
  agent: true,
  action: true,
  status: true,
  nodeKey: true,
  dependsOn: true,
  queuedAt: true,
  startedAt: true,
  finishedAt: true,
  updatedAt: true,
  post: { select: { ref: true } },
  graph: {
    select: {
      campaign: {
        select: { id: true, name: true, clientId: true, client: { select: { name: true } } },
      },
    },
  },
} as const satisfies Prisma.AgentTaskSelect;

type TaskRow = Prisma.AgentTaskGetPayload<{ select: typeof TASK_SELECT }>;

function campaignFilter(query: TeamActivityQuery, viewer: Viewer): Prisma.CampaignWhereInput {
  return withinScope(viewer, {
    status: { not: "ARCHIVED" },
    ...(query.campaignId ? { id: query.campaignId } : {}),
    ...(query.clientId ? { clientId: query.clientId } : {}),
  } satisfies Prisma.CampaignWhereInput);
}

function toTaskDto(row: TaskRow): TeamTaskDto {
  const { campaign } = row.graph;
  return {
    id: row.id,
    agent: row.agent,
    action: row.action,
    status: row.status,
    postRef: row.post?.ref ?? null,
    campaignId: campaign.id,
    campaignName: campaign.name,
    clientId: campaign.clientId,
    clientName: campaign.client?.name ?? null,
    queuedAt: row.queuedAt?.toISOString() ?? null,
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Live tasks first (running before queued), then the most recently finished. */
function compareTasks(a: TaskRow, b: TaskRow): number {
  const rank = (row: TaskRow) =>
    row.status === "RUNNING" || row.status === "WAITING"
      ? 0
      : row.status === "QUEUED"
        ? 1
        : row.status === "ESCALATED" || row.status === "BLOCKED_BUDGET"
          ? 2
          : 3;
  return rank(a) - rank(b) || b.updatedAt.getTime() - a.updatedAt.getTime();
}

/**
 * The handoffs among `tasks`: each task queued inside the window, from every agent whose task it
 * waited for (looked up among `tasks` or, for ones outside the read, in the database).
 */
async function handoffsOf(
  deps: Pick<Deps, "prisma">,
  tasks: readonly TaskRow[],
  since: Date,
): Promise<TeamHandoffDto[]> {
  const recent = tasks.filter((task) => task.queuedAt !== null && task.queuedAt >= since);
  if (recent.length === 0) return [];
  const agentById = new Map<string, AgentName>(tasks.map((task) => [task.id, task.agent]));
  const missing = [
    ...new Set(recent.flatMap((task) => task.dependsOn).filter((id) => !agentById.has(id))),
  ];
  if (missing.length > 0) {
    const rows = await deps.prisma.agentTask.findMany({
      where: { id: { in: missing } },
      select: { id: true, agent: true },
    });
    for (const row of rows) agentById.set(row.id, row.agent);
  }
  const handoffs: TeamHandoffDto[] = [];
  for (const task of recent) {
    const at = task.queuedAt!.toISOString();
    const upstream: AgentName[] =
      task.dependsOn.length === 0
        ? ["MANAGER"]
        : task.dependsOn.flatMap((id) => {
            const agent = agentById.get(id);
            return agent ? [agent] : [];
          });
    for (const from of new Set(upstream)) {
      if (from === task.agent) continue;
      handoffs.push({
        id: `${task.id}:${from}`,
        from,
        to: task.agent,
        at,
        campaignId: task.graph.campaign.id,
        postRef: task.post?.ref ?? null,
      });
    }
  }
  return handoffs.sort((a, b) => a.at.localeCompare(b.at));
}

/** Steps in the order they started; the ones that never started last, in plan order. */
function orderSteps(rows: readonly TaskRow[]): TaskRow[] {
  return [...rows].sort((a, b) => {
    if (a.startedAt && b.startedAt) {
      return a.startedAt.getTime() - b.startedAt.getTime() || a.id.localeCompare(b.id);
    }
    if (a.startedAt) return -1;
    if (b.startedAt) return 1;
    const [aNode, aRev] = nodeKeyOrder(a.nodeKey);
    const [bNode, bRev] = nodeKeyOrder(b.nodeKey);
    return aNode - bNode || aRev - bRev;
  });
}

/** The last approved plan (matching the filter) and every task of it, for the replay. */
async function lastRunOf(
  deps: Pick<Deps, "prisma">,
  query: TeamActivityQuery,
  viewer: Viewer,
): Promise<TeamLastRunDto | null> {
  const graph = await deps.prisma.taskGraph.findFirst({
    where: { status: { in: ["APPROVED", "COMPLETED"] }, campaign: campaignFilter(query, viewer) },
    orderBy: [{ approvedAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      approvedAt: true,
      campaign: { select: { id: true, name: true, client: { select: { name: true } } } },
      tasks: { select: TASK_SELECT },
    },
  });
  if (!graph) return null;
  const agentById = new Map<string, AgentName>(graph.tasks.map((task) => [task.id, task.agent]));
  const ordered = orderSteps(graph.tasks);
  const steps: TeamRunStepDto[] = ordered.map((task) => ({
    taskId: task.id,
    agent: task.agent,
    action: task.action,
    postRef: task.post?.ref ?? null,
    status: task.status,
    from:
      task.dependsOn.length === 0
        ? ["MANAGER"]
        : [
            ...new Set(
              task.dependsOn.flatMap((id) => {
                const agent = agentById.get(id);
                return agent ? [agent] : [];
              }),
            ),
          ],
    startedAt: task.startedAt?.toISOString() ?? null,
    finishedAt: task.finishedAt?.toISOString() ?? null,
  }));
  const started = ordered.map((task) => task.startedAt).filter((at): at is Date => at !== null);
  const finished = ordered.map((task) => task.finishedAt).filter((at): at is Date => at !== null);
  const allDone = ordered.length > 0 && finished.length === ordered.length;
  return {
    campaignId: graph.campaign.id,
    campaignName: graph.campaign.name,
    clientName: graph.campaign.client?.name ?? null,
    approvedAt: graph.approvedAt?.toISOString() ?? null,
    startedAt:
      started.length > 0
        ? new Date(Math.min(...started.map((at) => at.getTime()))).toISOString()
        : null,
    finishedAt: allDone
      ? new Date(Math.max(...finished.map((at) => at.getTime()))).toISOString()
      : null,
    steps,
  };
}

/** GET /team/activity: what the agents are doing now, for the map. */
export async function teamActivity(
  deps: Pick<Deps, "prisma" | "clock">,
  query: TeamActivityQuery,
  viewer: Viewer = ANYONE,
): Promise<TeamActivityResponse> {
  const now = deps.clock.now();
  const recentSince = new Date(now.getTime() - TEAM_ACTIVITY_RECENT_MS);
  const handoffSince = new Date(now.getTime() - TEAM_HANDOFF_WINDOW_MS);
  const campaign = campaignFilter(query, viewer);

  const [rows, lastRun, campaigns] = await Promise.all([
    deps.prisma.agentTask.findMany({
      where: {
        graph: { campaign },
        OR: [
          { status: { in: [...LIVE_STATUSES] } },
          { finishedAt: { gte: recentSince } },
          { queuedAt: { gte: handoffSince } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: TEAM_ACTIVITY_TASK_LIMIT,
      select: TASK_SELECT,
    }),
    lastRunOf(deps, query, viewer),
    deps.prisma.campaign.findMany({
      where: withinScope(viewer, {
        status: { in: ["PLANNING", "PRODUCING", "ACTIVE"] },
        ...(query.clientId ? { clientId: query.clientId } : {}),
      } satisfies Prisma.CampaignWhereInput),
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, name: true, clientId: true, client: { select: { name: true } } },
    }),
  ]);
  const handoffs = await handoffsOf(deps, rows, handoffSince);
  return {
    at: now.toISOString(),
    tasks: [...rows].sort(compareTasks).map(toTaskDto),
    handoffs,
    lastRun,
    campaigns: campaigns.map((row) => ({
      id: row.id,
      name: row.name,
      clientId: row.clientId,
      clientName: row.client?.name ?? null,
    })),
  };
}
