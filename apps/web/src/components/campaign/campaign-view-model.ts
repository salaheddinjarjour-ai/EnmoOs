import { intlLocale, t, tList, tMessage, tPlural, apart } from "@/i18n";
import {
  ACTIVITY_MAX_EVENTS,
  Platform,
  PLATFORM_LABEL as SERVER_PLATFORM_LABEL,
  type ActivityEventDto,
  type AgentName,
  type AgentResultDto,
  type AgentResultState,
  type AgentTaskDto,
  type CampaignDecisions,
  type CampaignDto,
  type ChatMessageDto,
  type NamedRef,
  type PipelineAction,
  type PlanMedia,
  type PostDto,
  type PostType,
  type TaskGraphDto,
  type TaskNode,
  type TaskStatus,
} from "@enmo/shared";
import { AGENT_LABEL, PLATFORM_LABEL } from "@/i18n/shared";
import { campaignHref } from "@/components/chat/conversation-model";
import {
  commaList,
  countPlannedAsVideo,
  deliverables,
  isVideoPost,
  outputMix,
  PLAN_STATUS_BADGE,
} from "@/components/chat/plan-model";
import { teamHeadline, teamSteps } from "@/components/chat/team-model";
import { managerThinking } from "@/components/chat/thread-model";
import {
  DELIVERABLE_KIND,
  deliverableStatus,
  studioHref,
  type DeliverableTone,
} from "@/components/lab/lab-model";
import type { PageTool } from "@/lib/context-tools";

/*
 * What a campaign's page shows in its four views (Chat, Plan, Agents, Activity), worked out from
 * what is recorded: the campaign and its conversation, the plan, the posts, the tasks, and the
 * record the API keeps (results and activity). Nothing here guesses: a step that has not happened
 * reads as not done, a stand-in is called a stand-in, and a picture is never called a video.
 * Pure, so it is unit-tested.
 */

/* ── The four views ─────────────────────────────────────────────────────────────────────────── */

export const CAMPAIGN_VIEWS = ["chat", "plan", "agents", "activity"] as const;
export type CampaignView = (typeof CAMPAIGN_VIEWS)[number];

/** The address parameter that names the open view; Chat, the default, has none. */
export const VIEW_PARAM = "view";

export function viewOf(value: string | null | undefined): CampaignView {
  return CAMPAIGN_VIEWS.find((view) => view === value) ?? "chat";
}

