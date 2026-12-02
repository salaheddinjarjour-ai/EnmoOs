import type { AlertDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  BELL_STALE_DAYS,
  bellAlerts,
  bellBadge,
  dismissalKey,
  dismissedAlertsKey,
  DISMISSED_ALERTS_MAX,
  parseDismissed,
  prunedDismissed,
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
    expect(
      bellAlerts([fresh, stale, edge, dismissed], new Set([dismissalKey(dismissed)]), NOW),
    ).toEqual({
      current: [fresh, edge],
      older: [stale],
    });
  });

  it("hides a dismissed alert until it goes, and shows it when it comes back", () => {
    const spent = alert({ id: "budget", kind: "budget", createdAt: daysAgo(1) });
    let kept = withDismissed([], dismissalKey(spent), [spent]);
    expect(bellAlerts([spent], new Set(kept), NOW).current).toEqual([]);
    // Still open on the next fetch: the dismissal stands.
    expect(prunedDismissed(kept, [spent])).toBeNull();

    // The budget resets: the alert is gone from the next fetch, and the dismissal with it.
    kept = prunedDismissed(kept, []) ?? kept;
    expect(kept).toEqual([]);
    // It runs out again: the same id, shown and counted again.
    const again = alert({ id: "budget", kind: "budget", createdAt: daysAgo(0) });
    expect(bellAlerts([again], new Set(kept), NOW).current).toEqual([again]);
  });

  it("shows an alert that came back between two fetches, though its id is the same", () => {
    // Dismissed yesterday, the browser closed while it went and came back: a new occurrence.
    const yesterday = alert({ id: "held:p1", kind: "held", createdAt: daysAgo(1) });
    const today = alert({ id: "held:p1", kind: "held", createdAt: daysAgo(0) });
    const kept = withDismissed([], dismissalKey(yesterday), [yesterday]);
    expect(bellAlerts([today], new Set(kept), NOW).current).toEqual([today]);
    expect(prunedDismissed(kept, [today])).toEqual([]);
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
    // A teammate waiting for a reset link.
    expect(bellBadge({ ...none, alerts: [], resetRequests: 1 })).toEqual({
      count: 1,
      tone: "amber",
    });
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

  it("adds a dismissal once, forgets those whose alert is gone, and stays bounded", () => {
    const [a, b, c] = ["a", "b", "c"].map((id) => alert({ id }));
    const key = (one: AlertDto | undefined) => dismissalKey(one!);
    const open = [a!, b!, c!];
    expect(withDismissed([key(a), "gone@then"], key(b), open)).toEqual([key(a), key(b)]);
    expect(withDismissed([key(a), key(b)], key(a), open)).toEqual([key(b), key(a)]);
    const many = Array.from({ length: DISMISSED_ALERTS_MAX + 5 }, (_, index) =>
      alert({ id: `x${index}` }),
    );
    const kept = withDismissed(many.map(dismissalKey), "last@now", [
      ...many,
      alert({ id: "last", createdAt: "now" }),
    ]);
    expect(kept).toHaveLength(DISMISSED_ALERTS_MAX);
    expect(kept.at(-1)).toBe("last@now");
    expect(kept[0]).toBe(dismissalKey(many[6]!));
  });

  it("keeps each person's dismissals under their own key", () => {
    expect(dismissedAlertsKey("u1")).not.toBe(dismissedAlertsKey("u2"));
    expect(dismissedAlertsKey("u1")).toBe(dismissedAlertsKey("u1"));
  });
});
