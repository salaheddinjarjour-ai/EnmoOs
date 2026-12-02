import { t, tPlural, apart } from "@/i18n";
import type { AgentName, CampaignDto, ChatMessageDto, ProgressEntry } from "@enmo/shared";
import { AGENT_LABEL, AGENT_PROGRESS_VERB } from "@/i18n/shared";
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
  return agents
    .map((agent) =>
      t("{agent} {activity}", {
        agent: AGENT_LABEL[agent],
        activity: AGENT_PROGRESS_VERB[agent],
      }),
    )
    .map(apart)
    .join(" · ");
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

  // Brief: the Manager reads it and may ask its one question.
  const lastTurn = messages.at(-1);
  const brief: TeamStep =
    status === "BRIEFING"
      ? {
          id: "brief",
          label: t("Brief"),
          agents: ["MANAGER"],
          busy: thinking ? ["MANAGER"] : [],
          state: thinking ? "active" : "you",
          note: thinking
            ? t("The Manager is reading your brief")
            : lastTurn?.kind === "CLARIFY"
              ? t("The Manager asked you one question")
              : t("Waiting for your brief"),
        }
      : {
          id: "brief",
          label: t("Brief"),
          agents: ["MANAGER"],
          busy: [],
          state: "done",
          note: t("Brief locked"),
        };

  // Plan: the Manager drafts it with the Strategist's angle, and waits for a human.
  let plan: TeamStep;
  if (status === "BRIEFING") {
    plan = {
      id: "plan",
      label: t("Plan"),
      agents: ["MANAGER", "STRATEGIST"],
      busy: [],
      state: "upcoming",
      note: t("Next: the plan"),
    };
  } else if (status === "PLANNING") {
    plan =
      graph?.status === "PROPOSED" && !thinking
        ? {
            id: "plan",
            label: t("Plan"),
            agents: ["MANAGER", "STRATEGIST"],
            busy: [],
            state: "you",
            note: t("Plan v{version} is waiting for your approval", { version: graph.version }),
          }
        : thinking
          ? {
              id: "plan",
              label: t("Plan"),
              agents: ["MANAGER", "STRATEGIST"],
              busy: ["MANAGER"],
              state: "active",
              note: t("The Manager is drafting the plan"),
            }
          : {
              id: "plan",
              label: t("Plan"),
              agents: ["MANAGER", "STRATEGIST"],
              busy: [],
              state: "you",
              note: t("Tell the Manager what to adjust"),
            };
  } else {
    plan = {
      id: "plan",
      label: t("Plan"),
      agents: ["MANAGER", "STRATEGIST"],
      busy: inFlight(entryOf(entries, "STRATEGIST")) ? ["STRATEGIST"] : [],
      state: inFlight(entryOf(entries, "STRATEGIST")) ? "active" : "done",
      note: graph ? t("Plan v{version} approved", { version: graph.version }) : t("Plan approved"),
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
    label: t("Create##step"),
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
      ? t("Copy, visuals and platform cuts")
      : stuck
        ? t("An agent needs your input")
        : creating.length > 0
          ? doing(creating)
          : created
            ? t("Every post written, rendered and cut")
            : t("Starting work"),
  };

  // Approve: the posts wait on a person.
  const approve: TeamStep = {
    id: "approve",
    label: t("Approve##step"),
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
        ? tPlural(waitingApprovals, {
            one: "{count} post is waiting for you",
            other: "{count} posts are waiting for you",
          })
        : t("Each post is signed off before it goes out"),
  };

  // Publish and learn: the Publisher slots the posts; the Analyst reads the results each Monday.
  // Approved posts are already in their slots while the campaign still reads PRODUCING, and the
  // Publisher's slotting isn't in the progress counts, so "everything approved" means publishing.
  const publisher = entryOf(entries, "PUBLISHER");
  const releasing = status === "ACTIVE" || (status === "PRODUCING" && approve.state === "done");
  const publish: TeamStep = {
    id: "publish",
    label: t("Publish##step"),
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
        ? t("Everything has gone out")
        : releasing
          ? t("Approved posts go out in their slots")
          : t("Scheduled at the best times"),
  };
  const learn: TeamStep = {
    id: "learn",
    label: t("Learn"),
    agents: ["ANALYST"],
    busy: [],
    state: status === "COMPLETED" ? "done" : "upcoming",
    note: t("The Analyst reads the results every Monday"),
  };

  return [brief, plan, create, approve, publish, learn];
}

/** The line under the strip: the first step that is moving or waiting on you. */
export function teamHeadline(steps: readonly TeamStep[]): string {
  const step =
    steps.find((item) => item.state === "you") ?? steps.find((item) => item.state === "active");
  return step?.note ?? (steps.every((item) => item.state === "done") ? t("All done") : "");
}