/** A search string ("" or "?a=b") with the view set on it; the rest of the address is kept. */
export function viewSearch(search: string, view: CampaignView): string {
  const params = new URLSearchParams(search);
  params.delete(VIEW_PARAM);
  if (view !== "chat") params.set(VIEW_PARAM, view);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

export function campaignViewHref(campaignId: string, view: CampaignView): string {
  return `${campaignHref(campaignId)}${viewSearch("", view)}`;
}

const VIEW_TOOL: Readonly<Record<CampaignView, Pick<PageTool, "label" | "icon">>> = {
  chat: { label: t("Chat"), icon: "chat" },
  plan: { label: t("Plan"), icon: "plan" },
  agents: { label: t("Agents"), icon: "agents" },
  activity: { label: t("Activity"), icon: "activity" },
};

/** What the title of each view is, on the page and in the trail above the campaign's name. */
export const VIEW_TITLE: Readonly<Record<CampaignView, string>> = {
  chat: t("Campaign chat"),
  plan: t("Plan"),
  agents: t("Agent results"),
  activity: t("Activity"),
};

/**
 * The campaign's views as the right rail's tools. Chat takes the place of the Brief's own "Chat"
 * (which opens a new conversation): on a campaign's page, Chat is this campaign's.
 */
export function campaignTools(campaignId: string, view: CampaignView): PageTool[] {
  return CAMPAIGN_VIEWS.map((id) => ({
    id,
    ...VIEW_TOOL[id],
    href: campaignViewHref(campaignId, id),
    active: id === view,
    ...(id === "chat" ? { replaces: "/brief" } : {}),
  }));
}

/* ── The header: one next step ──────────────────────────────────────────────────────────────── */

export type NextStep =
  | { kind: "answer" }
  | { kind: "plan"; version: number }
  | { kind: "attention" }
  | { kind: "posts"; count: number }
  | { kind: "none" };

export interface HeaderState {
  step: NextStep;
  /** The button's words; null when there is nothing for the viewer to do. */
  label: string | null;
  /** One quiet line saying where the campaign stands; "" when there is nothing to say. */
  line: string;
}

export interface HeaderSource {
  campaign: Pick<CampaignDto, "status" | "latestGraph">;
  messages: readonly ChatMessageDto[];
  /** Posts whose open approval round waits on the viewer. */
  waitingApprovals: number;
  /** An agent's work failed or was handed to a person (the results' "needs attention"). */
  needsAttention: boolean;
  now?: number;
}

/** Whether the Manager's newest question still waits for an answer. */
export function questionOpen(messages: readonly ChatMessageDto[]): boolean {
  const asked = messages.findLastIndex((message) => message.kind === "CLARIFY");
  return asked >= 0 && !messages.slice(asked + 1).some((message) => message.role === "USER");
}

/**
 * The one thing the header offers, in this order: answer the Manager's question, review the plan
 * that waits, look at what stopped, review the posts that wait on the viewer. While the team works
 * (or nothing is left to do) there is no button, only the line.
 */
export function headerState({
  campaign,
  messages,
  waitingApprovals,
  needsAttention,
  now,
}: HeaderSource): HeaderState {
  if (campaign.status === "ARCHIVED") {
    return {
      step: { kind: "none" },
      label: null,
      line: t("This campaign is archived. Its posts and plan stay readable; nothing more is made."),
    };
  }
  const line = teamHeadline(teamSteps(campaign, messages, waitingApprovals));
  const thinking = managerThinking(campaign, messages, now);
  if (campaign.status === "BRIEFING" && !thinking && questionOpen(messages)) {
    return { step: { kind: "answer" }, label: t("Answer the question"), line };
  }
  const graph = campaign.latestGraph;
  if (campaign.status === "PLANNING" && graph?.status === "PROPOSED" && !thinking) {
    return { step: { kind: "plan", version: graph.version }, label: t("Review the plan"), line };
  }
  if (needsAttention) {
    return {
      step: { kind: "attention" },
      label: t("See what needs attention"),
      line: t("Some of the work stopped and is waiting for a person"),
    };
  }
  if (waitingApprovals > 0) {
    return {
      step: { kind: "posts", count: waitingApprovals },
      label: tPlural(waitingApprovals, {
        one: "Review {count} post",
        other: "Review {count} posts",
      }),
      line,
    };
  }
  return { step: { kind: "none" }, label: null, line };
}

/* ── The plan ───────────────────────────────────────────────────────────────────────────────── */

type PlanGraph = Pick<TaskGraphDto, "version" | "status" | "approvedBy" | "approvedAt">;

/**
 * Whether the plan's work has started: a person approved it, or (a small plan) it started on its
 * own, with no sign-off on record.
 */
export function planStarted(graph: Pick<TaskGraphDto, "status">): boolean {
  return graph.status === "APPROVED" || graph.status === "COMPLETED";
}

/** What a plan that started with nobody's sign-off is called: no person is ever named for it. */
export const NO_SIGN_OFF = t("Started on its own (no sign-off on record)");

/** "Awaiting approval", "Approved by Sara", "Started on its own (no sign-off on record)". */
export function planStatusLabel(graph: Pick<TaskGraphDto, "status" | "approvedBy">): string {
  if (planStarted(graph)) {
    return graph.approvedBy
      ? t("Approved by {approvedBy}", { approvedBy: graph.approvedBy.name })
      : NO_SIGN_OFF;
  }
  return PLAN_STATUS_BADGE[graph.status].label;
}

/**
 * "5 videos · Instagram, TikTok": what the plan makes and where it goes. Where this server does
 * not join a video's clips, the posts are "planned as video": a video is not promised.
 */
export function planHeadline(
  posts: TaskGraphDto["posts"],
  media: Pick<PlanMedia, "videoOutput">,
): string {
  const mix =
    media.videoOutput === "joined" ? outputMix(posts) : outputMix(posts, countPlannedAsVideo);
  const places = deliverables(posts).map((item) => item.label);
  return [mix, commaList(places)].filter(Boolean).map(apart).join(" · ");
}

/** The note under the plan's title: nothing made yet, or who approved it and when. */
export function planNote(graph: PlanGraph, when: (iso: string) => string): string {
  const date = graph.approvedAt ? when(graph.approvedAt) : null;
  switch (graph.status) {
    case "PROPOSED":
      return t("No campaign media has been made yet");
    case "APPROVED":
    case "COMPLETED":
      if (date === null) return planStatusLabel(graph);
      return graph.approvedBy
        ? t("Approved by {approvedBy} on {date}", { approvedBy: graph.approvedBy.name, date })
        : t("Started on its own (no sign-off on record) on {date}", { date });
    case "SUPERSEDED":
      return t("A newer version replaced this plan");
    case "REJECTED":
      return t("This plan was set aside without being approved");
  }
}

export type PlanPillTone = DeliverableTone | "planned";

export interface PlanRow {
  /** "01", "02", … in the plan's order. */
  number: string;
  ref: string;
  /** The post's angle, as the plan words it. */
  title: string;
  type: PostType;
  platforms: Platform[];
  targetDate: string;
  /** "Planned" before approval; afterwards where the post really stands. Null when unknown. */
  pill: { label: string; tone: PlanPillTone } | null;
}

/** What the plan delivers, one row per planned post. */
export function planRows(
  graph: Pick<TaskGraphDto, "status" | "posts">,
  posts: readonly PostDto[] | undefined,
): PlanRow[] {
  const made = new Map((posts ?? []).map((post) => [post.ref, post]));
  return graph.posts.map((planned, index) => {
    const post = made.get(planned.ref);
    const pill: PlanRow["pill"] = planStarted(graph)
      ? post
        ? deliverableStatus(post)
        : null
      : graph.status === "PROPOSED"
        ? { label: t("Planned"), tone: "planned" }
        : { label: t("Not made"), tone: "planned" };
    return {
      number: String(index + 1).padStart(2, "0"),
      ref: planned.ref,
      title: planned.angle,
      type: planned.type,
      platforms: planned.platforms,
      targetDate: planned.targetDate,
      pill,
    };
  });
}

/** The order the kinds of work run in when nothing else says so. */
const ACTION_ORDER: readonly PipelineAction[] = ["strategy", "write", "direct", "adapt", "qa"];

const STEP_NAME: Readonly<Record<PipelineAction, string>> = {
  strategy: t("Strategy"),
  write: t("Writing"),
  direct: t("Shots"),
  adapt: t("Platform versions"),
  qa: t("Check"),
};

const STEP_WHAT: Readonly<Record<PipelineAction, string>> = {
  strategy: t("The angles and hooks for the whole campaign"),
  write: t("The caption and script of each post"),
  direct: t("The pictures and video shots of each post"),
  adapt: t("Each post fitted to the platforms it goes to"),
  qa: t("Every post checked before it reaches you"),
};

export interface ProductionStep {
  action: PipelineAction;
  /** "Writing" */
  name: string;
  what: string;
  agents: AgentName[];
  /** "Copywriter" */
  who: string;
  /** "5 posts", or "The whole campaign" for work that belongs to no single post. */
  scope: string;
}

type PlanNode = Pick<TaskNode, "id" | "agent" | "action" | "postRef" | "deps">;

/**
 * The plan's kinds of work in the order it runs them: a kind of work comes after every kind its
 * tasks wait for. Only the kinds the plan has are listed.
 */
export function productionSteps(nodes: readonly PlanNode[]): ProductionStep[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const depths = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (id: string): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const node = byId.get(id);
    // A task the plan doesn't have, or one that waits on itself, adds nothing.
    if (!node || visiting.has(id)) return 0;
    visiting.add(id);
    const depth = node.deps.reduce((most, dep) => Math.max(most, depthOf(dep) + 1), 0);
    visiting.delete(id);
    depths.set(id, depth);
    return depth;
  };

  const actions = ACTION_ORDER.filter((action) => nodes.some((node) => node.action === action));
  const rank = new Map(
    actions.map((action) => [
      action,
      Math.max(...nodes.filter((node) => node.action === action).map((node) => depthOf(node.id))),
    ]),
  );
  return [...actions]
    .sort(
      (a, b) => rank.get(a)! - rank.get(b)! || ACTION_ORDER.indexOf(a) - ACTION_ORDER.indexOf(b),
    )
    .map((action) => {
      const mine = nodes.filter((node) => node.action === action);
      const agents = [...new Set(mine.map((node) => node.agent))];
      const posts = new Set(mine.flatMap((node) => (node.postRef === null ? [] : [node.postRef])));
      return {
        action,
        name: STEP_NAME[action],
        what: STEP_WHAT[action],
        agents,
        who: tList(agents.map((agent) => AGENT_LABEL[agent])),
        scope:
          posts.size > 0
            ? tPlural(posts.size, { one: "{count} post", other: "{count} posts" })
            : t("The whole campaign"),
      };
    });
}

