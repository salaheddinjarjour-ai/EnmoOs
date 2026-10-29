import type { CalendarGhostItem, CalendarJobItem, PublishStatus } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  clientStatusRows,
  readFailed,
  resetLabel,
  settledRead,
  settledStatusRows,
  upcomingCounts,
} from "./command-model";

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

const nothingElse = { held: 0, unscheduled: 0 };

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
        { kind: "escalated", clientId: "b", postId: "p9" },
        { kind: "failed", clientId: "a", postId: null },
        { kind: "stuck", clientId: "a", postId: null },
        { kind: "budget", clientId: null, postId: null },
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
        ...nothingElse,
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
        ...nothingElse,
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
        ...nothingElse,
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

  it("is not quiet about held posts or approved posts nobody has scheduled", () => {
    const rows = clientStatusRows(clients, {
      approvals: [],
      calendar: [],
      rendering: [],
      alerts: [
        { kind: "held", clientId: "a", postId: "p1" },
        // Good news and bad numbers are alerts too, but not this row's business.
        { kind: "outperforming", clientId: "b", postId: "p2" },
        { kind: "underperforming", clientId: "b", postId: "p3" },
      ],
      approvedPosts: [
        { id: "p2", clientId: "b", status: "APPROVED" },
        { id: "p3", clientId: "b", status: "APPROVED" },
        // Scheduled already: not waiting for a day.
        { id: "p4", clientId: "c", status: "SCHEDULED" },
      ],
    });
    expect(rows.map((row) => [row.id, row.held, row.unscheduled, row.quiet])).toEqual([
      ["b", 0, 2, false],
      ["a", 1, 0, false],
      ["c", 0, 0, true],
    ]);
  });

  it("counts a post held for its client once, as held, not also as waiting for a day", () => {
    const [row] = clientStatusRows([clients[0]!], {
      approvals: [],
      calendar: [],
      rendering: [],
      // p1 stands approved but is held: its client hasn't approved this version.
      alerts: [{ kind: "held", clientId: "a", postId: "p1" }],
      approvedPosts: [
        { id: "p1", clientId: "a", status: "APPROVED" },
        { id: "p2", clientId: "a", status: "APPROVED" },
      ],
    });
    expect(row).toMatchObject({ held: 1, unscheduled: 1, quiet: false });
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

describe("settledStatusRows", () => {
  const read = {
    approvals: [{ client: { id: "c", name: "Cedar Clinic" }, canDecide: true }],
    calendar: [],
    rendering: [],
    alerts: [],
    campaigns: [],
    approvedPosts: [],
  };

  it("draws no rows until every read has landed, so rows never gain pills or move after", () => {
    expect(settledStatusRows(undefined, read)).toBeNull();
    for (const source of Object.keys(read)) {
      expect(settledStatusRows(clients, { ...read, [source]: undefined })).toBeNull();
    }
  });

  it("then draws them once, in their final order", () => {
    expect(settledStatusRows(clients, read)?.map((row) => [row.id, row.waiting])).toEqual([
      ["c", 1],
      ["b", 0],
      ["a", 0],
    ]);
  });
});

describe("settledRead and readFailed", () => {
  const approval = { client: { id: "c", name: "Cedar Clinic" }, canDecide: true };

  it("waits while a read loads, and counts a read that failed with nothing as empty", () => {
    expect(settledRead({ data: undefined, isError: false })).toBeUndefined();
    expect(settledRead({ data: undefined, isError: true })).toEqual([]);
    expect(readFailed({ data: undefined, isError: true })).toBe(true);
  });

  // TanStack keeps the last data when a background refetch fails (an API restart, a 5xx).
  it("keeps the last good data when a refetch fails, so a client's counts aren't wiped", () => {
    expect(settledRead({ data: [approval], isError: true })).toEqual([approval]);
    expect(readFailed({ data: { used: 1 }, isError: true })).toBe(false);
    expect(
      settledStatusRows(clients, {
        approvals: settledRead({ data: [approval], isError: true }),
        calendar: [],
        rendering: [],
        alerts: [],
        campaigns: [],
        approvedPosts: [],
      })?.find((row) => row.id === "c"),
    ).toMatchObject({ waiting: 1, quiet: false });
  });
});

describe("resetLabel", () => {
  it("names the UTC reset time", () => {
    expect(resetLabel("2027-02-02T00:00:00.000Z")).toBe("resets 00:00 UTC");
  });
});
