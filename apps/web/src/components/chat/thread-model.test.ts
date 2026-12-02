import {
  formatProgress,
  ONBOARDING_QUESTIONS_CLOSING,
  type CampaignDto,
  type ChatMessageDto,
  type ProgressEntry,
} from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  agentsAtWork,
  clarifyState,
  composerMode,
  groupThread,
  teamSummary,
  hasPosts,
  isBatchLine,
  latestCardMessage,
  managerNotes,
  managerThinking,
  progressLine,
  requestsWithCards,
} from "./thread-model";

const AT = "2027-02-01T10:00:00.000Z";

type Campaign = Pick<CampaignDto, "status" | "latestGraph">;
const briefing: Campaign = { status: "BRIEFING", latestGraph: null };
const planning: Campaign = { status: "PLANNING", latestGraph: null };
const proposed: Campaign = {
  status: "PLANNING",
  latestGraph: { id: "g1", version: 1, status: "PROPOSED" },
};
const producing: Campaign = {
  status: "PRODUCING",
  latestGraph: { id: "g1", version: 1, status: "APPROVED" },
};

function base(id: string, role: ChatMessageDto["role"]) {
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

const user = (id: string): ChatMessageDto => ({ ...base(id, "USER"), kind: "TEXT", payload: null });
const agentText = (id: string): ChatMessageDto => ({
  ...base(id, "AGENT"),
  kind: "TEXT",
  payload: null,
});
const clarify = (id: string): ChatMessageDto => ({
  ...base(id, "AGENT"),
  kind: "CLARIFY",
  payload: {
    question: "Which platforms and dates?",
    missing: ["platforms", "window"],
    draft: {
      clientId: null,
      title: null,
      objective: null,
      productFocus: null,
      audience: null,
      keyMessages: null,
      platforms: null,
      postCount: 12,
      postMix: null,
      window: null,
      cadenceNotes: null,
      constraints: null,
      assumptions: null,
    },
  },
});
const brief = (id: string): ChatMessageDto => ({
  ...base(id, "AGENT"),
  kind: "BRIEF",
  payload: {
    confirmation: "Locked",
    brief: {
      clientId: "cl1",
      title: "Ramadan",
      objective: "Sell iced",
      productFocus: "iced line",
      audience: null,
      keyMessages: [],
      platforms: ["INSTAGRAM"],
      postCount: 12,
      postMix: [{ type: "REEL", count: 12 }],
      window: { start: "2027-03-01", end: "2027-03-30" },
      cadenceNotes: null,
      constraints: [],
      assumptions: [],
    },
  },
});
const plan = (id: string): ChatMessageDto => ({
  ...base(id, "AGENT"),
  kind: "PLAN",
  payload: { graphId: "g1", version: 1 },
});
const card = (id: string, postIds: string[]): ChatMessageDto => ({
  ...base(id, "AGENT"),
  kind: "POST_CARD",
  payload: { postIds },
});

describe("managerThinking", () => {
  it("waits on intake after a team turn while briefing", () => {
    expect(managerThinking(briefing, [user("m1")])).toBe(true);
    expect(managerThinking(briefing, [user("m1"), clarify("m2")])).toBe(false);
    expect(managerThinking(briefing, [user("m1"), clarify("m2"), user("m3")])).toBe(true);
  });

  it("waits on the plan once the brief locks, and after a change request", () => {
    expect(managerThinking(planning, [user("m1"), brief("m2")])).toBe(true);
    expect(managerThinking(proposed, [user("m1"), brief("m2"), plan("m3")])).toBe(false);
    expect(managerThinking(proposed, [brief("m2"), plan("m3"), user("m4")])).toBe(true);
  });

  it("stops when the Manager replies in words (a failure or a budget pause)", () => {
    expect(managerThinking(planning, [brief("m2"), agentText("m3")])).toBe(false);
  });

  it("waits on a reply during production, but not for good", () => {
    const at = new Date(user("m4").createdAt).getTime();
    expect(managerThinking(producing, [plan("m3"), user("m4")], at + 1_000)).toBe(true);
    expect(managerThinking(producing, [plan("m3"), user("m4")], at + 3 * 60_000)).toBe(false);
    expect(managerThinking(producing, [user("m3"), agentText("m4")], at)).toBe(false);
    expect(managerThinking(producing, [plan("m3")], at)).toBe(false);
  });
});

describe("managerNotes", () => {
  it("links a briefing thread's failure reply to the Manager's activity once its thinking line is gone", () => {
    const thread = [user("m1"), agentText("m2")];
    expect(managerThinking(briefing, thread)).toBe(false);
    expect([...managerNotes(thread)]).toEqual(["m2"]);
  });

  it("keeps each note's link after the Manager answers, and leaves production's lines alone", () => {
    const progress: ChatMessageDto = {
      ...base("m6", "AGENT"),
      kind: "PROGRESS",
      payload: { graphId: "g1", line: "Copywriter", aggregate: [] },
    };
    const thread = [
      user("m1"),
      agentText("m2"),
      user("m3"),
      clarify("m4"),
      { ...agentText("m5"), agent: "STRATEGIST" as const },
      progress,
      agentText("m7"),
    ];
    expect([...managerNotes(thread)]).toEqual(["m2"]);
  });

  it("leaves the onboarding questions alone: they are the Manager's, but no failed step", () => {
    const questions = {
      ...agentText("m2"),
      content: `I read 3 files for Qahwa Co and proposed its profile.\n1. Who buys it?\n${ONBOARDING_QUESTIONS_CLOSING}`,
    };
    expect([...managerNotes([user("m1"), questions, agentText("m3")])]).toEqual(["m3"]);
  });
});

describe("composerMode", () => {
  it("stays open during production, so the team can talk to the Manager", () => {
    expect(composerMode(producing, [plan("m1")]).kind).toBe("message");
    expect(
      composerMode(producing, [user("m1")], Date.parse(user("m1").createdAt) + 1_000).kind,
    ).toBe("closed");
  });

  it("closes while the Manager thinks and for an archived campaign", () => {
    expect(composerMode(briefing, [user("m1")]).kind).toBe("closed");
    expect(composerMode({ ...briefing, status: "ARCHIVED" }, [clarify("m1")])).toEqual({
      kind: "closed",
      reason: "This campaign is archived.",
    });
  });

  it("answers the clarifying question while briefing", () => {
    expect(composerMode(briefing, [user("m1"), clarify("m2")]).kind).toBe("message");
  });

  it("asks for a new plan version while one waits for approval", () => {
    expect(composerMode(proposed, [brief("m1"), plan("m2")])).toMatchObject({
      kind: "plan-changes",
      graphId: "g1",
    });
  });

  it("sends an adjustment after a failed planning attempt", () => {
    expect(composerMode(planning, [brief("m1"), agentText("m2")]).kind).toBe("message");
  });

  it("reopens for a resend once the Manager reports that intake failed for good", () => {
    expect(composerMode(briefing, [user("m1"), agentText("m2")]).kind).toBe("message");
    expect(composerMode(proposed, [plan("m1"), user("m2"), agentText("m3")]).kind).toBe(
      "plan-changes",
    );
  });
});

describe("clarifyState", () => {
  it("knows whether the one question has been answered", () => {
    const thread = [user("m1"), clarify("m2")];
    expect(clarifyState(thread, "m2")).toEqual({ isLatest: true, answered: false });
    expect(clarifyState([...thread, user("m3")], "m2")).toEqual({ isLatest: true, answered: true });
  });
});

describe("latestCardMessage", () => {
  it("gives each post to the newest POST_CARD that lists it", () => {
    const owners = latestCardMessage([card("c1", ["a", "b", "c"]), card("c2", ["b"])]);
    expect(owners.get("a")).toBe("c1");
    expect(owners.get("b")).toBe("c2");
  });
});

describe("requestsWithCards", () => {
  it("keeps only the rounds whose post has a card in the thread", () => {
    const requests = [{ postId: "a" }, { postId: "b" }, { postId: "c" }];
    const messages = [card("c1", ["a"]), card("c2", ["c"])];
    expect(requestsWithCards(requests, messages)).toEqual([{ postId: "a" }, { postId: "c" }]);
    expect(requestsWithCards(requests, [])).toEqual([]);
  });
});

describe("hasPosts", () => {
  it("is true once a plan was approved", () => {
    expect(hasPosts(proposed)).toBe(false);
    expect(hasPosts(producing)).toBe(true);
  });
});

describe("agentsAtWork", () => {
  const progress = (id: string, running: number, waiting = 0): ChatMessageDto => ({
    ...base(id, "AGENT"),
    kind: "PROGRESS",
    payload: {
      graphId: "g1",
      line: "Copywriter",
      aggregate: [
        {
          agent: "COPYWRITER",
          done: 12 - running - waiting,
          total: 12,
          running,
          waiting,
          escalated: 0,
          blocked: 0,
        },
      ],
    },
  });

  it("is true only while the live progress counts tasks in flight", () => {
    expect(agentsAtWork([plan("m1"), progress("m2", 3)])).toBe(true);
    expect(agentsAtWork([plan("m1"), progress("m2", 0, 1)])).toBe(true);
    // Every post settled (approved, or waiting on a human): PRODUCING, but nobody is working.
    expect(agentsAtWork([plan("m1"), progress("m2", 0), card("m3", ["a"])])).toBe(false);
    expect(agentsAtWork([plan("m1")])).toBe(false);
  });
});

describe("progressLine", () => {
  const entry = (agent: ProgressEntry["agent"], counts: Partial<ProgressEntry>): ProgressEntry => ({
    agent,
    done: 0,
    total: 4,
    running: 0,
    waiting: 0,
    escalated: 0,
    blocked: 0,
    ...counts,
  });

  it("reads exactly like the line the server stores", () => {
    const entries = [
      entry("STRATEGIST", { done: 4 }),
      entry("COPYWRITER", { done: 1, running: 2 }),
      entry("VISUAL_DIRECTOR", { waiting: 1, escalated: 1 }),
      entry("ADAPTER", {}),
      entry("MANAGER", { done: 2, escalated: 1 }),
      entry("PUBLISHER", { done: 2 }),
      entry("ANALYST", { total: 0 }),
    ];
    expect(progressLine(entries)).toBe(formatProgress(entries));
    expect(progressLine(entries)).toContain("Strategist ✓ 4/4 — Copywriter writing 1/4… — ");
    expect(progressLine([])).toBe("");
  });
});

describe("batch lines fold into one update", () => {
  const line = (id: string, agent: ChatMessageDto["agent"], content: string): ChatMessageDto => ({
    ...base(id, "AGENT"),
    agent,
    kind: "TEXT",
    payload: null,
    content,
  });

  it("recognises an agent's settled line and nothing else", () => {
    expect(isBatchLine(line("a", "COPYWRITER", "Copywriter ✓ 3/3 — copy drafted."))).toBe(true);
    expect(isBatchLine(line("b", "MANAGER", "1 post passed QA and is waiting for approval."))).toBe(
      false,
    );
    expect(
      isBatchLine({ ...line("c", "COPYWRITER", "Copywriter ✓ 3/3 — copy drafted."), role: "USER" }),
    ).toBe(false);
  });

  const progressMessage = (
    id: string,
    entry: { running?: number; done?: number; total?: number; escalated?: number },
  ) =>
    ({
      ...base(id, "AGENT"),
      kind: "PROGRESS",
      payload: {
        graphId: "g",
        line: "",
        aggregate: [
          {
            agent: "COPYWRITER",
            total: entry.total ?? 2,
            done: entry.done ?? 0,
            running: entry.running ?? 0,
            waiting: 0,
            queued: 0,
            escalated: entry.escalated ?? 0,
            blocked: 0,
          },
        ],
      },
    }) as unknown as ChatMessageDto;

  it("folds every run of the team's lines, even one line, into one row", () => {
    const items = groupThread([
      user("u1"),
      line("a", "COPYWRITER", "Copywriter ✓ 1/1 — copy drafted."),
      line("b", "VISUAL_DIRECTOR", "Visual Director ✓ 1/1 — visuals rendered."),
      user("u2"),
      line("c", "COPYWRITER", "Copywriter ✓ 2/2 — copy drafted."),
    ]);
    expect(items.map((item) => item.kind)).toEqual(["message", "team", "message", "team"]);
    const team = items[1];
    if (team?.kind !== "team") throw new Error("expected the team");
    expect(team.lines.map((message) => message.id)).toEqual(["a", "b"]);
    expect(teamSummary(team)).toBe("The team made another pass");
  });

  it("follows the reader down while agents work, and rests on the newest row after", () => {
    const after = [
      user("u1"),
      line("a", "COPYWRITER", "Copywriter ✓ 1/1 — copy drafted."),
      user("u2"),
    ];
    const working = groupThread([progressMessage("p", { running: 1, done: 1 }), ...after]);
    const end = working.at(-1);
    if (end?.kind !== "team") throw new Error("expected the team last");
    expect(end.progress?.id).toBe("p");
    expect(teamSummary(end)).toBe("The team is working on it · 1 of 2 steps done");

    const idle = groupThread([progressMessage("p", { done: 2 }), ...after]);
    expect(idle.map((item) => item.kind)).toEqual(["message", "team", "message"]);
    const row = idle[1];
    if (row?.kind !== "team") throw new Error("expected the team");
    expect(row.progress?.id).toBe("p");
    expect(row.lines).toHaveLength(1);
    expect(teamSummary(row)).toBe("The team is done · 2 steps");
  });

  it("folds a specialist's note, and keeps the Manager's words out", () => {
    const items = groupThread([
      line("a", "STRATEGIST", "Strategy set for 3 posts."),
      line("b", "MANAGER", "Today's token budget is spent."),
      line("c", "ANALYST", "Last week: reels beat the baseline."),
    ]);
    expect(items.map((item) => item.kind)).toEqual(["team", "message", "message"]);
  });

  it("stays on the newest row when a revision settles", () => {
    const items = groupThread([
      progressMessage("p", { done: 2 }),
      line("a", "COPYWRITER", "Copywriter ✓ 1/1 — copy drafted."),
      user("u1"),
      line("b", "COPYWRITER", "Copywriter ✓ 2/2 — copy drafted."),
    ]);
    const row = items.at(-1);
    if (row?.kind !== "team") throw new Error("expected the team last");
    expect(row.progress?.id).toBe("p");
  });

  it("says when the team stopped on a problem", () => {
    const [row] = groupThread([progressMessage("p", { done: 1, escalated: 1 })]);
    if (row?.kind !== "team") throw new Error("expected the team");
    expect(teamSummary(row)).toBe("The team stopped on a problem · 1 of 2 steps done");
  });

  it("folds a share that settled on a stopped step, which carries no tick", () => {
    const stopped = "Adapter 0/1 — nothing finished. 1 task escalated to a human.";
    expect(isBatchLine(line("a", "ADAPTER", stopped))).toBe(true);
    const partial = "Manager 11/12 — QA complete for 11 of 12. 1 task escalated to a human.";
    expect(isBatchLine(line("b", "MANAGER", partial))).toBe(true);
    const items = groupThread([user("u1"), line("c", "MANAGER", partial), user("u2")]);
    expect(items.map((item) => item.kind)).toEqual(["message", "team", "message"]);
    // A sentence of the Manager's with a count and a dash in it is still the Manager talking:
    // a batch line opens with an agent's name.
    const prose = "It scored 8/10 — the hook lands late.";
    expect(isBatchLine(line("d", "MANAGER", prose))).toBe(false);
    expect(groupThread([line("e", "MANAGER", prose)]).map((item) => item.kind)).toEqual([
      "message",
    ]);
    expect(isBatchLine(line("f", "MANAGER", "Visual Director ✓ 2/2 — visuals rendered."))).toBe(
      true,
    );
  });
});