/** "Strategy → writing → shots → platform versions → check" */
export function orderLine(steps: readonly ProductionStep[]): string {
  const names = steps.map((step, index) => (index === 0 ? step.name : step.name.toLowerCase()));
  if (names.length === 0) return "";
  return names.reduce((before, next) => t("{before} → {next}", { before, next }));
}

function renderedBy(provider: string): string {
  if (!provider) return t("Rendered on this server by the renderer");
  return t("Rendered on this server by {provider}", {
    provider: provider.charAt(0).toUpperCase() + provider.slice(1),
  });
}

/**
 * What the plan's media comes out as on this server, a line per kind, then who renders it. A post
 * planned as video is only called a video where its clips are joined into one. No price: none is
 * recorded.
 */
export function mediaLines(media: PlanMedia): string[] {
  const lines: string[] = [];
  const videos = media.videoPosts;
  if (videos > 0) {
    switch (media.videoOutput) {
      case "joined":
        lines.push(
          tPlural(videos, {
            one: "{count} video: its clips are joined into one video",
            other: "{count} videos: their clips are joined into one video each",
          }),
        );
        break;
      case "first_clip":
        lines.push(
          tPlural(videos, {
            one: "{count} post planned as video: no video assembler is set up on this server, so it comes out as its first clip only",
            other:
              "{count} posts planned as video: no video assembler is set up on this server, so each comes out as its first clip only",
          }),
        );
        break;
      case "stills":
        lines.push(
          tPlural(videos, {
            one: "{count} post planned as video: this server's provider renders no video, so it comes out as still pictures",
            other:
              "{count} posts planned as video: this server's provider renders no video, so they come out as still pictures",
          }),
        );
        break;
    }
  }
  if (media.imagePosts > 0) {
    lines.push(
      tPlural(media.imagePosts, {
        one: "{count} image post: one or more pictures each",
        other: "{count} image posts: one or more pictures each",
      }),
    );
  }
  if (lines.length === 0) return [t("This plan has no pictures or video to render")];
  lines.push(renderedBy(media.provider));
  return lines;
}

