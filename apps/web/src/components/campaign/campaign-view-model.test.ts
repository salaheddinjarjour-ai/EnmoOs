import type {
  ActivityEventDto,
  AgentResultDto,
  AgentTaskDto,
  CampaignDto,
  ChatMessageDto,
  PlanMedia,
  PostDto,
  PostVariantDto,
  ProgressEntry,
  TaskGraphDto,
  TaskNode,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  activityDays,
  AGENT_STATE_PILL,
  agentCount,
  agentHolds,
  campaignTools,
  campaignViewHref,
  decisionGroups,
  durationText,
  finishedLine,
  gateRows,
  headerState,
  humanGates,
  mediaLines,
  needsAttention,
  NO_SIGN_OFF,
  orderLine,
  planHeadline,
  planNote,
  planRows,
  planStatusLabel,
  productionSteps,
  questionOpen,
  recordOf,
  shownOutputs,
  trackerRows,
  TRUNCATED_NOTE,
  viewOf,
  viewSearch,
  whenOf,
  whoOf,
} from "./campaign-view-model";

const AT = "2027-02-01T10:00:00.000Z";

/* ── fixtures ───────────────────────────────────────────────────────────────────────────────── */

type Campaign = Pick<CampaignDto, "status" | "latestGraph">;

function message(id: string, role: ChatMessageDto["role"]) {
  return {
    id,
    threadId: "t1",
    role,
    agent: role === "AGENT" ? ("MANAGER" as const) : null,
    author: role === "USER" ? { id: "u1", name: "Sara" } : null,
    content: id,
    createdAt: AT,
    updatedAt: AT,
  };
}

const said = (id: string): ChatMessageDto => ({
  ...message(id, "USER"),
  kind: "TEXT",
  payload: null,
});
const told = (id: string): ChatMessageDto => ({
  ...message(id, "AGENT"),
  kind: "TEXT",
  payload: null,
});
const asked = (id: string): ChatMessageDto => ({
  ...message(id, "AGENT"),
  kind: "CLARIFY",
  payload: {
    question: "Which platforms, and when?",
    missing: ["platforms", "window"],
    draft: {
      clientId: null,
      title: null,
      objective: null,
      productFocus: null,
      audience: null,
      keyMessages: null,
      platforms: null,
      postCount: null,
      postMix: null,
      window: null,
      cadenceNotes: null,
      constraints: null,
      assumptions: null,
    },
  },
});
const planned = (id: string): ChatMessageDto => ({
  ...message(id, "AGENT"),
  kind: "PLAN",
  payload: { graphId: "g1", version: 1 },
});

function entry(agent: ProgressEntry["agent"], counts: Partial<ProgressEntry>): ProgressEntry {
  return { agent, done: 0, total: 5, running: 0, waiting: 0, escalated: 0, blocked: 0, ...counts };
}
const progress = (...aggregate: ProgressEntry[]): ChatMessageDto => ({
  ...message("progress", "AGENT"),
  kind: "PROGRESS",
  payload: { graphId: "g1", line: "", aggregate },
});

const proposed: Campaign = {
  status: "PLANNING",
  latestGraph: { id: "g1", version: 1, status: "PROPOSED" },
};
const producing: Campaign = {
  status: "PRODUCING",
  latestGraph: { id: "g1", version: 1, status: "APPROVED" },
};

function plannedPost(ref: string, overrides: Partial<TaskGraphDto["posts"][number]> = {}) {
  return {
    ref,
    type: "REEL" as const,
    platforms: ["INSTAGRAM" as const, "TIKTOK" as const],
    targetDate: "2027-03-01",
    angle: `Angle of ${ref}`,
    pillarHint: null,
    ...overrides,
  };
}

const JOINED: PlanMedia = {
  videoPosts: 5,
  imagePosts: 0,
  provider: "higgsfield",
  standIn: false,
  videoOutput: "joined",
};

function node(
  id: string,
  action: TaskNode["action"],
  postRef: string | null,
  deps: string[],
): TaskNode {
  const agent = {
    strategy: "STRATEGIST",
    write: "COPYWRITER",
    direct: "VISUAL_DIRECTOR",
    adapt: "ADAPTER",
    qa: "MANAGER",
  }[action] as TaskNode["agent"];
  return { id, agent, action, postRef, deps, instructions: null };
}

/** The plan the mock Manager writes: one strategy task, then a chain per post. */
function chain(posts: readonly string[]): TaskNode[] {
  const nodes: TaskNode[] = [node("n1", "strategy", null, [])];
  let next = 2;
  for (const ref of posts) {
    const [write, direct, adapt, qa] = [next, next + 1, next + 2, next + 3].map((n) => `n${n}`);
    nodes.push(
      node(write!, "write", ref, ["n1"]),
      node(direct!, "direct", ref, [write!]),
      node(adapt!, "adapt", ref, [direct!]),
      node(qa!, "qa", ref, [adapt!]),
    );
    next += 4;
  }
  return nodes;
}

type Graph = Pick<
  TaskGraphDto,
  "version" | "status" | "approvedBy" | "approvedAt" | "posts" | "nodes" | "media"
>;

function graph(overrides: Partial<Graph> = {}): Graph {
  const refs = ["p1", "p2", "p3", "p4", "p5"];
  return {
    version: 1,
    status: "PROPOSED",
    approvedBy: null,
    approvedAt: null,
    posts: refs.map((ref) => plannedPost(ref)),
    nodes: chain(refs),
    media: JOINED,
    ...overrides,
  };
}

const day = (iso: string) => `day(${iso.slice(0, 10)})`;

