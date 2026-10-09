import {
  AGENT_LABEL,
  AGENT_PROGRESS_VERB,
  type AgentName,
  type CampaignDto,
  type ChatMessageDto,
  type ProgressEntry,
} from "@enmo/shared";
import { managerThinking } from "./thread-model";

/*
 * The thread's team at work (UI revision R11): the campaign as the marketing team's process, Brief
 * → Plan → Create → Approve → Publish → Learn, with who owns each step and what it is doing now.
 * Read from what the thread already streams (the campaign's status, the Manager's turns, the
 * PROGRESS message's per-agent counts) and the approvals waiting in it. Pure, so it is unit-tested.
 */

export type StepState = "done" | "active" | "you" | "upcoming";

export interface TeamStep {
  id: "brief" | "plan" | "create" | "approve" | "publish" | "learn";
  label: string;
  /** Who does it; empty for the steps that are yours. */
  agents: AgentName[];
  /** The agents with work in flight right now. */
  busy: AgentName[];
  state: StepState;
  note: string;
}

type TeamCampaign = Pick<CampaignDto, "status" | "latestGraph">;

const CREATORS: readonly AgentName[] = ["COPYWRITER", "VISUAL_DIRECTOR", "ADAPTER", "MANAGER"];
const AFTER_PLAN = new Set<CampaignDto["status"]>(["PRODUCING", "ACTIVE", "COMPLETED"]);

function entryOf(entries: readonly ProgressEntry[], agent: AgentName): ProgressEntry | undefined {
  return entries.find((entry) => entry.agent === agent && entry.total > 0);
}

function inFlight(entry: ProgressEntry | undefined): boolean {
  return entry !== undefined && entry.running + entry.waiting > 0;
}

function finished(entry: ProgressEntry | undefined): boolean {
  return entry !== undefined && entry.done >= entry.total;
}

/** "Copywriter writing · Visual Director rendering" */
function doing(agents: readonly AgentName[]): string {
  return agents.map((agent) => `${AGENT_LABEL[agent]} ${AGENT_PROGRESS_VERB[agent]}`).join(" · ");
}

