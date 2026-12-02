import { t, tPlural } from "@/i18n";
import {
  handoffKey,
  mapAgentOrder,
  type AgentHandoff,
  type AgentName,
  type TeamActivityResponse,
  type TeamHandoffDto,
  type TeamLastRunDto,
  type TeamTaskDto,
} from "@enmo/shared";
import { AGENT_LABEL, agentHandoffs } from "@/i18n/shared";

/*
 * The agent map's pure model (roadmap item 5): where the nodes sit, what state each is in from the
 * live tasks, which edges are carrying a handoff right now, the one-line status, and the replay of
 * the last brief as a list of frames. No React here, so every rule is a unit test.
 */

export const MAP_WIDTH = 880;
export const MAP_HEIGHT = 560;
/** The map on a phone: as tall, half as wide, so its names stay readable at that scale. */
export const PHONE_MAP_WIDTH = 420;
export const NODE_RADIUS = 30;

export interface MapNode {
  agent: AgentName;
  label: string;
  x: number;
  y: number;
}

export interface MapEdge extends AgentHandoff {
  key: string;
  /** Line from the rim of `from` to the rim of `to`. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** The eight agents on an ellipse, the chain clockwise from the Manager at the top. */
export function layoutNodes(
  order: readonly AgentName[] = mapAgentOrder(),
  width = MAP_WIDTH,
  height = MAP_HEIGHT,
): MapNode[] {
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2 - NODE_RADIUS - 70;
  const ry = height / 2 - NODE_RADIUS - 46;
  return order.map((agent, index) => {
    const angle = -Math.PI / 2 + (index / order.length) * Math.PI * 2;
    return {
      agent,
      label: AGENT_LABEL[agent],
      x: Math.round(cx + rx * Math.cos(angle)),
      y: Math.round(cy + ry * Math.sin(angle)),
    };
  });
}

/** Every handoff as a line between its nodes' rims. */
export function layoutEdges(
  nodes: readonly MapNode[],
  handoffs: readonly AgentHandoff[] = agentHandoffs(),
): MapEdge[] {
  const byAgent = new Map(nodes.map((node) => [node.agent, node]));
  return handoffs.flatMap((edge) => {
    const from = byAgent.get(edge.from);
    const to = byAgent.get(edge.to);
    if (!from || !to) return [];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    // Two edges between the same pair (QA revision both ways) would overlap: nudge each sideways.
    const twin = handoffs.some((other) => other.from === edge.to && other.to === edge.from);
    const offset = twin ? 7 : 0;
    const px = -uy * offset;
    const py = ux * offset;
    return [
      {
        ...edge,
        key: handoffKey(edge),
        x1: Math.round(from.x + ux * (NODE_RADIUS + 4) + px),
        y1: Math.round(from.y + uy * (NODE_RADIUS + 4) + py),
        x2: Math.round(to.x - ux * (NODE_RADIUS + 10) + px),
        y2: Math.round(to.y - uy * (NODE_RADIUS + 10) + py),
      },
    ];
  });
}

export type NodeState = "idle" | "queued" | "running" | "done" | "stuck";

/** How long a finished task keeps its node lit, so a finish is seen before the node goes quiet. */
export const DONE_FLASH_MS = 4_000;
/** How long a handoff keeps its edge moving. */
export const HANDOFF_FLASH_MS = 4_000;

const STATE_RANK: Readonly<Record<NodeState, number>> = {
  idle: 0,
  done: 1,
  queued: 2,
  stuck: 3,
  running: 4,
};

/** The state of one task, as the node shows it; null when the task says nothing about now. */
export function taskState(task: TeamTaskDto, at: string): NodeState | null {
  switch (task.status) {
    case "RUNNING":
    case "WAITING":
      return "running";
    case "QUEUED":
      return "queued";
    case "ESCALATED":
    case "BLOCKED_BUDGET":
      return "stuck";
    case "SUCCEEDED":
    case "FAILED":
      return task.finishedAt && Date.parse(at) - Date.parse(task.finishedAt) < DONE_FLASH_MS
        ? "done"
        : null;
    case "PENDING":
    case "CANCELLED":
      return null;
  }
}

/** Each agent's state: the strongest of its tasks' (running beats stuck beats queued beats done). */
export function nodeStates(
  tasks: readonly TeamTaskDto[],
  at: string,
): Record<AgentName, NodeState> {
  const states = Object.fromEntries(
    Object.keys(AGENT_LABEL).map((agent) => [agent, "idle"]),
  ) as Record<AgentName, NodeState>;
  for (const task of tasks) {
    const state = taskState(task, at);
    if (state && STATE_RANK[state] > STATE_RANK[states[task.agent]]) states[task.agent] = state;
  }
  return states;
}

/** The edges carrying a handoff within the flash window of `at`, by key. */
export function activeEdges(handoffs: readonly TeamHandoffDto[], at: string): Set<string> {
  const now = Date.parse(at);
  const active = new Set<string>();
  for (const handoff of handoffs) {
    if (now - Date.parse(handoff.at) < HANDOFF_FLASH_MS) active.add(handoffKey(handoff));
  }
  return active;
}

/** The tasks of one agent, live ones first (the order the API returns). */
export function tasksOf(tasks: readonly TeamTaskDto[], agent: AgentName): TeamTaskDto[] {
  return tasks.filter((task) => task.agent === agent);
}

/** "Copywriter is writing p3 for Bayt Coffee · 2 more working" or "Quiet: nothing is running." */
export function statusLine(activity: TeamActivityResponse | undefined): string {
  if (!activity) return t("Loading the team…");
  const live = activity.tasks.filter((task) => taskState(task, activity.at) === "running");
  if (live.length === 0) {
    const queued = activity.tasks.filter((task) => task.status === "QUEUED").length;
    if (queued > 0)
      return tPlural(queued, {
        one: "{count} task queued, nothing running yet.",
        other: "{count} tasks queued, nothing running yet.",
      });
    const stuck = activity.tasks.filter((task) => taskState(task, activity.at) === "stuck").length;
    if (stuck > 0)
      return tPlural(stuck, {
        one: "Quiet: {count} task needs a person.",
        other: "Quiet: {count} tasks need a person.",
      });
    return t("Quiet: nothing is running.");
  }
  const more = new Set(live.map((task) => task.agent)).size - 1;
  const working = whoIsWorking(live[0]!);
  return more > 0
    ? `${working} · ${tPlural(more, { one: "{count} more agent working.", other: "{count} more agents working." })}`
    : `${working}.`;
}

/** "Copywriter is working on p3 for Bayt Coffee", with what is known of the post and the client. */
function whoIsWorking(task: TeamTaskDto): string {
  const agent = AGENT_LABEL[task.agent];
  const { postRef, clientName } = task;
  if (postRef && clientName) {
    return t("{agent} is working on {postRef} for {clientName}", { agent, postRef, clientName });
  }
  if (postRef) return t("{agent} is working on {postRef}", { agent, postRef });
  if (clientName) return t("{agent} is working for {clientName}", { agent, clientName });
  return t("{agent} is working", { agent });
}

/**
 * What a task is about, as a phrase: "writing", or "writing p3" when it is one post's. An action
 * this version doesn't know keeps the server's word.
 */
export function actionWork(action: string, postRef: string | null = null): string {
  switch (action) {
    case "strategy":
      return postRef
        ? t("setting the angles {postRef}", { postRef })
        : t("setting the angles##task");
    case "write":
      return postRef ? t("writing {postRef}", { postRef }) : t("writing##task");
    case "direct":
      return postRef ? t("directing {postRef}", { postRef }) : t("directing##task");
    case "adapt":
      return postRef ? t("adapting {postRef}", { postRef }) : t("adapting##task");
    case "qa":
      return postRef ? t("checking {postRef}", { postRef }) : t("checking##task");
    default:
      return postRef ? `${action} ${postRef}` : action;
  }
}

/* ─── Replay ────────────────────────────────────────────────────────────────────────────────── */

export interface ReplayFrame {
  /** 0-based step; the frame after the last step shows everything done. */
  index: number;
  agent: AgentName | null;
  /** Edges lit on this frame: from each upstream agent to the step's agent. */
  edges: string[];
  /** Nodes finished so far. */
  done: AgentName[];
  caption: string;
}

/** The longest a replay runs, and the shortest a frame stays. */
export const REPLAY_MAX_MS = 12_000;
export const REPLAY_MIN_FRAME_MS = 450;

/** The frames of a replay, in the order the steps ran, and how long each stays. */
export function replayFrames(run: TeamLastRunDto): { frames: ReplayFrame[]; frameMs: number } {
  const steps = run.steps.filter((step) => step.startedAt !== null);
  const frameMs = Math.max(
    REPLAY_MIN_FRAME_MS,
    Math.min(1_200, REPLAY_MAX_MS / Math.max(1, steps.length)),
  );
  const done: AgentName[] = [];
  const frames: ReplayFrame[] = steps.map((step, index) => {
    const frame: ReplayFrame = {
      index,
      agent: step.agent,
      edges: step.from.filter((from) => from !== step.agent).map((from) => `${from}>${step.agent}`),
      done: [...done],
      caption: t("{step}/{steps} · {agent} {work}", {
        step: index + 1,
        steps: steps.length,
        agent: AGENT_LABEL[step.agent],
        work: actionWork(step.action, step.postRef),
      }),
    };
    if (!done.includes(step.agent)) done.push(step.agent);
    return frame;
  });
  frames.push({
    index: steps.length,
    agent: null,
    edges: [],
    done: [...done],
    caption: tPlural(
      steps.length,
      {
        one: "Done: {count} step for {campaignName}.",
        other: "Done: {count} steps for {campaignName}.",
      },
      { campaignName: run.campaignName },
    ),
  });
  return { frames, frameMs };
}