/** Said next to the media line on a test server. */
export const STAND_IN_MEDIA_NOTE = t(
  "This is a test server: pictures and video are stand-ins, not real renders.",
);

export interface GateRow {
  id: "media" | "publishing" | "client";
  label: string;
  value: string;
  /** Where the value leads (the client's page). */
  href: string | null;
}

/** Whether the pictures and video have been started, and by whose leave. */
function mediaStart(graph: PlanGraph, when: (iso: string) => string): string {
  if (!planStarted(graph)) {
    return graph.status === "PROPOSED"
      ? t("Not started until you approve this plan")
      : t("Not started: this plan was not approved");
  }
  const date = graph.approvedAt ? when(graph.approvedAt) : null;
  if (graph.approvedBy) {
    return date === null
      ? t("Started after approval")
      : t("Started after approval on {date}", { date });
  }
  return date === null
    ? t("Started without a sign-off")
    : t("Started on {date} without a sign-off", { date });
}

/** What approving the plan starts, and what still needs its own approval afterwards. */
export function gateRows(
  graph: PlanGraph,
  client: NamedRef | null,
  when: (iso: string) => string,
): GateRow[] {
  return [
    { id: "media", label: t("Images and video"), value: mediaStart(graph, when), href: null },
    {
      id: "publishing",
      label: t("Publishing"),
      value: t("Every post needs its own approval before it can be scheduled"),
      href: null,
    },
    {
      id: "client",
      label: t("Client profile"),
      value: client?.name ?? t("Client to be confirmed"),
      href: client ? `/clients/${encodeURIComponent(client.id)}` : null,
    },
  ];
}

/* ── The deliverables tracker ───────────────────────────────────────────────────────────────── */

/**
 * Where one step of a post stands. "done" and "working" come only from a recorded task or file;
 * "you" waits on the viewer; "stuck" stopped and needs a person; "limited" is there but is not
 * the finished thing (a stand-in, or one clip where a joined video was meant).
 */
export type TrackerState = "done" | "working" | "todo" | "stuck" | "you" | "limited";

export interface TrackerStep {
  id: "written" | "shots" | "assembled" | "checked" | "approval";
  /** The step's words as they stand now: "Written", "Not written yet", "Writing now". */
  text: string;
  state: TrackerState;
}

export interface TrackerRow {
  postId: string;
  ref: string;
  /** The post's hook, else its angle, else what kind of post it is. */
  title: string;
  type: PostType;
  platforms: Platform[];
  /** The post's visuals are the test server's stand-ins. */
  standIn: boolean;
  steps: TrackerStep[];
  /** The post in EnmoLab. */
  href: string;
}

type TaskStand = "todo" | "held" | "working" | "done" | "stuck";

const TASK_STAND: Readonly<Record<TaskStatus, TaskStand | null>> = {
  PENDING: "todo",
  QUEUED: "todo",
  RUNNING: "working",
  WAITING: "working",
  SUCCEEDED: "done",
  ESCALATED: "stuck",
  FAILED: "stuck",
  // Held until the day's AI allowance resets: nothing is happening to it.
  BLOCKED_BUDGET: "held",
  CANCELLED: null,
};

/** How a task's stand shows: held work is not done, and says why. */
const STAND_STATE: Readonly<Record<TaskStand, TrackerState>> = {
  todo: "todo",
  held: "todo",
  working: "working",
  done: "done",
  stuck: "stuck",
};