export function teamSteps(
  campaign: TeamCampaign,
  messages: readonly ChatMessageDto[],
  waitingApprovals: number,
): TeamStep[] {
  const { status } = campaign;
  const thinking = managerThinking(campaign, messages);
  const progress = messages.findLast((message) => message.kind === "PROGRESS");
  const entries = progress?.kind === "PROGRESS" ? progress.payload.aggregate : [];
  const graph = campaign.latestGraph;
  const archived = status === "ARCHIVED";

  // Brief: the Manager reads it and may ask its one question.
  const lastTurn = messages.at(-1);
  const brief: TeamStep =
    status === "BRIEFING"
      ? {
          id: "brief",
          label: "Brief",
          agents: ["MANAGER"],
          busy: thinking ? ["MANAGER"] : [],
          state: thinking ? "active" : "you",
          note: thinking
            ? "The Manager is reading your brief"
            : lastTurn?.kind === "CLARIFY"
              ? "The Manager asked you one question"
              : "Waiting for your brief",
        }
      : {
          id: "brief",
          label: "Brief",
          agents: ["MANAGER"],
          busy: [],
          state: "done",
          note: "Brief locked",
        };

  // Plan: the Manager drafts it with the Strategist's angle, and waits for a human.
  let plan: TeamStep;
  if (status === "BRIEFING" || archived) {
    plan = {
      id: "plan",
      label: "Plan",
      agents: ["MANAGER", "STRATEGIST"],
      busy: [],
      state: "upcoming",
      note: "Next: the plan",
    };
  } else if (status === "PLANNING") {
    plan =
      graph?.status === "PROPOSED" && !thinking
        ? {
            id: "plan",
            label: "Plan",
            agents: ["MANAGER", "STRATEGIST"],
            busy: [],
            state: "you",
            note: `Plan v${graph.version} is waiting for your approval`,
          }
        : thinking
          ? {
              id: "plan",
              label: "Plan",
              agents: ["MANAGER", "STRATEGIST"],
              busy: ["MANAGER"],
              state: "active",
              note: "The Manager is drafting the plan",
            }
          : {
              id: "plan",
              label: "Plan",
              agents: ["MANAGER", "STRATEGIST"],
              busy: [],
              state: "you",
              note: "Tell the Manager what to adjust",
            };
  } else {
    plan = {
      id: "plan",
      label: "Plan",
      agents: ["MANAGER", "STRATEGIST"],
      busy: inFlight(entryOf(entries, "STRATEGIST")) ? ["STRATEGIST"] : [],
      state: inFlight(entryOf(entries, "STRATEGIST")) ? "active" : "done",
      note: graph ? `Plan v${graph.version} approved` : "Plan approved",
    };
  }

  // Create: copy, renders, platform frames and the Manager's QA.
  const creators = CREATORS.filter((agent) => entryOf(entries, agent));
  const creating = creators.filter((agent) => inFlight(entryOf(entries, agent)));
  const stuck = creators.some((agent) => (entryOf(entries, agent)?.escalated ?? 0) > 0);
  const created =
    creators.length > 0 && creators.every((agent) => finished(entryOf(entries, agent)));
  const create: TeamStep = {
    id: "create",
    label: "Create",
    agents: ["COPYWRITER", "VISUAL_DIRECTOR", "ADAPTER"],
    busy: creating,
    state: !AFTER_PLAN.has(status)
      ? "upcoming"
      : stuck
        ? "you"
        : creating.length > 0 || !created
          ? "active"
          : "done",
    note: !AFTER_PLAN.has(status)
      ? "Copy, visuals and platform cuts"
      : stuck
        ? "An agent needs your input"
        : creating.length > 0
          ? doing(creating)
          : created
            ? "Every post written, rendered and cut"
            : "Starting work",
  };

  // Approve: the posts wait on a person.
  const approve: TeamStep = {
    id: "approve",
    label: "Approve",
    agents: [],
    busy: [],
    state:
      waitingApprovals > 0
        ? "you"
        : status === "ACTIVE" || status === "COMPLETED" || (created && AFTER_PLAN.has(status))
          ? "done"
          : "upcoming",
    note:
      waitingApprovals > 0
        ? `${waitingApprovals} ${waitingApprovals === 1 ? "post is" : "posts are"} waiting for you`
        : "Each post is signed off before it goes out",
  };

  // Publish and learn: the Publisher slots the posts; the Analyst reads the results each Monday.
  // Approved posts are already in their slots while the campaign still reads PRODUCING, and the
  // Publisher's slotting isn't in the progress counts, so "everything approved" means publishing.
  const publisher = entryOf(entries, "PUBLISHER");
  const releasing = status === "ACTIVE" || (status === "PRODUCING" && approve.state === "done");
  const publish: TeamStep = {
    id: "publish",
    label: "Publish",
    agents: ["PUBLISHER"],
    busy: inFlight(publisher) ? ["PUBLISHER"] : [],
    state: inFlight(publisher)
      ? "active"
      : status === "COMPLETED"
        ? "done"
        : releasing
          ? "active"
          : "upcoming",
    note: inFlight(publisher)
      ? doing(["PUBLISHER"])
      : status === "COMPLETED"
        ? "Everything has gone out"
        : releasing
          ? "Approved posts go out in their slots"
          : "Scheduled at the best times",
  };
  const learn: TeamStep = {
    id: "learn",
    label: "Learn",
    agents: ["ANALYST"],
    busy: [],
    state: status === "COMPLETED" ? "done" : "upcoming",
    note: "The Analyst reads the results every Monday",
  };

  return [brief, plan, create, approve, publish, learn];
}

/** The line under the strip: the first step that is moving or waiting on you. */
export function teamHeadline(steps: readonly TeamStep[]): string {
  const step =
    steps.find((item) => item.state === "you") ?? steps.find((item) => item.state === "active");
  return step?.note ?? (steps.every((item) => item.state === "done") ? "All done" : "");
}
