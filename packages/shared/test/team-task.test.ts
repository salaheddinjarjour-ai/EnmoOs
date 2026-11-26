import { describe, expect, it } from "vitest";
import {
  CreateTeamTaskCommentRequest,
  CreateTeamTaskRequest,
  MoveTeamTaskRequest,
  TEAM_TASK_PRIORITIES,
  TEAM_TASK_STATUSES,
  UpdateTeamTaskRequest,
} from "../src";

describe("team task requests", () => {
  it("needs only a title to add a task, and trims it", () => {
    expect(CreateTeamTaskRequest.parse({ title: "  Plan water delivery " })).toEqual({
      title: "Plan water delivery",
      description: "",
      status: "TODO",
      priority: null,
      dueDate: null,
      assigneeIds: [],
      assigneeId: null,
      clientId: null,
      projectId: null,
    });
  });

  it("refuses a blank title, a long one, and a due date that isn't a day", () => {
    expect(CreateTeamTaskRequest.safeParse({ title: "   " }).success).toBe(false);
    expect(CreateTeamTaskRequest.safeParse({ title: "x".repeat(201) }).success).toBe(false);
    expect(
      CreateTeamTaskRequest.safeParse({ title: "x", dueDate: "2026-11-12T10:00:00Z" }).success,
    ).toBe(false);
  });

  it("needs at least one field to change, and lets fields be cleared", () => {
    expect(UpdateTeamTaskRequest.safeParse({}).success).toBe(false);
    expect(UpdateTeamTaskRequest.parse({ dueDate: null, assigneeId: null })).toEqual({
      dueDate: null,
      assigneeId: null,
    });
  });

  it("gives a task to up to five different people", () => {
    const ids = ["u1", "u2", "u3", "u4", "u5", "u6"];
    expect(CreateTeamTaskRequest.parse({ title: "x", assigneeIds: ids.slice(0, 2) })).toMatchObject(
      {
        assigneeIds: ["u1", "u2"],
      },
    );
    expect(CreateTeamTaskRequest.safeParse({ title: "x", assigneeIds: ids }).success).toBe(false);
    expect(UpdateTeamTaskRequest.safeParse({ assigneeIds: ["u1", "u1"] }).success).toBe(false);
    expect(UpdateTeamTaskRequest.parse({ assigneeIds: [] })).toEqual({ assigneeIds: [] });
  });

  it("moves to the bottom of a column unless told where", () => {
    expect(MoveTeamTaskRequest.parse({ status: "DONE" })).toEqual({
      status: "DONE",
      beforeId: null,
    });
  });

  it("refuses an empty comment", () => {
    expect(CreateTeamTaskCommentRequest.safeParse({ text: "  " }).success).toBe(false);
  });

  it("lists columns left to right, and priorities most urgent first", () => {
    expect(TEAM_TASK_STATUSES).toEqual(["TODO", "IN_PROGRESS", "WAITING", "DONE"]);
    expect(TEAM_TASK_PRIORITIES).toEqual(["URGENT", "HIGH", "MEDIUM", "LOW"]);
  });
});
