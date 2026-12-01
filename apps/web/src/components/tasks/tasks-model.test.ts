import type { TeamTaskActivityDto, TeamTaskCardDto } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { dropTargetOf } from "./TaskBoard";
import { changesOf, draftOf } from "./TaskDialog";
import {
  activitySentence,
  applyMove,
  columnsOf,
  dueInfo,
  filterTasks,
  formatDay,
  isFiltered,
  myOpenTaskIds,
  newlyGivenToMe,
  NO_FILTERS,
  openTasksFor,
} from "./tasks-model";

const ME = "u-me";
const SARA = { id: "u-sara", name: "Sara Haddad" };
const ME_REF = { id: ME, name: "Layla Editor" };

function task(fields: Partial<TeamTaskCardDto> = {}): TeamTaskCardDto {
  return {
    id: "t1",
    number: 1,
    title: "Send the report",
    description: "",
    status: "TODO",
    position: 0,
    priority: null,
    dueDate: null,
    assignee: null,
    assignees: [],
    client: null,
    project: null,
    createdBy: ME_REF,
    commentCount: 0,
    completedAt: null,
    archivedAt: null,
    createdAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-01T09:00:00.000Z",
    ...fields,
  };
}

describe("filterTasks", () => {
  const tasks = [
    task({ id: "a", number: 7, assignee: ME_REF, createdBy: SARA }),
    task({ id: "b", number: 8, assignee: SARA, client: { id: "c1", name: "Qahwa Co" } }),
    task({ id: "c", number: 9, title: "Order coffee", createdBy: SARA }),
  ];
  const ids = (filters: Partial<typeof NO_FILTERS>) =>
    filterTasks(tasks, { ...NO_FILTERS, ...filters }, ME).map((t) => t.id);

  it("shows everything with no filters", () => {
    expect(ids({})).toEqual(["a", "b", "c"]);
    expect(isFiltered(NO_FILTERS)).toBe(false);
  });

  it("narrows to my tasks, or the ones I gave out", () => {
    expect(ids({ view: "mine" })).toEqual(["a"]);
    expect(ids({ view: "created" })).toEqual(["b"]);
  });

  it("narrows to a person, or to the unassigned", () => {
    expect(ids({ assigneeId: SARA.id })).toEqual(["b"]);
    expect(ids({ assigneeId: "none" })).toEqual(["c"]);
  });

  it("counts a task given to several people as each one's", () => {
    const shared = task({ id: "s", assignee: SARA, assignees: [SARA, ME_REF] });
    expect(filterTasks([shared], { ...NO_FILTERS, view: "mine" }, ME).map((t) => t.id)).toEqual([
      "s",
    ]);
    expect(
      filterTasks([shared], { ...NO_FILTERS, assigneeId: SARA.id }, ME).map((t) => t.id),
    ).toEqual(["s"]);
    expect(openTasksFor([shared], ME)).toBe(1);
    expect(filterTasks([shared], { ...NO_FILTERS, search: "layla" }, ME)).toHaveLength(1);
  });

  it("narrows to a client", () => {
    expect(ids({ clientId: "c1" })).toEqual(["b"]);
  });

  it("searches titles, people, clients and the number, every word", () => {
    expect(ids({ search: "coffee" })).toEqual(["c"]);
    expect(ids({ search: "#8" })).toEqual(["b"]);
    expect(ids({ search: "qahwa report" })).toEqual(["b"]);
    expect(ids({ search: "sara coffee" })).toEqual([]);
    expect(isFiltered({ ...NO_FILTERS, search: "  " })).toBe(false);
  });

  it("takes #number as that task only, with or without other words", () => {
    const numbered = [
      task({ id: "one", number: 1 }),
      task({ id: "ten", number: 10 }),
      task({ id: "mentions", number: 2, title: "Follow up on #1" }),
    ];
    const found = (search: string) =>
      filterTasks(numbered, { ...NO_FILTERS, search }, ME).map((t) => t.id);
    expect(found("#1")).toEqual(["one"]);
    expect(found("#10")).toEqual(["ten"]);
    expect(found("#1 report")).toEqual(["one"]);
    expect(found("#1 coffee")).toEqual([]);
    expect(found("follow")).toEqual(["mentions"]);
  });
});

describe("columnsOf", () => {
  it("gives four columns in order, each sorted by position", () => {
    const columns = columnsOf([
      task({ id: "late", status: "DONE", position: 2 }),
      task({ id: "early", status: "DONE", position: 1 }),
      task({ id: "wait", status: "WAITING" }),
    ]);
    expect(columns.map((column) => column.label)).toEqual([
      "To do",
      "In progress",
      "Waiting for approval",
      "Done",
    ]);
    expect(columns[3]!.tasks.map((t) => t.id)).toEqual(["early", "late"]);
    expect(columns[0]!.tasks).toEqual([]);
  });
});

describe("openTasksFor", () => {
  it("counts the person's tasks that aren't done", () => {
    expect(
      openTasksFor(
        [
          task({ id: "a", assignee: ME_REF }),
          task({ id: "b", assignee: ME_REF, status: "WAITING" }),
          task({ id: "c", assignee: ME_REF, status: "DONE" }),
          task({ id: "d", assignee: SARA }),
        ],
        ME,
      ),
    ).toBe(2);
  });
});

