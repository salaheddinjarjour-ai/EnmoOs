import type { CalendarGhostItem, CalendarJobItem, PublishStatus } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { clientStatusRows, resetLabel, upcomingCounts } from "./command-model";

const base = {
  postId: "p1",
  campaignId: "c1",
  clientName: "Bayt Coffee",
  platform: "INSTAGRAM",
  postType: "REEL",
  date: "2027-02-02",
  timezone: "Asia/Amman",
  title: "Hook",
  thumbUrl: null,
} as const;

let jobs = 0;

function job(clientId: string, status: PublishStatus): CalendarJobItem {
  jobs += 1;
  return {
    ...base,
    clientId,
    kind: "job",
    id: `j${jobs}`,
    variantId: "v1",
    status,
    scheduledFor: "2027-02-02T09:00:00.000Z",
    publishedAt: null,
    liveUrl: null,
    dryRun: true,
    slotSource: "publisher",
    slotReason: null,
    lastError: null,
  };
}

function ghost(clientId: string): CalendarGhostItem {
  return {
    ...base,
    clientId,
    kind: "ghost",
    id: `ghost:${clientId}`,
    postStatus: "APPROVED",
  };
}

const clients = [
  { id: "a", name: "Bayt Coffee", counts: { posts: 12, campaigns: 2, socialAccounts: 2 } },
  { id: "b", name: "Atlas Gym", counts: { posts: 4, campaigns: 1, socialAccounts: 1 } },
  { id: "c", name: "Cedar Clinic", counts: { posts: 0, campaigns: 0, socialAccounts: 0 } },
];

describe("upcomingCounts", () => {
  it("counts jobs still ahead of their slot, and planned posts apart", () => {
    expect(
      upcomingCounts([
        job("a", "SCHEDULED"),
        job("a", "QUEUED"),
        job("a", "PUBLISHING"),
        job("a", "PUBLISHED"),
        job("a", "FAILED"),
        job("a", "CANCELLED"),
        ghost("b"),
      ]),
    ).toEqual({ scheduled: 3, planned: 1 });
  });
});

describe("clientStatusRows", () => {
  it("folds every source into one row per client, the ones that need someone first", () => {
    const rows = clientStatusRows(clients, {
      approvals: [
        { client: { id: "a", name: "Bayt Coffee" }, canDecide: true },
        { client: { id: "a", name: "Bayt Coffee" }, canDecide: false },
      ],
      calendar: [job("a", "SCHEDULED"), job("b", "PUBLISHED"), ghost("b")],
      rendering: [
        { client: { id: "b", name: "Atlas Gym" } },
        { client: { id: "b", name: "Atlas Gym" } },
      ],
      alerts: [
        { kind: "escalated", clientId: "b" },
        { kind: "failed", clientId: "a" },
        { kind: "stuck", clientId: "a" },
        { kind: "budget", clientId: null },
      ],
    });
    expect(rows).toEqual([
      {
        id: "b",
        name: "Atlas Gym",
        posts: 4,
        waiting: 0,
        scheduled: 0,
        rendering: 2,
        needsInput: 1,
        failed: 0,
        quiet: false,
      },
      {
        id: "a",
        name: "Bayt Coffee",
        posts: 12,
        waiting: 1,
        scheduled: 1,
        rendering: 0,
        needsInput: 0,
        failed: 2,
        quiet: false,
      },
      {
        id: "c",
        name: "Cedar Clinic",
        posts: 0,
        waiting: 0,
        scheduled: 0,
        rendering: 0,
        needsInput: 0,
        failed: 0,
        quiet: true,
      },
    ]);
  });

  it("counts a brief waiting on the answer to the Manager's question as needing you", () => {
    const [row] = clientStatusRows([clients[0]!], {
      approvals: [],
      calendar: [],
      rendering: [],
      alerts: [],
      campaigns: [
        { client: { id: "a", name: "Bayt Coffee" }, status: "BRIEFING", clarifyCount: 1 },
        { client: { id: "a", name: "Bayt Coffee" }, status: "BRIEFING", clarifyCount: 0 },
        { client: { id: "a", name: "Bayt Coffee" }, status: "PLANNING", clarifyCount: 1 },
      ],
    });
    expect(row).toMatchObject({ needsInput: 1, quiet: false });
  });

  it("calls a client quiet while nothing waits, fails or asks, however busy it is", () => {
    const [row] = clientStatusRows([clients[0]!], {
      approvals: [],
      calendar: [job("a", "SCHEDULED")],
      rendering: [{ client: { id: "a", name: "Bayt Coffee" } }],
      alerts: [],
    });
    expect(row).toMatchObject({ scheduled: 1, rendering: 1, quiet: true });
  });
});

describe("resetLabel", () => {
  it("names the UTC reset time", () => {
    expect(resetLabel("2027-02-02T00:00:00.000Z")).toBe("resets 00:00 UTC");
  });
});