type TrackerTask = Pick<
  AgentTaskDto,
  "postId" | "action" | "status" | "revision" | "createdAt" | "nodeKey"
>;

/** The newest task of each kind of work for a post (a revision replaces the task it revises). */
function newestTasks(
  postId: string,
  tasks: readonly TrackerTask[],
): Map<PipelineAction, TrackerTask> {
  const newest = new Map<PipelineAction, TrackerTask>();
  for (const task of tasks) {
    if (task.postId !== postId || task.status === "CANCELLED") continue;
    const kept = newest.get(task.action);
    if (
      !kept ||
      task.revision > kept.revision ||
      (task.revision === kept.revision && task.createdAt > kept.createdAt)
    ) {
      newest.set(task.action, task);
    }
  }
  return newest;
}

function standOf(task: TrackerTask | undefined): TaskStand | null {
  return task ? TASK_STAND[task.status] : null;
}

const WRITTEN: Readonly<Record<TaskStand, string>> = {
  done: t("Written"),
  working: t("Writing now"),
  todo: t("Not written yet"),
  held: t("Not written: waiting for today's AI allowance"),
  stuck: t("Writing stopped"),
};

const CHECKED: Readonly<Record<TaskStand, string>> = {
  done: t("Checked"),
  working: t("Being checked now"),
  todo: t("Not checked yet"),
  held: t("Not checked: waiting for today's AI allowance"),
  stuck: t("The check stopped"),
};

type TrackerPost = Pick<
  PostDto,
  | "id"
  | "ref"
  | "type"
  | "platforms"
  | "hook"
  | "angle"
  | "status"
  | "approved"
  | "placeholderVisuals"
  | "currentAssets"
  | "variants"
  | "currentApproval"
>;

/** How many of a post's takes are there, or null while none has been asked for. */
function shotsCounted(post: TrackerPost): string | null {
  const total = post.currentAssets.length;
  if (total === 0) return null;
  const ready = post.currentAssets.filter((take) => take.status === "READY").length;
  const failed = post.currentAssets.filter((take) => take.status === "FAILED").length;
  if (post.placeholderVisuals) {
    return failed > 0
      ? t("Shots: {ready} of {total} stand-ins drawn, {failed} failed", { ready, total, failed })
      : t("Shots: {ready} of {total} stand-ins drawn", { ready, total });
  }
  return failed > 0
    ? t("Shots: {ready} of {total} rendered, {failed} failed", { ready, total, failed })
    : t("Shots: {ready} of {total} rendered", { ready, total });
}

function shotsStep(
  post: TrackerPost,
  task: TrackerTask | undefined,
  stand: TaskStand,
): TrackerStep {
  const counted = shotsCounted(post);
  switch (stand) {
    case "done":
      return {
        id: "shots",
        text: counted ?? t("Shots planned"),
        state: post.placeholderVisuals && counted !== null ? "limited" : "done",
      };
    case "working":
      // WAITING is the task waiting for its renders; RUNNING is the shot list being planned.
      return {
        id: "shots",
        text: (task?.status === "WAITING" ? counted : null) ?? t("Shots being planned now"),
        state: "working",
      };
    case "stuck":
      return { id: "shots", text: t("The shots stopped"), state: "stuck" };
    case "held":
      return { id: "shots", text: t("No shots: waiting for today's AI allowance"), state: "todo" };
    case "todo":
      return { id: "shots", text: t("No shots yet"), state: "todo" };
  }
}

/**
 * The video of a post planned as video. A file joined from every scene is "Assembled"; the first
 * clip alone, or still pictures, are said to be only that; anything made from stand-ins is a
 * test, whatever made it; and nothing here ever reads as a finished video while the pictures are
 * stand-ins.
 */
function assembledStep(
  post: TrackerPost,
  adapt: TaskStand | null,
  videoOutput: PlanMedia["videoOutput"] | undefined,
): TrackerStep {
  const videos = post.variants.flatMap((variant) => (variant.video ? [variant.video] : []));
  if (videos.length === 0) {
    // The failure as recorded on the post's platform version.
    if (post.variants.some((variant) => variant.videoFailed)) {
      return { id: "assembled", text: t("The video couldn't be assembled"), state: "stuck" };
    }
    // No failure is recorded: the step that makes the video stopped before it got that far.
    if (adapt === "stuck") {
      return { id: "assembled", text: t("Stopped before a video was made"), state: "stuck" };
    }
    if (adapt === "working") {
      return { id: "assembled", text: t("Being put together now"), state: "working" };
    }
    return { id: "assembled", text: t("Not assembled yet"), state: "todo" };
  }
  const joined = videos.every((video) => video.assembler !== "noop");
  if (post.placeholderVisuals) {
    return {
      id: "assembled",
      text: joined
        ? t("Test video made from stand-in pictures")
        : t("Stand-in picture, not a video"),
      state: "limited",
    };
  }
  if (joined) return { id: "assembled", text: t("Assembled"), state: "done" };
  return {
    id: "assembled",
    text:
      videoOutput === "stills"
        ? t("Still pictures, not a video")
        : t("First clip only, the scenes are not joined"),
    state: "limited",
  };
}