describe("dueInfo", () => {
  const TODAY = "2026-11-09"; // a Monday

  it("reads relative to today", () => {
    expect(dueInfo("2026-11-05", "TODO", TODAY)).toEqual({
      label: "Overdue · 5 Nov",
      tone: "overdue",
    });
    expect(dueInfo("2026-11-09", "IN_PROGRESS", TODAY)).toEqual({ label: "Today", tone: "today" });
    expect(dueInfo("2026-11-10", "TODO", TODAY)).toEqual({ label: "Tomorrow", tone: "soon" });
    expect(dueInfo("2026-11-13", "TODO", TODAY)).toEqual({ label: "Friday", tone: "soon" });
    expect(dueInfo("2026-11-20", "TODO", TODAY)).toEqual({ label: "20 Nov", tone: "later" });
  });

  it("never calls a finished task overdue", () => {
    expect(dueInfo("2026-11-05", "DONE", TODAY)).toEqual({ label: "5 Nov", tone: "done" });
  });

  it("names the year only outside this one", () => {
    expect(formatDay("2027-01-04", TODAY)).toBe("4 Jan 2027");
  });
});

describe("applyMove", () => {
  const board = [
    task({ id: "a", status: "TODO", position: 0 }),
    task({ id: "b", status: "TODO", position: 1 }),
    task({ id: "c", status: "DONE", position: 5, completedAt: "2026-11-01T10:00:00.000Z" }),
  ];
  const now = new Date("2026-11-09T12:00:00.000Z");
  const order = (tasks: TeamTaskCardDto[], status: TeamTaskCardDto["status"]) =>
    columnsOf(tasks)
      .find((column) => column.status === status)!
      .tasks.map((t) => t.id);

  it("puts a card at the bottom of another column and marks it finished", () => {
    const moved = applyMove(board, "a", "DONE", null, now);
    expect(order(moved, "DONE")).toEqual(["c", "a"]);
    expect(moved.find((t) => t.id === "a")!.completedAt).toBe(now.toISOString());
  });

  it("puts a card above another one", () => {
    expect(order(applyMove(board, "b", "TODO", "a", now), "TODO")).toEqual(["b", "a"]);
    expect(order(applyMove(board, "c", "TODO", "b", now), "TODO")).toEqual(["a", "c", "b"]);
  });

  it("reopens a finished card", () => {
    expect(applyMove(board, "c", "TODO", null, now).find((t) => t.id === "c")!.completedAt).toBe(
      null,
    );
  });
});

describe("dropTargetOf", () => {
  const board = [task({ id: "a", status: "WAITING" })];

  it("reads a column or a card", () => {
    expect(dropTargetOf("column:DONE", board)).toEqual({ status: "DONE", beforeId: null });
    expect(dropTargetOf("card:a", board)).toEqual({ status: "WAITING", beforeId: "a" });
    expect(dropTargetOf("card:gone", board)).toBeNull();
  });
});

describe("changesOf", () => {
  it("sends only what changed, with blanks as null", () => {
    const current = task({ priority: "HIGH", dueDate: "2026-11-12", assignee: SARA });
    expect(changesOf(current, draftOf(current))).toEqual({});
    expect(
      changesOf(current, {
        ...draftOf(current),
        title: " New title ",
        priority: "",
        assigneeIds: [],
      }),
    ).toEqual({ title: "New title", priority: null, assigneeIds: [] });
    expect(changesOf(current, { ...draftOf(current), assigneeIds: [SARA.id, ME] })).toEqual({
      assigneeIds: [SARA.id, ME],
    });
  });
});

describe("activitySentence", () => {
  const entry = (fields: Partial<TeamTaskActivityDto>): TeamTaskActivityDto => ({
    id: "e1",
    kind: "created",
    actor: ME_REF,
    text: "",
    change: null,
    createdAt: "2026-11-09T09:00:00.000Z",
    ...fields,
  });

  it("says each change in words", () => {
    expect(activitySentence(entry({}))).toBe("added this task");
    expect(activitySentence(entry({ kind: "status", change: { from: "TODO", to: "DONE" } }))).toBe(
      "moved this to Done",
    );
    expect(
      activitySentence(entry({ kind: "assignee", change: { from: null, to: "Sara Haddad" } })),
    ).toBe("gave this to Sara Haddad");
    expect(
      activitySentence(entry({ kind: "assignee", change: { from: "Sara Haddad", to: null } })),
    ).toBe("took Sara Haddad off this");
    expect(
      activitySentence(entry({ kind: "priority", change: { from: null, to: "URGENT" } })),
    ).toBe("set the priority to Urgent");
    expect(activitySentence(entry({ kind: "due", change: { from: "2026-11-12", to: null } }))).toBe(
      "removed the due date",
    );
  });
});

describe("newlyGivenToMe", () => {
  it("announces only open tasks a teammate newly gave me", () => {
    const before = myOpenTaskIds([task({ id: "old", assignee: ME_REF, createdBy: SARA })], ME);
    const now = [
      task({ id: "old", assignee: ME_REF, createdBy: SARA }),
      task({ id: "new", assignee: ME_REF, createdBy: SARA }),
      task({ id: "self", assignee: ME_REF, createdBy: ME_REF }),
      task({ id: "done", assignee: ME_REF, createdBy: SARA, status: "DONE" }),
      task({ id: "hers", assignee: SARA, createdBy: SARA }),
    ];
    expect(newlyGivenToMe(before, now, ME).map((t) => t.id)).toEqual(["new"]);
  });
});
