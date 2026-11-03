import type { AgentName, PipelineAction } from "./enums";
import { ACTION_AGENT, PIPELINE_ACTION_ORDER, orderPipelineActions } from "./task-graph";

/*
 * The agent connection map (roadmap item 5): who hands work to whom. The per-post chain is derived
 * from the pipeline definition (PIPELINE_ACTION_ORDER and ACTION_AGENT in task-graph.ts), so the
 * map can never disagree with the graph the Manager plans. The other edges name the code that makes
 * the handoff, so each one is a fact about the system and not a drawing.
 */

export type HandoffKind =
  /** A task of the approved graph becoming ready once its upstream task SUCCEEDED. */
  | "pipeline"
  /** QA sending a post back (orchestrator/feedback.ts appendRevision, qaRevisionTarget). */
  | "revision"
  /** After the team's approval (publishing/schedule.ts, learning/analyst.ts). */
  | "after-approval"
  /** Learnings feeding the next strategy (orchestrator/strategy.ts, StrategistInput.learnings). */
  | "loop"
  /** Asked for by a person from a campaign (services/media-plans.ts). */
  | "request";

export interface AgentHandoff {
  from: AgentName;
  to: AgentName;
  kind: HandoffKind;
  /** What travels along it, in two or three words. */
  label: string;
}

/**
 * The per-post chain for the enabled actions: the Manager hands the approved plan to the first
 * action's agent, and each action's agent hands its output to the next. With every action on, that
 * is Manager → Strategist → Copywriter → Visual Director → Adapter → Manager (QA).
 */
export function pipelineHandoffs(
  enabledActions: readonly PipelineAction[] = PIPELINE_ACTION_ORDER,
): AgentHandoff[] {
  const actions = orderPipelineActions(enabledActions);
  const edges: AgentHandoff[] = [];
  let from: AgentName = "MANAGER";
  for (const action of actions) {
    const to = ACTION_AGENT[action];
    if (to !== from) edges.push({ from, to, kind: "pipeline", label: HANDOFF_LABEL[action] });
    from = to;
  }
  return edges;
}

const HANDOFF_LABEL: Readonly<Record<PipelineAction, string>> = {
  strategy: "approved plan",
  write: "angle and hook",
  direct: "copy",
  adapt: "accepted takes",
  qa: "platform variants",
};

/** Handoffs outside the per-post chain, each from a named place in the code. */
export const OTHER_HANDOFFS: readonly AgentHandoff[] = [
  { from: "MANAGER", to: "COPYWRITER", kind: "revision", label: "QA revision" },
  { from: "MANAGER", to: "VISUAL_DIRECTOR", kind: "revision", label: "QA revision" },
  { from: "MANAGER", to: "PUBLISHER", kind: "after-approval", label: "approved post" },
  { from: "PUBLISHER", to: "ANALYST", kind: "after-approval", label: "published posts" },
  { from: "ANALYST", to: "STRATEGIST", kind: "loop", label: "learnings" },
  { from: "MANAGER", to: "MEDIA_BUYER", kind: "request", label: "campaign plan" },
];

/** Every edge of the map, chain first, each pair once. */
export function agentHandoffs(
  enabledActions: readonly PipelineAction[] = PIPELINE_ACTION_ORDER,
): AgentHandoff[] {
  const edges = [...pipelineHandoffs(enabledActions), ...OTHER_HANDOFFS];
  const seen = new Set<string>();
  return edges.filter((edge) => {
    const key = `${edge.from}>${edge.to}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** "MANAGER>STRATEGIST": the key a live handoff is matched to an edge by. */
export function handoffKey(edge: Pick<AgentHandoff, "from" | "to">): string {
  return `${edge.from}>${edge.to}`;
}

/**
 * The order the nodes sit in around the map: the chain in pipeline order, then the agents that
 * work after approval, so the chain reads clockwise from the Manager.
 */
export function mapAgentOrder(
  enabledActions: readonly PipelineAction[] = PIPELINE_ACTION_ORDER,
): AgentName[] {
  const order: AgentName[] = ["MANAGER"];
  for (const edge of pipelineHandoffs(enabledActions)) {
    if (!order.includes(edge.to)) order.push(edge.to);
  }
  for (const agent of ["PUBLISHER", "ANALYST", "MEDIA_BUYER"] as const) {
    if (!order.includes(agent)) order.push(agent);
  }
  for (const agent of [
    "STRATEGIST",
    "COPYWRITER",
    "VISUAL_DIRECTOR",
    "ADAPTER",
  ] as const satisfies readonly AgentName[]) {
    if (!order.includes(agent)) order.push(agent);
  }
  return order;
}
