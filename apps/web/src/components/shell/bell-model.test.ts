import type { AlertDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  BELL_STALE_DAYS,
  bellAlerts,
  bellBadge,
  DISMISSED_ALERTS_MAX,
  parseDismissed,
  withDismissed,
} from "./bell-model";

const NOW = new Date("2027-03-24T12:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();

function alert(overrides: Partial<AlertDto>): AlertDto {
  return {
    id: "agent-task:t1",
    kind: "failed",
    entityType: "AgentTask",
    entityId: "t1",
    message: "Visual Director could not render take 1",
    clientId: "cl1",
    campaignId: "c1",
    postId: "p1",
    href: "/brief/c1",
    action: null,
    createdAt: daysAgo(1),
    ...overrides,
  };
}

describe("bellAlerts", () => {
  it("drops dismissed alerts and lists the stale ones apart", () => {
    const fresh = alert({});
    const stale = alert({ id: "agent-task:t2", createdAt: daysAgo(BELL_STALE_DAYS + 1) });
    const edge = alert({ id: "agent-task:t3", createdAt: daysAgo(BELL_STALE_DAYS) });
    const dismissed = alert({ id: "metrics:v1" });
    expect(bellAlerts([fresh, stale, edge, dismissed], new Set(["metrics:v1"]), NOW)).toEqual({
      current: [fresh, edge],
      older: [stale],
    });
  });
});

describe("bellBadge", () => {
  it("counts what asks for a person and leaves good news out", () => {
    const badge = bellBadge({
      alerts: [
        alert({ kind: "outperforming" }),
        alert({ kind: "outperforming" }),
        alert({ kind: "held" }),
        alert({ kind: "escalated" }),
      ],
      approvals: 3,
      clientAsks: 1,
      declined: 0,
    });
    expect(badge).toEqual({ count: 6, tone: "amber" });
  });

  it("takes the strongest tone of what it counts: red over amber over green", () => {
    const none = { approvals: 0, clientAsks: 0, declined: 0 };
    expect(
      bellBadge({
        ...none,
        alerts: [alert({ kind: "failed" }), alert({ kind: "held" })],
        approvals: 2,
      }).tone,
    ).toBe("red");
    expect(
      bellBadge({ ...none, alerts: [alert({ kind: "outperforming" })], approvals: 2 }),
    ).toEqual({
      count: 2,
      tone: "green",
    });
    expect(bellBadge({ ...none, alerts: [], declined: 1 }).tone).toBe("amber");
    expect(bellBadge({ ...none, alerts: [alert({ kind: "outperforming" })] })).toEqual({
      count: 0,
      tone: null,
    });
  });

  it("counts a held post that is back in approval on you once, as the approval", () => {
    const held = alert({ id: "held:p1", kind: "held", postId: "p1" });
    const elsewhere = alert({ id: "held:p2", kind: "held", postId: "p2" });
    expect(
      bellBadge({
        alerts: [held, elsewhere],
        approvals: 1,
        approvalPostIds: ["p1"],
        clientAsks: 0,
        declined: 0,
      }),
    ).toEqual({ count: 2, tone: "amber" });
  });
});

describe("dismissed alerts", () => {
  it("reads the stored list and nothing else", () => {
    expect(parseDismissed(null)).toEqual([]);
    expect(parseDismissed("not json")).toEqual([]);
    expect(parseDismissed('{"a":1}')).toEqual([]);
    expect(parseDismissed('["a", 2, "b"]')).toEqual(["a", "b"]);
  });

  it("adds an id once, forgets ids whose alert is gone, and stays bounded", () => {
    const open = [alert({ id: "a" }), alert({ id: "b" }), alert({ id: "c" })];
    expect(withDismissed(["a", "gone"], "b", open)).toEqual(["a", "b"]);
    expect(withDismissed(["a", "b"], "a", open)).toEqual(["b", "a"]);
    const many = Array.from({ length: DISMISSED_ALERTS_MAX + 5 }, (_, index) => `x${index}`);
    const kept = withDismissed(
      many,
      "last",
      many.map((id) => alert({ id })),
    );
    expect(kept).toHaveLength(DISMISSED_ALERTS_MAX);
    expect(kept.at(-1)).toBe("last");
    expect(kept[0]).toBe("x6");
  });
});