function task(overrides: Partial<AgentTaskDto> = {}): AgentTaskDto {
  return {
    id: "k1",
    graphId: "g1",
    nodeKey: "n2",
    agent: "COPYWRITER",
    action: "write",
    postId: "post1",
    postRef: "p1",
    dependsOn: [],
    status: "PENDING",
    revision: 0,
    contractAttempts: 0,
    feedback: null,
    error: null,
    queuedAt: null,
    startedAt: null,
    finishedAt: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

/** The four tasks of one post, each at the status given. */
function tasksOf(
  postId: string,
  statuses: Partial<Record<AgentTaskDto["action"], AgentTaskDto["status"]>>,
): AgentTaskDto[] {
  return Object.entries(statuses).map(([action, status]) =>
    task({
      id: `${postId}-${action}`,
      postId,
      action: action as AgentTaskDto["action"],
      status,
    }),
  );
}

function take(status: PostDto["currentAssets"][number]["status"], id = "a1") {
  return {
    id,
    kind: "VIDEO" as const,
    status,
    version: 1,
    shotId: "s1",
    sceneIndex: 0,
    slideIndex: null,
    url: status === "READY" ? "https://files.example/a1.png" : null,
    posterUrl: null,
    mimeType: status === "READY" ? "image/png" : null,
    width: 1080,
    height: 1920,
    durationSec: 5,
  };
}

function variant(assembler: "noop" | "ffmpeg" | "remotion" | null): PostVariantDto {
  return {
    id: "v1",
    platform: "INSTAGRAM",
    format: "VERTICAL_9_16",
    caption: "Caption",
    hashtags: [],
    videoFailed: false,
    frames: [],
    video:
      assembler === null
        ? null
        : {
            url: "https://files.example/v1.mp4",
            posterUrl: null,
            assembler,
            composition: null,
            durationSec: 15,
            overlaysBurned: assembler !== "noop",
          },
    design: null,
    history: [],
    publishStatus: null,
  };
}

function post(overrides: Partial<PostDto> = {}): PostDto {
  return {
    id: "post1",
    campaignId: "c1",
    clientId: "cl1",
    ref: "p1",
    type: "REEL",
    platforms: ["INSTAGRAM", "TIKTOK"],
    status: "DRAFTING",
    column: "DRAFT",
    pill: "PLANNING",
    approved: false,
    failed: false,
    targetDate: "2027-03-01",
    pillar: null,
    angle: "Iced line, poured slow",
    hook: null,
    copy: null,
    currentAssets: [],
    placeholderVisuals: false,
    humanEditCount: 0,
    editable: false,
    revision: 0,
    needsAttention: false,
    attentionReason: null,
    qaNotes: null,
    approvedAt: null,
    liveAt: null,
    publishing: [],
    variants: [],
    currentApproval: null,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

const round = (canDecide: boolean, stepName: string | null = null) => ({
  id: "r1",
  round: 1,
  status: "PENDING" as const,
  currentStep: 0,
  stepCount: 1,
  stepName,
  canDecide,
});

function agent(overrides: Partial<AgentResultDto> = {}): AgentResultDto {
  return {
    agent: "COPYWRITER",
    state: "working",
    total: 5,
    done: 2,
    running: 1,
    stuck: 0,
    waitingForBudget: 0,
    cancelled: 0,
    outputs: [],
    ...overrides,
  };
}

function event(
  id: string,
  at: string,
  overrides: Partial<ActivityEventDto> = {},
): ActivityEventDto {
  return {
    id,
    at,
    kind: "task_finished",
    agent: "COPYWRITER",
    actor: null,
    postRef: "p1",
    title: `Event ${id}`,
    detail: null,
    taskId: "k1",
    durationMs: 4000,
    standIn: false,
    ...overrides,
  };
}

/* ── the four views ─────────────────────────────────────────────────────────────────────────── */

describe("the views in the address", () => {
  it("reads the view the address names; anything else is the chat", () => {
    expect(viewOf("plan")).toBe("plan");
    expect(viewOf("agents")).toBe("agents");
    expect(viewOf("activity")).toBe("activity");
    expect(viewOf("chat")).toBe("chat");
    expect(viewOf(null)).toBe("chat");
    expect(viewOf("thread")).toBe("chat");
  });

  it("writes the view into the address, leaving Chat out and the rest alone", () => {
    expect(viewSearch("", "plan")).toBe("?view=plan");
    expect(viewSearch("view=plan", "chat")).toBe("");
    expect(viewSearch("post=p1&view=plan", "activity")).toBe("?post=p1&view=activity");
    expect(viewSearch("post=p1", "chat")).toBe("?post=p1");
    expect(campaignViewHref("c 1", "agents")).toBe("/brief/c%201?view=agents");
    expect(campaignViewHref("c1", "chat")).toBe("/brief/c1");
  });

  it("lists the four views as the rail's tools, the open one current, Chat in the Brief's place", () => {
    const tools = campaignTools("c1", "agents");
    expect(tools.map((tool) => [tool.label, tool.href, tool.active])).toEqual([
      ["Chat", "/brief/c1", false],
      ["Plan", "/brief/c1?view=plan", false],
      ["Agents", "/brief/c1?view=agents", true],
      ["Activity", "/brief/c1?view=activity", false],
    ]);
    expect(tools.map((tool) => tool.replaces)).toEqual(["/brief", undefined, undefined, undefined]);
  });
});

/* ── the header ─────────────────────────────────────────────────────────────────────────────── */

describe("headerState", () => {
  const none = { waitingApprovals: 0, needsAttention: false };

  it("offers the answer while the Manager's question is open", () => {
    const state = headerState({
      campaign: { status: "BRIEFING", latestGraph: null },
      messages: [said("m1"), asked("m2")],
      ...none,
    });
    expect(state.step).toEqual({ kind: "answer" });
    expect(state.label).toBe("Answer the question");
    expect(state.line).toBe("The Manager asked you one question");
  });

  it("has no button once the question is answered and the Manager is reading", () => {
    const messages = [said("m1"), asked("m2"), said("m3")];
    expect(questionOpen(messages)).toBe(false);
    const state = headerState({
      campaign: { status: "BRIEFING", latestGraph: null },
      messages,
      ...none,
    });
    expect(state).toEqual({
      step: { kind: "none" },
      label: null,
      line: "The Manager is reading your brief",
    });
  });

  it("offers the plan while it waits, and not while a new version is being drafted", () => {
    const waiting = headerState({ campaign: proposed, messages: [planned("m1")], ...none });
    expect(waiting.step).toEqual({ kind: "plan", version: 1 });
    expect(waiting.label).toBe("Review the plan");
    expect(waiting.line).toBe("Plan v1 is waiting for your approval");
    // A change request is the team's turn: the Manager is drafting version 2.
    const drafting = headerState({
      campaign: proposed,
      messages: [planned("m1"), said("m2")],
      ...none,
    });
    expect(drafting.step).toEqual({ kind: "none" });
    expect(drafting.label).toBeNull();
    expect(drafting.line).toBe("The Manager is drafting the plan");
  });

  it("shows only what is happening while the team produces", () => {
    const state = headerState({
      campaign: producing,
      messages: [progress(entry("COPYWRITER", { done: 2, running: 1 }))],
      ...none,
    });
    expect(state.step).toEqual({ kind: "none" });
    expect(state.label).toBeNull();
    expect(state.line).toBe("Copywriter writing");
  });

  it("counts the posts that wait on the viewer", () => {
    const messages = [progress(entry("COPYWRITER", { done: 5 }))];
    const many = headerState({
      campaign: producing,
      messages,
      waitingApprovals: 5,
      needsAttention: false,
    });
    expect(many.step).toEqual({ kind: "posts", count: 5 });
    expect(many.label).toBe("Review 5 posts");
    expect(many.line).toBe("5 posts are waiting for you");
    const one = headerState({
      campaign: producing,
      messages,
      waitingApprovals: 1,
      needsAttention: false,
    });
    expect(one.label).toBe("Review 1 post");
  });

  it("puts work that stopped before the posts that wait", () => {
    const state = headerState({
      campaign: producing,
      messages: [progress(entry("COPYWRITER", { done: 4 }))],
      waitingApprovals: 4,
      needsAttention: true,
    });
    expect(state.step).toEqual({ kind: "attention" });
    expect(state.label).toBe("See what needs attention");
    expect(state.line).toBe("Some of the work stopped and is waiting for a person");
  });

  it("has nothing to offer when all is done, or on an archived campaign", () => {
    const done = headerState({
      campaign: { status: "COMPLETED", latestGraph: { id: "g1", version: 1, status: "COMPLETED" } },
      messages: [progress(entry("COPYWRITER", { done: 5 }))],
      ...none,
    });
    expect(done.step).toEqual({ kind: "none" });
    expect(done.label).toBeNull();
    const archived = headerState({
      campaign: { status: "ARCHIVED", latestGraph: null },
      messages: [said("m1"), asked("m2")],
      waitingApprovals: 3,
      needsAttention: true,
    });
    expect(archived.step).toEqual({ kind: "none" });
    expect(archived.label).toBeNull();
    expect(archived.line).toContain("archived");
  });

  it("knows a question is open only until someone answers it", () => {
    expect(questionOpen([said("m1")])).toBe(false);
    expect(questionOpen([said("m1"), asked("m2")])).toBe(true);
    expect(questionOpen([said("m1"), asked("m2"), told("m3")])).toBe(true);
    expect(questionOpen([said("m1"), asked("m2"), said("m3"), told("m4")])).toBe(false);
  });
});

/* ── the plan ───────────────────────────────────────────────────────────────────────────────── */

describe("the plan in words", () => {
  const sara = { id: "u1", name: "Sara" };

  it("says where the plan stands, and never names an approver nobody recorded", () => {
    expect(planStatusLabel(graph())).toBe("Awaiting approval");
    expect(planStatusLabel(graph({ status: "APPROVED", approvedBy: sara }))).toBe(
      "Approved by Sara",
    );
    expect(planStatusLabel(graph({ status: "APPROVED", approvedBy: null }))).toBe(NO_SIGN_OFF);
    expect(planStatusLabel(graph({ status: "COMPLETED", approvedBy: null }))).toBe(NO_SIGN_OFF);
    expect(planStatusLabel(graph({ status: "SUPERSEDED" }))).toBe("Superseded");
    expect(NO_SIGN_OFF).toBe("Started on its own (no sign-off on record)");
  });

  it("notes that nothing is made before approval, then who approved it and when", () => {
    expect(planNote(graph(), day)).toBe("No campaign media has been made yet");
    expect(planNote(graph({ status: "APPROVED", approvedBy: sara, approvedAt: AT }), day)).toBe(
      "Approved by Sara on day(2027-02-01)",
    );
    expect(planNote(graph({ status: "APPROVED", approvedBy: sara }), day)).toBe("Approved by Sara");
    expect(planNote(graph({ status: "APPROVED", approvedBy: null, approvedAt: AT }), day)).toBe(
      "Started on its own (no sign-off on record) on day(2027-02-01)",
    );
    expect(planNote(graph({ status: "SUPERSEDED" }), day)).toBe(
      "A newer version replaced this plan",
    );
    expect(planNote(graph({ status: "REJECTED" }), day)).toBe(
      "This plan was set aside without being approved",
    );
  });

  it("says what the plan makes and where, promising a video only where clips are joined", () => {
    const { posts } = graph();
    expect(planHeadline(posts, { videoOutput: "joined" })).toBe("5 videos · Instagram, TikTok");
    expect(planHeadline(posts, { videoOutput: "first_clip" })).toBe(
      "5 posts planned as video · Instagram, TikTok",
    );
    expect(planHeadline(posts, { videoOutput: "stills" })).toBe(
      "5 posts planned as video · Instagram, TikTok",
    );
    const mixed = [
      plannedPost("p1"),
      plannedPost("p2", { type: "CAROUSEL", platforms: ["INSTAGRAM"] }),
      plannedPost("p3", { type: "STORY", platforms: ["INSTAGRAM"] }),
    ];
    expect(planHeadline(mixed, { videoOutput: "joined" })).toBe(
      "1 video, 1 image post and 1 story · Instagram, TikTok",
    );
  });

  it("numbers what will be delivered, Planned before approval and the post's own state after", () => {
    const before = planRows(graph(), undefined);
    expect(before).toHaveLength(5);
    expect(before.map((row) => row.number)).toEqual(["01", "02", "03", "04", "05"]);
    expect(before[0]).toEqual({
      number: "01",
      ref: "p1",
      title: "Angle of p1",
      type: "REEL",
      platforms: ["INSTAGRAM", "TIKTOK"],
      targetDate: "2027-03-01",
      pill: { label: "Planned", tone: "planned" },
    });

    const approved = graph({ status: "APPROVED" });
    const after = planRows(approved, [
      post({ ref: "p1", status: "DRAFTING" }),
      post({
        id: "post2",
        ref: "p2",
        status: "PENDING_APPROVAL",
        currentApproval: round(true),
        placeholderVisuals: true,
      }),
      post({ id: "post3", ref: "p3", status: "APPROVED", approved: true }),
    ]);
    expect(after.map((row) => row.pill?.label ?? null)).toEqual([
      "Drafting",
      "Test stand-ins, ready to review",
      "Approved",
      // A planned post with no post on record yet says nothing about itself.
      null,
      null,
    ]);
    // Without the posts (still loading), an approved plan claims nothing about them.
    expect(planRows(approved, undefined).every((row) => row.pill === null)).toBe(true);
    expect(planRows(graph({ status: "SUPERSEDED" }), undefined)[0]?.pill).toEqual({
      label: "Not made",
      tone: "planned",
    });
  });
});

describe("productionSteps", () => {
  it("lists the kinds of work in the order the plan runs them, with who does each", () => {
    const steps = productionSteps(graph().nodes);
    expect(steps.map((step) => [step.name, step.who, step.scope])).toEqual([
      ["Strategy", "Strategist", "The whole campaign"],
      ["Writing", "Copywriter", "5 posts"],
      ["Shots", "Visual Director", "5 posts"],
      ["Platform versions", "Adapter", "5 posts"],
      ["Check", "Manager", "5 posts"],
    ]);
    expect(orderLine(steps)).toBe("Strategy → writing → shots → platform versions → check");
  });

  it("lists only the kinds of work the plan has", () => {
    const steps = productionSteps([node("n1", "write", "p1", []), node("n2", "qa", "p1", ["n1"])]);
    expect(steps.map((step) => step.action)).toEqual(["write", "qa"]);
    expect(steps[0]?.scope).toBe("1 post");
    expect(orderLine(steps)).toBe("Writing → check");
    expect(productionSteps([])).toEqual([]);
  });

  it("follows what the tasks wait for, not the order they are written in", () => {
    // The check listed first, and writing that waits on the shots.
    const steps = productionSteps([
      node("n4", "qa", "p1", ["n3"]),
      node("n3", "write", "p1", ["n2"]),
      node("n2", "direct", "p1", []),
    ]);
    expect(steps.map((step) => step.action)).toEqual(["direct", "write", "qa"]);
  });

  it("names every agent that shares a kind of work, and survives a plan that waits on itself", () => {
    const steps = productionSteps([
      { ...node("n1", "qa", "p1", ["n2"]), agent: "MANAGER" },
      { ...node("n2", "qa", "p2", ["n1", "missing"]), agent: "STRATEGIST" },
    ]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ who: "Manager and Strategist", scope: "2 posts" });
  });
});

describe("mediaLines", () => {
  it("calls a post a video only where its clips are joined", () => {
    expect(mediaLines(JOINED)).toEqual([
      "5 videos: their clips are joined into one video each",
      "Rendered on this server by Higgsfield",
    ]);
    expect(mediaLines({ ...JOINED, videoPosts: 1 })[0]).toBe(
      "1 video: its clips are joined into one video",
    );
  });

  it("says what a post planned as video comes out as without an assembler, or without video", () => {
    expect(mediaLines({ ...JOINED, videoOutput: "first_clip" })[0]).toBe(
      "5 posts planned as video: no video assembler is set up on this server, so each comes out as its first clip only",
    );
    expect(
      mediaLines({ ...JOINED, videoOutput: "stills", provider: "mock", standIn: true }),
    ).toEqual([
      "5 posts planned as video: this server's provider renders no video, so they come out as still pictures",
      "Rendered on this server by Mock",
    ]);
    expect(mediaLines({ ...JOINED, videoPosts: 1, videoOutput: "stills" })[0]).toBe(
      "1 post planned as video: this server's provider renders no video, so it comes out as still pictures",
    );
  });

  it("counts image posts on their own line, and prints no price", () => {
    const lines = mediaLines({ ...JOINED, videoPosts: 2, imagePosts: 3 });
    expect(lines).toEqual([
      "2 videos: their clips are joined into one video each",
      "3 image posts: one or more pictures each",
      "Rendered on this server by Higgsfield",
    ]);
    expect(lines.join(" ")).not.toMatch(/[$€£]|\bUSD\b/);
    expect(mediaLines({ ...JOINED, videoPosts: 0, imagePosts: 0 })).toEqual([
      "This plan has no pictures or video to render",
    ]);
  });
});

describe("gateRows", () => {
  const client = { id: "cl 1", name: "Test Cafe" };

  it("says nothing is rendered before approval", () => {
    expect(gateRows(graph(), client, day)).toEqual([
      {
        id: "media",
        label: "Images and video",
        value: "Not started until you approve this plan",
        href: null,
      },
      {
        id: "publishing",
        label: "Publishing",
        value: "Every post needs its own approval before it can be scheduled",
        href: null,
      },
      { id: "client", label: "Client profile", value: "Test Cafe", href: "/clients/cl%201" },
    ]);
  });

  it("dates the start after approval, and says so when nobody signed it off", () => {
    const sara = { id: "u1", name: "Sara" };
    expect(
      gateRows(graph({ status: "APPROVED", approvedBy: sara, approvedAt: AT }), client, day)[0]
        ?.value,
    ).toBe("Started after approval on day(2027-02-01)");
    expect(
      gateRows(graph({ status: "APPROVED", approvedBy: null, approvedAt: AT }), client, day)[0]
        ?.value,
    ).toBe("Started on day(2027-02-01) without a sign-off");
    expect(gateRows(graph({ status: "REJECTED" }), null, day).map((row) => row.value)).toEqual([
      "Not started: this plan was not approved",
      "Every post needs its own approval before it can be scheduled",
      "Client to be confirmed",
    ]);
  });
});

/* ── the deliverables tracker ───────────────────────────────────────────────────────────────── */

const texts = (row: ReturnType<typeof trackerRows>[number]) => row.steps.map((step) => step.text);
const states = (row: ReturnType<typeof trackerRows>[number]) =>
  Object.fromEntries(row.steps.map((step) => [step.id, step.state]));

describe("trackerRows", () => {
  it("has one row per post, in the plan's order, each named by what it says", () => {
    const rows = trackerRows(
      [
        post({ id: "post10", ref: "p10", hook: null, angle: null }),
        post({ id: "post2", ref: "p2", hook: "  Poured slow.  " }),
        post({ id: "post1", ref: "p1", type: "CAROUSEL" }),
      ],
      [],
    );
    expect(rows.map((row) => [row.ref, row.title, row.href])).toEqual([
      ["p1", "Iced line, poured slow", "/lab/studio/post1"],
      ["p2", "Poured slow.", "/lab/studio/post2"],
      ["p10", "Video", "/lab/studio/post10"],
    ]);
  });

  it("shows nothing as done before any task has run", () => {
    const [row] = trackerRows(
      [post()],
      tasksOf("post1", { write: "PENDING", direct: "PENDING", adapt: "PENDING", qa: "QUEUED" }),
    );
    expect(texts(row!)).toEqual([
      "Not written yet",
      "No shots yet",
      "Not assembled yet",
      "Not checked yet",
      "Not sent for approval yet",
    ]);
    expect(new Set(row!.steps.map((step) => step.state))).toEqual(new Set(["todo"]));
  });

  it("is in progress only while the step's own task is running", () => {
    const [row] = trackerRows(
      [post()],
      tasksOf("post1", { write: "RUNNING", direct: "PENDING", adapt: "PENDING", qa: "PENDING" }),
    );
    expect(states(row!)).toEqual({
      written: "working",
      shots: "todo",
      assembled: "todo",
      checked: "todo",
      approval: "todo",
    });
    expect(texts(row!)[0]).toBe("Writing now");
  });

  it("counts the shots that are rendered while the task waits on its renders", () => {
    const [row] = trackerRows(
      [
        post({
          currentAssets: [take("READY", "a1"), take("RENDERING", "a2"), take("QUEUED", "a3")],
        }),
      ],
      tasksOf("post1", { write: "SUCCEEDED", direct: "WAITING", adapt: "PENDING", qa: "PENDING" }),
    );
    expect(row!.steps[0]).toEqual({ id: "written", text: "Written", state: "done" });
    expect(row!.steps[1]).toEqual({
      id: "shots",
      text: "Shots: 1 of 3 rendered",
      state: "working",
    });
    const [planning] = trackerRows(
      [post()],
      tasksOf("post1", { write: "SUCCEEDED", direct: "RUNNING" }),
    );
    expect(planning!.steps[1]).toEqual({
      id: "shots",
      text: "Shots being planned now",
      state: "working",
    });
  });

  it("reads a finished real video post as written, rendered, assembled, checked and waiting on you", () => {
    const [row] = trackerRows(
      [
        post({
          status: "PENDING_APPROVAL",
          currentAssets: [take("READY", "a1"), take("READY", "a2"), take("FAILED", "a3")],
          variants: [variant("ffmpeg")],
          currentApproval: round(true),
        }),
      ],
      tasksOf("post1", {
        write: "SUCCEEDED",
        direct: "SUCCEEDED",
        adapt: "SUCCEEDED",
        qa: "SUCCEEDED",
      }),
    );
    expect(row!.standIn).toBe(false);
    expect(texts(row!)).toEqual([
      "Written",
      "Shots: 2 of 3 rendered, 1 failed",
      "Assembled",
      "Checked",
      "Waiting for your approval",
    ]);
    expect(states(row!)).toEqual({
      written: "done",
      shots: "done",
      assembled: "done",
      checked: "done",
      approval: "you",
    });
  });

  it("never calls a stand-in a finished video, whatever assembled it", () => {
    const done = tasksOf("post1", {
      write: "SUCCEEDED",
      direct: "SUCCEEDED",
      adapt: "SUCCEEDED",
      qa: "SUCCEEDED",
    });
    const standIn = post({
      status: "PENDING_APPROVAL",
      placeholderVisuals: true,
      currentAssets: [take("READY", "a1"), take("READY", "a2")],
      currentApproval: round(true),
    });
    // A real file joined from stand-in pictures is a test video.
    const [joined] = trackerRows([{ ...standIn, variants: [variant("remotion")] }], done);
    expect(joined!.standIn).toBe(true);
    expect(joined!.steps[1]).toEqual({
      id: "shots",
      text: "Shots: 2 of 2 stand-ins drawn",
      state: "limited",
    });
    expect(joined!.steps[2]).toEqual({
      id: "assembled",
      text: "Test video made from stand-in pictures",
      state: "limited",
    });
    // With no assembler the "video" is the first stand-in picture: not a video at all.
    const [first] = trackerRows([{ ...standIn, variants: [variant("noop")] }], done);
    expect(first!.steps[2]).toEqual({
      id: "assembled",
      text: "Stand-in picture, not a video",
      state: "limited",
    });
    // Approved on a test server: still a stand-in.
    const [approved] = trackerRows(
      [
        {
          ...standIn,
          status: "APPROVED",
          approved: true,
          variants: [variant("noop")],
          currentApproval: { ...round(false), status: "APPROVED" },
        },
      ],
      done,
    );
    expect(approved!.steps.at(-1)).toEqual({
      id: "approval",
      text: "Approved (test stand-ins)",
      state: "limited",
    });
    for (const row of [joined!, first!, approved!]) {
      expect(texts(row).join(" ")).not.toMatch(/video ready/i);
      expect(texts(row)).not.toContain("Assembled");
      expect(row.steps.some((step) => step.id === "assembled" && step.state === "done")).toBe(
        false,
      );
    }
  });

  it("says what a real post comes out as where its clips aren't joined", () => {
    const real = post({
      currentAssets: [take("READY")],
      variants: [variant("noop")],
    });
    const done = tasksOf("post1", { write: "SUCCEEDED", direct: "SUCCEEDED", adapt: "SUCCEEDED" });
    expect(trackerRows([real], done)[0]!.steps[2]).toEqual({
      id: "assembled",
      text: "First clip only, the scenes are not joined",
      state: "limited",
    });
    expect(trackerRows([real], done, "stills")[0]!.steps[2]).toEqual({
      id: "assembled",
      text: "Still pictures, not a video",
      state: "limited",
    });
  });

  it("says the video couldn't be assembled when that step stopped without one", () => {
    const [row] = trackerRows(
      [post({ status: "ADAPTING", currentAssets: [take("READY")], variants: [variant(null)] })],
      tasksOf("post1", {
        write: "SUCCEEDED",
        direct: "SUCCEEDED",
        adapt: "ESCALATED",
        qa: "PENDING",
      }),
    );
    // Nothing recorded says the assembly failed: only that the step stopped.
    expect(row!.steps[2]).toEqual({
      id: "assembled",
      text: "Stopped before a video was made",
      state: "stuck",
    });
    // A recorded failure is stated as one, whatever the step's own state.
    const [failed] = trackerRows(
      [
        post({
          status: "ADAPTING",
          currentAssets: [take("READY")],
          variants: [{ ...variant(null), videoFailed: true }],
        }),
      ],
      tasksOf("post1", { write: "SUCCEEDED", direct: "SUCCEEDED", adapt: "SUCCEEDED" }),
    );
    expect(failed!.steps[2]).toEqual({
      id: "assembled",
      text: "The video couldn't be assembled",
      state: "stuck",
    });
    expect(row!.steps[3]).toEqual({ id: "checked", text: "Not checked yet", state: "todo" });
    // While that step runs, the video is being put together; before it, nothing has happened.
    const during = trackerRows(
      [post({ variants: [variant(null)] })],
      tasksOf("post1", { write: "SUCCEEDED", direct: "SUCCEEDED", adapt: "RUNNING" }),
    );
    expect(during[0]!.steps[2]).toEqual({
      id: "assembled",
      text: "Being put together now",
      state: "working",
    });
  });

  it("has no video step for a picture post, and no step for work the plan doesn't have", () => {
    const [carousel] = trackerRows(
      [post({ type: "CAROUSEL", currentAssets: [{ ...take("READY"), kind: "IMAGE" }] })],
      tasksOf("post1", {
        write: "SUCCEEDED",
        direct: "SUCCEEDED",
        adapt: "SUCCEEDED",
        qa: "RUNNING",
      }),
    );
    expect(carousel!.steps.map((step) => step.id)).toEqual([
      "written",
      "shots",
      "checked",
      "approval",
    ]);
    expect(texts(carousel!)[2]).toBe("Being checked now");
    // A plan of words and a check only (no shots): a reel has neither a shots nor a video step.
    const [wordsOnly] = trackerRows(
      [post()],
      tasksOf("post1", { write: "SUCCEEDED", qa: "SUCCEEDED" }),
    );
    expect(wordsOnly!.steps.map((step) => step.id)).toEqual(["written", "checked", "approval"]);
  });

  it("reads each step from the newest revision of its task, ignoring cancelled ones", () => {
    const tasks = [
      task({ id: "w0", action: "write", status: "SUCCEEDED", revision: 0 }),
      task({ id: "w1", action: "write", status: "RUNNING", revision: 1, nodeKey: "n2.r1" }),
      task({ id: "q0", action: "qa", status: "SUCCEEDED", revision: 0 }),
      task({ id: "q1", action: "qa", status: "CANCELLED", revision: 1, nodeKey: "n5.r1" }),
      // Another post's task says nothing about this one.
      task({ id: "x", action: "direct", status: "SUCCEEDED", postId: "post2" }),
    ];
    const [row] = trackerRows([post({ status: "CHANGES_REQUESTED" })], tasks);
    expect(row!.steps).toEqual([
      { id: "written", text: "Writing now", state: "working" },
      { id: "checked", text: "Checked", state: "done" },
      { id: "approval", text: "Changes asked", state: "working" },
    ]);
  });

  it("says what stopped, and what waits for the day's AI allowance", () => {
    const [row] = trackerRows(
      [post({ type: "STATIC" })],
      tasksOf("post1", {
        write: "FAILED",
        direct: "BLOCKED_BUDGET",
        qa: "BLOCKED_BUDGET",
      }),
    );
    expect(row!.steps.slice(0, 3)).toEqual([
      { id: "written", text: "Writing stopped", state: "stuck" },
      { id: "shots", text: "No shots: waiting for today's AI allowance", state: "todo" },
      { id: "checked", text: "Not checked: waiting for today's AI allowance", state: "todo" },
    ]);
    const [stuck] = trackerRows(
      [post({ type: "STATIC" })],
      tasksOf("post1", { write: "BLOCKED_BUDGET", direct: "ESCALATED", qa: "ESCALATED" }),
    );
    expect(texts(stuck!).slice(0, 3)).toEqual([
      "Not written: waiting for today's AI allowance",
      "The shots stopped",
      "The check stopped",
    ]);
  });

  it("words the approval from the round on record", () => {
    const approval = (overrides: Partial<PostDto>) =>
      trackerRows([post(overrides)], [])[0]!.steps.at(-1);
    expect(
      approval({ status: "PENDING_APPROVAL", currentApproval: round(false, "Salah") }),
    ).toEqual({ id: "approval", text: "Waiting for Salah", state: "todo" });
    expect(approval({ status: "PENDING_APPROVAL", currentApproval: round(false) })).toEqual({
      id: "approval",
      text: "Waiting for another approver",
      state: "todo",
    });
    expect(approval({ status: "SCHEDULED", approved: true })).toEqual({
      id: "approval",
      text: "Approved",
      state: "done",
    });
    expect(
      approval({
        status: "DRAFTING",
        revision: 1,
        currentApproval: { ...round(false), status: "CHANGES_REQUESTED" },
      }),
    ).toEqual({ id: "approval", text: "Changes asked", state: "working" });
    expect(approval({ status: "QA" })).toEqual({
      id: "approval",
      text: "Not sent for approval yet",
      state: "todo",
    });
  });
});

/* ── agent results ──────────────────────────────────────────────────────────────────────────── */

describe("agent results", () => {
  it("has a pill for every state the record knows", () => {
    expect(
      (["waiting", "working", "done", "needs_attention", "stopped"] as const).map(
        (state) => AGENT_STATE_PILL[state].label,
      ),
    ).toEqual(["Waiting", "Working", "Finished", "Needs attention", "Stopped"]);
    expect(AGENT_STATE_PILL.done.tone).toBe("positive");
    expect(AGENT_STATE_PILL.needs_attention.tone).toBe("warning");
  });

  it("counts as finished only the agents whose every task is done", () => {
    expect(
      finishedLine([
        agent({ state: "done" }),
        agent({ state: "done" }),
        agent({ state: "working" }),
        agent({ state: "needs_attention" }),
        agent({ state: "stopped" }),
      ]),
    ).toBe("2 of 5 agents finished");
    expect(finishedLine([agent({ state: "waiting" })])).toBe("0 of 1 agent finished");
  });

  it("says how much is done and what holds the rest up", () => {
    expect(agentCount(agent({ done: 3, total: 5 }))).toBe("3 of 5 done");
    expect(agentHolds(agent())).toEqual([]);
    expect(agentHolds(agent({ stuck: 1, waitingForBudget: 2, cancelled: 1 }))).toEqual([
      "1 handed to a person",
      "2 waiting for today's AI allowance",
      "1 stopped when the campaign was archived",
    ]);
  });

  it("knows when something needs a person", () => {
    expect(needsAttention([agent(), agent({ state: "done" })])).toBe(false);
    expect(needsAttention([agent(), agent({ state: "needs_attention" })])).toBe(true);
    expect(needsAttention([agent({ state: "stopped" })])).toBe(false);
  });

  it("shows the first five outputs until all are asked for", () => {
    const outputs = [1, 2, 3, 4, 5, 6, 7];
    expect(shownOutputs(outputs, false)).toEqual([1, 2, 3, 4, 5]);
    expect(shownOutputs(outputs, true)).toEqual(outputs);
    expect(shownOutputs([1, 2], false)).toEqual([1, 2]);
  });

  it("lists only the decisions that are on record", () => {
    expect(decisionGroups({ assumptions: [], sentBack: [], learningsApplied: 0 })).toEqual([]);
    const groups = decisionGroups({
      assumptions: ["Instagram and TikTok, since no platform was named"],
      sentBack: [{ postRef: "p3", problem: "Names a price" }],
      learningsApplied: 2,
    });
    expect(groups.map((group) => group.title)).toEqual([
      "What the Manager assumed",
      "What the check sent back for another pass",
      "Earlier findings acted on",
    ]);
    expect(groups[1]?.items).toEqual([{ postRef: "p3", text: "Names a price" }]);
    expect(groups[2]?.items[0]?.text).toBe(
      "2 earlier findings about this client were recorded as applied in this campaign",
    );
    expect(
      decisionGroups({ assumptions: [], sentBack: [], learningsApplied: 1 })[0]?.items[0]?.text,
    ).toBe("1 earlier finding about this client was recorded as applied in this campaign");
  });
});

/* ── activity ───────────────────────────────────────────────────────────────────────────────── */

describe("activityDays", () => {
  // The API's order: oldest first, and at one moment the cause before its effect.
  const events = [
    event("a", "2027-02-01T22:15:07.000Z"),
    event("cause", "2027-02-01T23:30:00.000Z"),
    event("effect", "2027-02-01T23:30:00.000Z"),
    event("d", "2027-02-02T00:05:09.000Z", { durationMs: null }),
  ];

  it("shows the newest first by turning the API's list around, without sorting it again", () => {
    const newest = activityDays(events, "newest", "UTC");
    expect(newest.flatMap((day) => day.rows.map((row) => row.event.id))).toEqual([
      "d",
      "effect",
      "cause",
      "a",
    ]);
    const oldest = activityDays(events, "oldest", "UTC");
    expect(oldest.flatMap((day) => day.rows.map((row) => row.event.id))).toEqual([
      "a",
      "cause",
      "effect",
      "d",
    ]);
    // Ids that would sort the other way round keep the order they came in.
    const tied = [event("z", AT), event("b", AT)];
    expect(activityDays(tied, "oldest", "UTC")[0]?.rows.map((row) => row.event.id)).toEqual([
      "z",
      "b",
    ]);
    expect(activityDays(tied, "newest", "UTC")[0]?.rows.map((row) => row.event.id)).toEqual([
      "b",
      "z",
    ]);
    // The list it was given is left as it was.
    expect(events.map((item) => item.id)).toEqual(["a", "cause", "effect", "d"]);
  });

  it("divides the events where the day changes, with the time to the second", () => {
    const days = activityDays(events, "oldest", "UTC");
    expect(days.map((day) => [day.key, day.label, day.rows.length])).toEqual([
      ["2027-02-01", "Mon, 1 Feb 2027", 3],
      ["2027-02-02", "Tue, 2 Feb 2027", 1],
    ]);
    expect(days[0]?.rows[0]).toMatchObject({ time: "22:15:07", duration: "4 s" });
    expect(days[1]?.rows[0]).toMatchObject({ time: "00:05:09", duration: null });
  });

  it("cuts the days in the reader's zone", () => {
    const days = activityDays(events, "oldest", "Asia/Riyadh");
    expect(days.map((day) => [day.key, day.rows.length])).toEqual([["2027-02-02", 4]]);
    expect(days[0]?.rows[0]?.time).toBe("01:15:07");
    expect(whenOf("2027-02-01T22:15:07.000Z", "Asia/Riyadh")).toBe("Tue, 2 Feb 2027, 01:15:07");
    expect(whenOf("2027-02-01T22:15:07.000Z", "UTC")).toBe("Mon, 1 Feb 2027, 22:15:07");
  });

  it("has no days without events", () => {
    expect(activityDays([], "newest", "UTC")).toEqual([]);
  });
});

describe("an event's details", () => {
  it("words how long a task ran", () => {
    expect(durationText(null)).toBeNull();
    expect(durationText(0)).toBe("less than a second");
    expect(durationText(999)).toBe("less than a second");
    expect(durationText(4000)).toBe("4 s");
    expect(durationText(4499)).toBe("4 s");
    expect(durationText(59_400)).toBe("59 s");
    expect(durationText(60_000)).toBe("1 min");
    expect(durationText(125_000)).toBe("2 min 5 s");
    expect(durationText(3_600_000)).toBe("1 h");
    expect(durationText(3_780_000)).toBe("1 h 3 min");
  });

  it("names the agent, else the person, else the system", () => {
    expect(whoOf({ agent: "VISUAL_DIRECTOR", actor: null })).toBe("Visual Director");
    expect(whoOf({ agent: null, actor: { id: "u1", name: "Sara" } })).toBe("Sara");
    expect(whoOf({ agent: null, actor: null })).toBe("The system");
  });

  it("opens the full record only for an event with an agent's task behind it", () => {
    expect(recordOf({ agent: "COPYWRITER", taskId: "k1" })).toEqual({
      agent: "COPYWRITER",
      taskId: "k1",
    });
    expect(recordOf({ agent: "VISUAL_DIRECTOR", taskId: null })).toBeNull();
    expect(recordOf({ agent: null, taskId: null })).toBeNull();
  });

  it("says when only the newest events are shown", () => {
    expect(TRUNCATED_NOTE).toBe("Showing the newest 400 events.");
  });
});

describe("humanGates", () => {
  it("says where the people's decisions stand", () => {
    expect(humanGates(null, undefined)).toEqual([
      "No plan yet",
      "Each post needs its own approval before it is scheduled",
    ]);
    expect(humanGates(graph(), undefined)[0]).toBe("Plan waiting for approval");
    expect(
      humanGates(graph({ status: "APPROVED", approvedBy: { id: "u1", name: "Sara" } }), [
        { approved: true },
        { approved: false },
        { approved: true },
      ]),
    ).toEqual([
      "Plan approved by Sara",
      "2 of 3 posts approved",
      "Each post needs its own approval before it is scheduled",
    ]);
    expect(humanGates(graph({ status: "APPROVED", approvedBy: null }), [])).toEqual([
      "Plan started on its own (no sign-off on record)",
      "Each post needs its own approval before it is scheduled",
    ]);
    expect(humanGates(graph({ status: "SUPERSEDED" }), undefined)[0]).toBe("Plan not approved");
    expect(
      humanGates(graph({ status: "COMPLETED", approvedBy: null }), [{ approved: true }])[1],
    ).toBe("1 of 1 post approved");
  });
});
