import { agentHandoffs, mapAgentOrder, type TeamTaskDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  activeEdges,
  layoutEdges,
  layoutNodes,
  MAP_HEIGHT,
  MAP_WIDTH,
  nodeStates,
  replayFrames,
  statusLine,
  taskState,
} from "./map-model";

const AT = "2026-10-29T10:00:00.000Z";

function task(overrides: Partial<TeamTaskDto> = {}): TeamTaskDto {
  return {
    id: "t1",
    agent: "COPYWRITER",
    action: "write",
    status: "RUNNING",
    postRef: "p3",
    campaignId: "c1",
    campaignName: "Launch",
    clientId: "cl1",
    clientName: "Bayt Coffee",
    queuedAt: "2026-10-29T09:59:50.000Z",
    startedAt: "2026-10-29T09:59:58.000Z",
    finishedAt: null,
    updatedAt: AT,
    ...overrides,
  };
}

describe("the map's layout", () => {
  it("places the eight agents inside the box, the Manager at the top", () => {
    const nodes = layoutNodes();
    expect(nodes).toHaveLength(8);
    expect(nodes[0]!.agent).toBe("MANAGER");
    expect(nodes[0]!.x).toBe(MAP_WIDTH / 2);
    for (const node of nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(MAP_WIDTH);
      expect(node.y).toBeGreaterThan(0);
      expect(node.y).toBeLessThan(MAP_HEIGHT);
    }
    expect(nodes.map((node) => node.agent)).toEqual(mapAgentOrder());
  });

  it("draws every handoff as a line between its nodes, and none to itself", () => {
    const nodes = layoutNodes();
    const edges = layoutEdges(nodes);
    expect(edges).toHaveLength(agentHandoffs().length);
    for (const edge of edges) {
      expect(edge.from).not.toBe(edge.to);
      expect(Math.hypot(edge.x2 - edge.x1, edge.y2 - edge.y1)).toBeGreaterThan(20);
    }
    expect(edges.map((edge) => edge.key)).toContain("MANAGER>STRATEGIST");
  });
});

describe("node states", () => {
  it("reads running, queued, stuck and a fresh finish from the tasks", () => {
    expect(taskState(task(), AT)).toBe("running");
    expect(taskState(task({ status: "WAITING" }), AT)).toBe("running");
    expect(taskState(task({ status: "QUEUED" }), AT)).toBe("queued");
    expect(taskState(task({ status: "ESCALATED" }), AT)).toBe("stuck");
    expect(
      taskState(task({ status: "SUCCEEDED", finishedAt: "2026-10-29T09:59:58.000Z" }), AT),
    ).toBe("done");
    expect(
      taskState(task({ status: "SUCCEEDED", finishedAt: "2026-10-29T09:59:00.000Z" }), AT),
    ).toBeNull();
    expect(taskState(task({ status: "PENDING" }), AT)).toBeNull();
  });

  it("gives an agent the strongest of its tasks' states and leaves the rest idle", () => {
    const states = nodeStates(
      [
        task({ id: "a", status: "QUEUED" }),
        task({ id: "b", status: "RUNNING" }),
        task({ id: "c", agent: "MANAGER", status: "ESCALATED" }),
      ],
      AT,
    );
    expect(states.COPYWRITER).toBe("running");
    expect(states.MANAGER).toBe("stuck");
    expect(states.ADAPTER).toBe("idle");
  });

  it("lights an edge for a handoff inside the flash window", () => {
    const active = activeEdges(
      [
        {
          id: "h1",
          from: "COPYWRITER",
          to: "VISUAL_DIRECTOR",
          at: "2026-10-29T09:59:58.000Z",
          campaignId: "c1",
          postRef: "p3",
        },
        {
          id: "h2",
          from: "MANAGER",
          to: "STRATEGIST",
          at: "2026-10-29T09:59:00.000Z",
          campaignId: "c1",
          postRef: null,
        },
      ],
      AT,
    );
    expect([...active]).toEqual(["COPYWRITER>VISUAL_DIRECTOR"]);
  });
});

describe("the status line", () => {
  const base = { at: AT, handoffs: [], lastRun: null, campaigns: [] };

  it("names who works on what, and how many more", () => {
    expect(
      statusLine({
        ...base,
        tasks: [task(), task({ id: "t2", agent: "ADAPTER" }), task({ id: "t3", agent: "ADAPTER" })],
      }),
    ).toBe("Copywriter is working on p3 for Bayt Coffee · 1 more agent working.");
  });

  it("says when the team is quiet or waiting", () => {
    expect(statusLine({ ...base, tasks: [] })).toBe("Quiet: nothing is running.");
    expect(statusLine({ ...base, tasks: [task({ status: "QUEUED" })] })).toBe(
      "1 task queued, nothing running yet.",
    );
    expect(statusLine({ ...base, tasks: [task({ status: "ESCALATED" })] })).toBe(
      "Quiet: 1 task needs a person.",
    );
    expect(statusLine(undefined)).toBe("Loading the team…");
  });
});

describe("the replay", () => {
  it("plays the steps that ran, lighting the edge from each upstream agent, then says done", () => {
    const { frames, frameMs } = replayFrames({
      campaignId: "c1",
      campaignName: "Launch",
      clientName: "Bayt Coffee",
      approvedAt: AT,
      startedAt: AT,
      finishedAt: null,
      steps: [
        {
          taskId: "s",
          agent: "STRATEGIST",
          action: "strategy",
          postRef: null,
          status: "SUCCEEDED",
          from: ["MANAGER"],
          startedAt: AT,
          finishedAt: AT,
        },
        {
          taskId: "w",
          agent: "COPYWRITER",
          action: "write",
          postRef: "p1",
          status: "SUCCEEDED",
          from: ["STRATEGIST"],
          startedAt: AT,
          finishedAt: AT,
        },
        {
          taskId: "q",
          agent: "MANAGER",
          action: "qa",
          postRef: "p1",
          status: "PENDING",
          from: ["COPYWRITER"],
          startedAt: null,
          finishedAt: null,
        },
      ],
    });
    expect(frames).toHaveLength(3);
    expect(frames[0]).toMatchObject({
      agent: "STRATEGIST",
      edges: ["MANAGER>STRATEGIST"],
      done: [],
    });
    expect(frames[1]).toMatchObject({
      agent: "COPYWRITER",
      edges: ["STRATEGIST>COPYWRITER"],
      done: ["STRATEGIST"],
    });
    expect(frames[1]!.caption).toBe("2/2 · Copywriter writing p1");
    expect(frames[2]).toMatchObject({ agent: null, done: ["STRATEGIST", "COPYWRITER"] });
    expect(frameMs).toBeGreaterThanOrEqual(450);
    expect(frameMs).toBeLessThanOrEqual(1_200);
  });
});
