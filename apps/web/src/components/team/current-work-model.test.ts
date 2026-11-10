import type { TeamTaskDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import {
  CURRENT_WORK_EMPTY,
  CURRENT_WORK_POLL_MS,
  currentWork,
  needsSomeone,
  workLine,
} from "./current-work-model";

const task = (fields: Partial<TeamTaskDto>): TeamTaskDto => ({
  id: "t1",
  agent: "COPYWRITER",
  action: "copy.write",
  status: "RUNNING",
  postRef: "p1",
  campaignId: "c1",
  campaignName: "Spring",
  clientId: "cl1",
  clientName: "Qahwa Co",
  queuedAt: "2026-11-09T09:00:00.000Z",
  startedAt: "2026-11-09T09:01:00.000Z",
  finishedAt: null,
  updatedAt: "2026-11-09T09:01:00.000Z",
  ...fields,
});

describe("current work", () => {
  it("lists the campaigns whose agents have tasks in hand, each task for what it is", () => {
    const rows = currentWork(
      [
        task({ id: "a", agent: "COPYWRITER" }),
        task({
          id: "b",
          agent: "VISUAL_DIRECTOR",
          startedAt: "2026-11-09T09:02:00.000Z",
          updatedAt: "2026-11-09T09:03:00.000Z",
        }),
        task({ id: "c", agent: "ADAPTER", status: "QUEUED", startedAt: null }),
        task({ id: "w", agent: "VISUAL_DIRECTOR", status: "WAITING" }),
        // Finished work, and work for a client archived since, are not current.
        task({ id: "d", status: "SUCCEEDED" }),
        task({ id: "e", campaignId: "c2", clientId: "gone" }),
        task({
          id: "f",
          campaignId: "c 3",
          campaignName: "Autumn",
          status: "QUEUED",
          updatedAt: "2026-11-09T09:30:00.000Z",
        }),
      ],
      new Set(["cl1"]),
    );
    expect(rows.map((row) => row.id)).toEqual(["c 3", "c1"]);
    expect(rows[1]).toMatchObject({
      name: "Spring",
      clientName: "Qahwa Co",
      working: ["COPYWRITER", "VISUAL_DIRECTOR"],
      queued: 1,
      rendering: 1,
      escalated: 0,
      blocked: 0,
      lastActivity: "2026-11-09T09:03:00.000Z",
      agentsHref: "/brief/c1?view=agents",
      activityHref: "/brief/c1?view=activity",
    });
    expect(rows[0]!.agentsHref).toBe("/brief/c%203?view=agents");
  });

  it("keeps a campaign that only needs a person, and puts it first", () => {
    const rows = currentWork(
      [
        task({ id: "a", updatedAt: "2026-11-09T10:00:00.000Z" }),
        task({ id: "x", campaignId: "c9", status: "ESCALATED" }),
        task({ id: "y", campaignId: "c9", status: "BLOCKED_BUDGET" }),
      ],
      new Set(["cl1"]),
    );
    expect(rows.map((row) => row.id)).toEqual(["c9", "c1"]);
    expect(needsSomeone(rows[0]!)).toBe(true);
    expect(workLine(rows[0]!)).toBe(
      "1 task escalated, needs someone · 1 task stopped by its budget, needs someone",
    );
  });

  it("says who is at work and what waits, in plain words", () => {
    expect(
      workLine({
        working: ["COPYWRITER", "VISUAL_DIRECTOR"],
        queued: 2,
        rendering: 1,
        escalated: 0,
        blocked: 0,
      }),
    ).toBe(
      "Copywriter and Visual Director at work · 2 tasks waiting their turn · 1 task waiting on a render",
    );
    expect(
      workLine({ working: ["ANALYST"], queued: 1, rendering: 0, escalated: 0, blocked: 0 }),
    ).toBe("Analyst at work · 1 task waiting its turn");
  });

  it("reads the list every 15 seconds, and says plainly when nothing is in hand", () => {
    expect(CURRENT_WORK_POLL_MS).toBe(15_000);
    expect(currentWork([], new Set())).toEqual([]);
    expect(CURRENT_WORK_EMPTY).toMatch(/^No agent is working on a campaign right now\./);
  });
});