function approvalStep(post: TrackerPost): TrackerStep {
  const round = post.currentApproval;
  if (round?.status === "PENDING" && post.status === "PENDING_APPROVAL") {
    return round.canDecide
      ? { id: "approval", text: t("Waiting for your approval"), state: "you" }
      : {
          id: "approval",
          text: round.stepName
            ? t("Waiting for {stepName}", { stepName: round.stepName })
            : t("Waiting for another approver"),
          state: "todo",
        };
  }
  if (post.approved) {
    return {
      id: "approval",
      text: post.placeholderVisuals ? t("Approved (test stand-ins)") : t("Approved"),
      state: post.placeholderVisuals ? "limited" : "done",
    };
  }
  if (post.status === "CHANGES_REQUESTED" || round?.status === "CHANGES_REQUESTED") {
    return { id: "approval", text: t("Changes asked"), state: "working" };
  }
  return { id: "approval", text: t("Not sent for approval yet"), state: "todo" };
}

function refOrder(ref: string): number {
  const number = /^p(\d+)$/.exec(ref)?.[1];
  return number === undefined ? Number.MAX_SAFE_INTEGER : Number(number);
}

/**
 * One row per post of the campaign, each with its steps: written, shots, assembled (a video
 * post), checked, approval. A kind of work the plan doesn't have for the post has no step.
 */
export function trackerRows(
  posts: readonly TrackerPost[],
  tasks: readonly TrackerTask[],
  /** What a post planned as video comes out as on this server (the plan's media), when known. */
  videoOutput?: PlanMedia["videoOutput"],
): TrackerRow[] {
  return [...posts]
    .sort((a, b) => refOrder(a.ref) - refOrder(b.ref) || a.ref.localeCompare(b.ref))
    .map((post) => {
      const mine = newestTasks(post.id, tasks);
      const steps: TrackerStep[] = [];
      const write = standOf(mine.get("write"));
      if (write) steps.push({ id: "written", text: WRITTEN[write], state: STAND_STATE[write] });
      const direct = standOf(mine.get("direct"));
      if (direct) steps.push(shotsStep(post, mine.get("direct"), direct));
      if (isVideoPost(post.type) && (direct || post.variants.length > 0)) {
        steps.push(assembledStep(post, standOf(mine.get("adapt")), videoOutput));
      }
      const qa = standOf(mine.get("qa"));
      if (qa) steps.push({ id: "checked", text: CHECKED[qa], state: STAND_STATE[qa] });
      steps.push(approvalStep(post));
      return {
        postId: post.id,
        ref: post.ref,
        title: post.hook?.trim() || post.angle?.trim() || DELIVERABLE_KIND[post.type],
        type: post.type,
        platforms: post.platforms,
        standIn: post.placeholderVisuals,
        steps,
        href: studioHref(post.id),
      };
    });
}

/** What a step's state is called, for a reader who cannot see its mark. */
export const TRACKER_STATE_LABEL: Readonly<Record<TrackerState, string>> = {
  done: t("done"),
  working: t("happening now"),
  todo: t("not done"),
  stuck: t("stopped"),
  you: t("waiting on you"),
  limited: t("not the finished thing"),
};

/* ── The record's own lines ─────────────────────────────────────────────────────────────────── */

const PLATFORM_BY_SERVER_NAME = new Map<string, string>(
  Platform.options.map((platform) => [SERVER_PLATFORM_LABEL[platform], PLATFORM_LABEL[platform]]),
);

/**
 * The second line of a finished piece of work: the agent's own words, which stay as written, or
 * the platforms a post was cut for ("Instagram · TikTok"), which have names in the app's language.
 */
export function outputDetail(detail: string): string {
  const names = detail.split(" · ").map((part) => PLATFORM_BY_SERVER_NAME.get(part));
  return names.every((name) => name !== undefined) ? names.map(apart).join(" · ") : detail;
}

/**
 * An event's second line. A finished task's says what it made, in the server's words, and then
 * what it holds, in the agent's ("Script: 4 scenes, 20 seconds. Fresh every morning…"); every
 * other event's is one or two sentences of the server's.
 */
