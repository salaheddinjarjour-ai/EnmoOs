import type { TeamTaskCardDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { openTasks, taskHref } from "./task-lists";

const ME = { id: "u_me", name: "Moe" };
const AMINA = { id: "u_amina", name: "Amina" };
const CAFE = { id: "c_cafe", name: "Test Cafe" };
const TODAY = "2026-11-09";

function task(number: number, patch: Partial<TeamTaskCardDto> = {}): TeamTaskCardDto {
  return {
    id: `t${number}`,
    number,
    title: `Task ${number}`,
    description: "",
    status: "TODO",
    position: number,
    priority: null,
    dueDate: null,
    assignee: ME,
    client: null,
    project: null,
    assignees: [],
    createdBy: AMINA,
    commentCount: 0,
    completedAt: null,
    archivedAt: null,
    createdAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-01T09:00:00.000Z",
    ...patch,
  };
}

const order = (tasks: TeamTaskCardDto[]) =>
  openTasks(tasks, {}, 10, TODAY).items.map((t) => t.number);

describe("openTasks", () => {
  it("leaves out finished and deleted tasks, and those of other people or clients", () => {
    const tasks = [
      task(1),
      task(2, { status: "DONE" }),
      task(3, { archivedAt: "2026-11-02T09:00:00.000Z" }),
      task(4, { assignee: AMINA }),
      task(5, { assignee: null }),
      task(6, { client: CAFE }),
    ];
    const numbers = (filter: { assigneeId?: string; clientId?: string }) =>
      openTasks(tasks, filter, 10, TODAY).items.map((t) => t.number);
    expect(numbers({ assigneeId: ME.id })).toEqual([1, 6]);
    expect(numbers({ clientId: CAFE.id })).toEqual([6]);
    expect(numbers({ assigneeId: ME.id, clientId: CAFE.id })).toEqual([6]);
    expect(openTasks(tasks, {}, 10, TODAY).total).toBe(4);
  });

  it("puts overdue and today first, earliest first, whatever their priority", () => {
    expect(
      order([
        task(1, { priority: "URGENT" }),
        task(2, { dueDate: TODAY, priority: "LOW" }),
        task(3, { dueDate: "2026-11-02" }),
      ]),
    ).toEqual([3, 2, 1]);
  });

  it("then urgent before high before medium before low before none, even undated", () => {
    expect(
      order([
        task(1, { dueDate: "2026-11-30", priority: "LOW" }),
        task(2, { priority: "URGENT" }),
        task(3, { dueDate: "2026-11-12" }),
        task(4, { priority: "HIGH", dueDate: "2026-12-01" }),
        task(5, { priority: "MEDIUM" }),
      ]),
    ).toEqual([2, 4, 5, 1, 3]);
  });

  it("then the earliest due, undated last, then in progress before waiting before to do", () => {
    expect(
      order([
        task(1),
        task(2, { dueDate: "2026-11-20" }),
        task(3, { dueDate: "2026-11-13" }),
        task(4, { status: "WAITING" }),
        task(5, { status: "IN_PROGRESS" }),
        task(6, { dueDate: "2026-11-20", status: "IN_PROGRESS" }),
      ]),
    ).toEqual([3, 6, 2, 5, 4, 1]);
  });

  it("keeps the first few and counts them all", () => {
    const list = openTasks([task(1), task(2), task(3)], {}, 2, TODAY);
    expect(list.items.map((t) => t.number)).toEqual([1, 2]);
    expect(list.total).toBe(3);
  });
});

describe("taskHref", () => {
  it("opens the task on the board searched for its number", () => {
    expect(taskHref({ id: "t12", number: 12 })).toBe("/tasks?q=%2312&task=t12");
  });
});
