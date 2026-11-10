import type { AgentRunSummaryDto, AgentTaskDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import type { LiveAttempt } from "@/lib/agent-stream";
import {
  defaultSelection,
  issuesLabel,
  parsedReply,
  selectionForTask,
  summaryLine,
  workItems,
} from "./activity-model";

const AT = (minute: number) => `2027-02-01T10:${String(minute).padStart(2, "0")}:00.000Z`;

function task(id: string, overrides: Partial<AgentTaskDto> = {}): AgentTaskDto {
  return {
    id,
    graphId: "g1",
    nodeKey: `n${id}`,
    agent: "COPYWRITER",
    action: "write",
    postId: `post_${id}`,
    postRef: `p${id}`,
    dependsOn: [],
    status: "PENDING",
    revision: 0,
    contractAttempts: 0,
    feedback: null,
    error: null,
    queuedAt: null,
    startedAt: null,
    finishedAt: null,
    createdAt: AT(0),
    updatedAt: AT(0),
    ...overrides,
  };
}

function run(id: string, overrides: Partial<AgentRunSummaryDto> = {}): AgentRunSummaryDto {
  return {
    id,
    taskId: "1",
    campaignId: "c1",
    agent: "COPYWRITER",
    action: "write",
    postRef: "p1",
    attempt: 1,
    outcome: "OK",
    stopReason: "end_turn",
    model: "mock:claude-sonnet-5",
    streamId: "st_1",
    latencyMs: 40,
    inputTokens: 100,
    outputTokens: 50,
    issueCount: 0,
    createdAt: AT(1),
    ...overrides,
  };
}

function live(overrides: Partial<LiveAttempt> = {}): LiveAttempt {
  return {
    streamId: "st_2",
    campaignId: "c1",
    taskId: "2",
    agent: "COPYWRITER",
    action: "write",
    postRef: "p2",
    attempt: 1,
    seq: 4,
    thinking: "Writing p2.",
    text: '{"cap',
    startedAt: AT(2),
    ended: false,
    outcome: null,
    ...overrides,
  };
}

describe("workItems", () => {
  it("lists one agent's work post by post, each in the order it started", () => {
    const items = workItems("COPYWRITER", {
      tasks: [
        task("1", { status: "SUCCEEDED" }),
        task("2", { status: "RUNNING" }),
        task("3"),
        task("9", { agent: "MANAGER", action: "qa" }),
      ],
      runs: [
        run("r1", { outcome: "INVALID_OUTPUT", issueCount: 2 }),
        run("r2", { attempt: 2, createdAt: AT(1) }),
        run("m1", { agent: "MANAGER", action: "qa", taskId: "9", streamId: "st_m" }),
      ],
      live: [live(), live({ agent: "MANAGER", streamId: "st_m2" })],
    });

    expect(items.map((item) => [item.id, item.postRef, item.state, item.attempts.length])).toEqual([
      ["st_1", "p1", "done", 2],
      ["st_2", "p2", "live", 1],
      ["task:3", "p3", "queued", 0],
    ]);
    expect(items[0]!.attempts.map((attempt) => [attempt.kind, attempt.attempt])).toEqual([
      ["stored", 1],
      ["stored", 2],
    ]);
    expect(defaultSelection(items)).toBe("st_2");
    expect(summaryLine(items)).toBe("1 live · 1 done · 1 queued");
  });

  it("bridges an ended live attempt to its stored row, and tells retrying from stopped", () => {
    const ended = live({ streamId: "st_1", taskId: "1", ended: true, outcome: "INVALID_OUTPUT" });
    const retrying = workItems("COPYWRITER", {
      tasks: [task("1", { status: "RUNNING" })],
      runs: [run("r1", { outcome: "INVALID_OUTPUT" })],
      live: [ended],
    });
    expect(retrying[0]!.state).toBe("retrying");
    expect(retrying[0]!.attempts).toEqual([
      expect.objectContaining({ kind: "stored", live: ended }),
    ]);

    const stopped = workItems("COPYWRITER", {
      tasks: [task("1", { status: "ESCALATED" })],
      runs: [1, 2, 3].map((attempt) => run(`r${attempt}`, { attempt, outcome: "INVALID_OUTPUT" })),
      live: [],
    });
    expect(stopped[0]!.state).toBe("stopped");
    expect(summaryLine(stopped)).toBe("1 needs a human");
  });

  it("shows a call the provider failed as failed, never as retrying", () => {
    // The Manager's intake on a brief: no task, one attempt, and the runner never retries it.
    const items = workItems("MANAGER", {
      tasks: [],
      runs: [
        run("i1", {
          agent: "MANAGER",
          action: "intake",
          taskId: null,
          postRef: null,
          outcome: "API_ERROR",
          stopReason: null,
          issueCount: 1,
        }),
      ],
      live: [],
    });
    expect(items[0]!.state).toBe("failed");
    expect(summaryLine(items)).toBe("1 call failed");
    expect(issuesLabel("API_ERROR")).toBe("Why the call failed");
    expect(issuesLabel("INVALID_OUTPUT")).toBe("Sent back because");
  });

  it("keeps a take review's own state while its direct task waits on renders", () => {
    const items = workItems("VISUAL_DIRECTOR", {
      tasks: [task("5", { agent: "VISUAL_DIRECTOR", action: "direct", status: "WAITING" })],
      runs: [
        run("d1", { agent: "VISUAL_DIRECTOR", action: "direct", taskId: "5", streamId: "st_d" }),
        run("v1", {
          agent: "VISUAL_DIRECTOR",
          action: "review",
          taskId: "5",
          streamId: "st_v",
          createdAt: AT(3),
        }),
      ],
      live: [],
    });
    expect(items.map((item) => [item.action, item.state])).toEqual([
      ["direct", "waiting"],
      ["review", "done"],
    ]);
    expect(summaryLine(items)).toBe("1 rendering · 1 done");
  });

  it("puts campaign-wide work first, and p10 after p9", () => {
    const items = workItems("MANAGER", {
      tasks: [],
      runs: [
        run("q10", { agent: "MANAGER", action: "qa", postRef: "p10", streamId: "st_10" }),
        run("q9", {
          agent: "MANAGER",
          action: "qa",
          postRef: "p9",
          streamId: "st_9",
          createdAt: AT(4),
        }),
        run("pl", {
          agent: "MANAGER",
          action: "plan",
          taskId: null,
          postRef: null,
          streamId: "st_p",
          createdAt: AT(6),
        }),
      ],
      live: [],
    });
    expect(items.map((item) => item.postRef)).toEqual([null, "p9", "p10"]);
  });

  it("groups rows from before live streams by task and attempt", () => {
    const items = workItems("COPYWRITER", {
      tasks: [],
      runs: [
        run("a1", { streamId: null, outcome: "INVALID_OUTPUT" }),
        run("a2", { streamId: null, attempt: 2 }),
        run("b1", { streamId: null, createdAt: AT(5) }),
      ],
      live: [],
    });
    expect(items.map((item) => item.attempts.map((attempt) => attempt.key))).toEqual([
      ["a1", "a2"],
      ["b1"],
    ]);
  });
});

describe("selectionForTask", () => {
  it("opens on the work of the task asked for, not on the agent's latest", () => {
    const items = workItems("COPYWRITER", {
      tasks: [task("1", { status: "SUCCEEDED" }), task("2", { status: "SUCCEEDED" })],
      runs: [
        run("r1"),
        run("r2", { taskId: "2", postRef: "p2", streamId: "st_2", createdAt: AT(3) }),
      ],
      live: [],
    });
    const first = items.find((item) => item.taskId === "1")!;
    expect(selectionForTask(items, "1")).toBe(first.id);
    // Without a task, the drawer opens on the latest work that ran.
    expect(defaultSelection(items)).not.toBe(first.id);
    expect(selectionForTask(items, "missing")).toBeNull();
    expect(selectionForTask([], "1")).toBeNull();
  });

  it("prefers the task's own call to a take review riding on it", () => {
    const items = workItems("VISUAL_DIRECTOR", {
      tasks: [task("1", { agent: "VISUAL_DIRECTOR", action: "direct", status: "SUCCEEDED" })],
      runs: [
        run("v1", { agent: "VISUAL_DIRECTOR", action: "review", streamId: "st_review" }),
        run("d1", {
          agent: "VISUAL_DIRECTOR",
          action: "direct",
          streamId: "st_direct",
          createdAt: AT(2),
        }),
      ],
      live: [],
    });
    const picked = items.find((item) => item.id === selectionForTask(items, "1"));
    expect(picked?.action).toBe("direct");
    // A queued task has one entry: itself.
    const queued = workItems("COPYWRITER", { tasks: [task("3")], runs: [], live: [] });
    expect(selectionForTask(queued, "3")).toBe("task:3");
  });
});

describe("parsedReply", () => {
  it("parses a whole reply and gives up on a partial one", () => {
    expect(parsedReply('{"caption":"x"}')).toEqual({ caption: "x" });
    expect(parsedReply('{"cap')).toBeNull();
    expect(parsedReply(null)).toBeNull();
  });
});