export function activityDetail(event: Pick<ActivityEventDto, "kind" | "detail">): string | null {
  const { detail } = event;
  if (detail === null) return null;
  if (event.kind !== "task_finished") {
    return detail
      .split(/(?<=\.) /)
      .map(tMessage)
      .join(" ");
  }
  const end = detail.indexOf(". ");
  if (end < 0) return tMessage(detail);
  return `${tMessage(detail.slice(0, end))}. ${outputDetail(detail.slice(end + 2))}`;
}

/* ── Agent results ──────────────────────────────────────────────────────────────────────────── */

export type PillTone = "neutral" | "muted" | "positive" | "warning";

export const AGENT_STATE_PILL: Readonly<
  Record<AgentResultState, { label: string; tone: PillTone }>
> = {
  waiting: { label: t("Waiting"), tone: "muted" },
  working: { label: t("Working"), tone: "neutral" },
  done: { label: t("Finished"), tone: "positive" },
  needs_attention: { label: t("Needs attention"), tone: "warning" },
  // The campaign was archived with this agent's work unfinished.
  stopped: { label: t("Stopped"), tone: "muted" },
};

/** "3 of 5 agents finished": only an agent whose every task is done counts. */
export function finishedLine(agents: readonly Pick<AgentResultDto, "state">[]): string {
  const finished = agents.filter((agent) => agent.state === "done").length;
  return tPlural(
    agents.length,
    {
      one: "{finished} of {count} agent finished",
      other: "{finished} of {count} agents finished",
    },
    { finished },
  );
}

/** "3 of 5 done" */
export function agentCount(agent: Pick<AgentResultDto, "done" | "total">): string {
  return t("{done} of {total} done", { done: agent.done, total: agent.total });
}

/** What holds an agent's unfinished work up, each said only when it is so. */
export function agentHolds(
  agent: Pick<AgentResultDto, "stuck" | "waitingForBudget" | "cancelled">,
): string[] {
  return [
    agent.stuck > 0 ? t("{count} handed to a person", { count: agent.stuck }) : null,
    agent.waitingForBudget > 0
      ? t("{count} waiting for today's AI allowance", { count: agent.waitingForBudget })
      : null,
    agent.cancelled > 0
      ? t("{count} stopped when the campaign was archived", { count: agent.cancelled })
      : null,
  ].filter((line): line is string => line !== null);
}

/** How many of an agent's outputs show before "Show all". */
export const OUTPUTS_SHOWN = 5;

export function shownOutputs<T>(outputs: readonly T[], all: boolean): T[] {
  return all ? [...outputs] : outputs.slice(0, OUTPUTS_SHOWN);
}

export function needsAttention(agents: readonly Pick<AgentResultDto, "state">[]): boolean {
  return agents.some((agent) => agent.state === "needs_attention");
}

export interface DecisionGroup {
  id: "assumptions" | "sentBack" | "learnings";
  title: string;
  items: { postRef: string | null; text: string }[];
}

/** What was decided along the way, each group only when it has something recorded. */
export function decisionGroups(decisions: CampaignDecisions): DecisionGroup[] {
  const groups: DecisionGroup[] = [
    {
      id: "assumptions",
      title: t("What the Manager assumed"),
      items: decisions.assumptions.map((text) => ({ postRef: null, text })),
    },
    {
      id: "sentBack",
      title: t("What the check sent back for another pass"),
      items: decisions.sentBack.map((item) => ({ postRef: item.postRef, text: item.problem })),
    },
    {
      id: "learnings",
      title: t("Earlier findings acted on"),
      items:
        decisions.learningsApplied > 0
          ? [
              {
                postRef: null,
                text: tPlural(decisions.learningsApplied, {
                  one: "{count} earlier finding about this client was recorded as applied in this campaign",
                  other:
                    "{count} earlier findings about this client were recorded as applied in this campaign",
                }),
              },
            ]
          : [],
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}

/* ── Activity ───────────────────────────────────────────────────────────────────────────────── */

export type ActivityOrder = "newest" | "oldest";

function timeFormat(timeZone: string | undefined): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(intlLocale("en-GB"), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone,
  });
}

function dayKeyFormat(timeZone: string | undefined): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(intlLocale("en-GB"), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone,
  });
}

function dayLabelFormat(timeZone: string | undefined): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(intlLocale("en-GB"), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone,
  });
}

/*
 * Both are put together from the formatter's parts: the punctuation a locale puts between them
 * differs from one browser's data to the next, and a day's key has to be the same everywhere.
 */
function partsOf(format: Intl.DateTimeFormat, at: Date): Record<string, string> {
  return Object.fromEntries(format.formatToParts(at).map((part) => [part.type, part.value]));
}

/** "2026-11-05" */
function dayKeyOf(format: Intl.DateTimeFormat, at: Date): string {
  const { year, month, day } = partsOf(format, at);
  return `${year}-${month}-${day}`;
}

/** "Thu, 5 Nov 2026" */
function dayLabelOf(format: Intl.DateTimeFormat, at: Date): string {
  const { weekday, day, month, year } = partsOf(format, at);
  return t("{weekday}, {day} {month} {year}", { weekday, day, month, year });
}

/** "took 4 s" without the "took": "less than a second", "4 s", "2 min 5 s", "1 h 3 min". */
export function durationText(durationMs: number | null): string | null {
  if (durationMs === null) return null;
  if (durationMs < 1000) return t("less than a second");
  const seconds = Math.round(durationMs / 1000);
  if (seconds < 60) return t("{seconds} s", { seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const rest = seconds - minutes * 60;
    return rest > 0
      ? t("{minutes} min {rest} s", { minutes, rest })
      : t("{minutes} min", { minutes });
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes - hours * 60;
  return rest > 0 ? t("{hours} h {rest} min", { hours, rest }) : t("{hours} h", { hours });
}

/** Who an event is about: the agent whose work it is, else the person, else the system. */
export function whoOf(event: Pick<ActivityEventDto, "agent" | "actor">): string {
  if (event.agent) return AGENT_LABEL[event.agent];
  return event.actor?.name ?? t("The system");
}

export interface ActivityRow {
  event: ActivityEventDto;
  /** "14:03:27", in the viewer's zone. */
  time: string;
  /** "4 s" for a finished task; null otherwise. */
  duration: string | null;
}

export interface ActivityDay {
  /** "2026-11-05" */
  key: string;
  /** "Thu, 5 Nov 2026" */
  label: string;
  rows: ActivityRow[];
}

/**
 * The events in the order asked for, cut into days (the viewer's days, unless a zone is given),
 * so a divider shows where the day changes. The API sends them oldest first and, where two share
 * a moment, cause before effect: that order is kept as it is, and "newest first" is the same list
 * turned around, never a second sort.
 */
export function activityDays(
  events: readonly ActivityEventDto[],
  order: ActivityOrder,
  timeZone?: string,
): ActivityDay[] {
  const ordered = order === "oldest" ? [...events] : [...events].reverse();
  const time = timeFormat(timeZone);
  const dayKey = dayKeyFormat(timeZone);
  const dayLabel = dayLabelFormat(timeZone);
  const days: ActivityDay[] = [];
  for (const event of ordered) {
    const at = new Date(event.at);
    const key = dayKeyOf(dayKey, at);
    let day = days.at(-1);
    if (!day || day.key !== key) {
      day = { key, label: dayLabelOf(dayLabel, at), rows: [] };
      days.push(day);
    }
    day.rows.push({ event, time: time.format(at), duration: durationText(event.durationMs) });
  }
  return days;
}

/** "Thu, 5 Nov 2026, 14:03:27" */
export function whenOf(iso: string, timeZone?: string): string {
  const at = new Date(iso);
  return t("{day}, {time}", {
    day: dayLabelOf(dayLabelFormat(timeZone), at),
    time: timeFormat(timeZone).format(at),
  });
}

/** Whether an event has a task behind it whose full record the drawer can open. */
export function recordOf(
  event: Pick<ActivityEventDto, "agent" | "taskId">,
): { agent: AgentName; taskId: string } | null {
  return event.agent && event.taskId ? { agent: event.agent, taskId: event.taskId } : null;
}

export const TRUNCATED_NOTE = t("Showing the newest {count} events.", {
  count: ACTIVITY_MAX_EVENTS,
});

/** The points where a person decides, as they stand now. */
export function humanGates(
  graph: Pick<TaskGraphDto, "status" | "approvedBy"> | null,
  posts: readonly Pick<PostDto, "approved">[] | undefined,
): string[] {
  const plan = !graph
    ? t("No plan yet")
    : planStarted(graph)
      ? graph.approvedBy
        ? t("Plan approved by {approvedBy}", { approvedBy: graph.approvedBy.name })
        : t("Plan started on its own (no sign-off on record)")
      : graph.status === "PROPOSED"
        ? t("Plan waiting for approval")
        : t("Plan not approved");
  const gates = [plan];
  if (posts && posts.length > 0) {
    const approved = posts.filter((post) => post.approved).length;
    gates.push(
      tPlural(
        posts.length,
        {
          one: "{approved} of {count} post approved",
          other: "{approved} of {count} posts approved",
        },
        { approved },
      ),
    );
  }
  gates.push(t("Each post needs its own approval before it is scheduled"));
  return gates;
}
