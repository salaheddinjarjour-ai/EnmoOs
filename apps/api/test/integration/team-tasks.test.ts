import type { Client } from "@enmo/db";
import type {
  TeamTaskActivityDto,
  TeamTaskActivityResponse,
  TeamTaskCardDto,
  TeamTaskListResponse,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";

/*
 * Team tasks: adding, giving to a teammate, editing, moving across and within columns, deleting
 * and bringing back, comments, the history every change leaves, and who may do what.
 */

let t: TestApp;
let client: Client;
let cookies: Record<"admin" | "manager" | "editor" | "other", CookieHeader>;
let ids: Record<"admin" | "manager" | "editor" | "other", string>;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.parse("2026-11-09T09:00:00.000Z"));
  const admin = await createUser({ role: "ADMIN", name: "Ada Admin" });
  const manager = await createUser({ role: "MANAGER", name: "Maya Manager" });
  const editor = await createUser({ role: "EDITOR", name: "Layla Editor" });
  const other = await createUser({ role: "EDITOR", name: "Omar Editor" });
  ids = { admin: admin.id, manager: manager.id, editor: editor.id, other: other.id };
  cookies = {
    admin: await sessionCookieFor(admin),
    manager: await sessionCookieFor(manager),
    editor: await sessionCookieFor(editor),
    other: await sessionCookieFor(other),
  };
  client = await createClient({ name: "Qahwa Co" });
});

/* ── helpers ── */

type Who = keyof typeof cookies | "nobody";

function call(method: "GET" | "POST" | "PATCH", url: string, who: Who, payload?: unknown) {
  return t.app.inject({
    method,
    url,
    headers: browserHeaders(who === "nobody" ? undefined : cookies[who]),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

async function add(body: Record<string, unknown>, who: Who = "editor") {
  const response = await call("POST", "/v1/team-tasks", who, body);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<TeamTaskCardDto>();
}

async function board(query = "", who: Who = "editor") {
  const response = await call("GET", `/v1/team-tasks${query}`, who);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<TeamTaskListResponse>();
}

async function move(id: string, body: Record<string, unknown>, who: Who = "editor") {
  const response = await call("POST", `/v1/team-tasks/${id}/move`, who, body);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<TeamTaskCardDto>();
}

async function history(id: string) {
  const response = await call("GET", `/v1/team-tasks/${id}/activity`, "editor");
  expect(response.statusCode, response.body).toBe(200);
  return response.json<TeamTaskActivityResponse>().items;
}

/** A column's titles, top to bottom. */
async function column(status: string) {
  return (await board()).items.filter((task) => task.status === status).map((task) => task.title);
}

/* ── adding ── */

describe("adding a task", () => {
  it("needs only a title, numbers it, and records who added it", async () => {
    const task = await add({ title: "  Plan team building  " });
    expect(task).toMatchObject({
      title: "Plan team building",
      description: "",
      status: "TODO",
      priority: null,
      dueDate: null,
      assignee: null,
      client: null,
      createdBy: { id: ids.editor, name: "Layla Editor" },
      commentCount: 0,
      completedAt: null,
    });
    const second = await add({ title: "Organize first aid training" });
    expect(second.number).toBe(task.number + 1);
    expect((await history(task.id)).map((entry) => entry.kind)).toEqual(["created"]);
  });

  it("takes every field, and puts a new task at the top of its column", async () => {
    await add({ title: "Older", status: "IN_PROGRESS" });
    const task = await add({
      title: "Find an electrician",
      description: "For the generator",
      status: "IN_PROGRESS",
      priority: "HIGH",
      dueDate: "2026-11-12",
      assigneeId: ids.other,
      clientId: client.id,
    });
    expect(task).toMatchObject({
      status: "IN_PROGRESS",
      priority: "HIGH",
      dueDate: "2026-11-12",
      assignee: { id: ids.other, name: "Omar Editor" },
      client: { id: client.id, name: "Qahwa Co" },
    });
    expect(await column("IN_PROGRESS")).toEqual(["Find an electrician", "Older"]);
  });

  it("marks a task added straight to Done as finished", async () => {
    const task = await add({ title: "Bought cartridges", status: "DONE" });
    expect(task.completedAt).toBe("2026-11-09T09:00:00.000Z");
  });

  it("refuses a blank title, a deactivated teammate and an unknown client", async () => {
    expect((await call("POST", "/v1/team-tasks", "editor", { title: "   " })).statusCode).toBe(400);
    const gone = await createUser({ role: "EDITOR", isActive: false });
    const toGone = await call("POST", "/v1/team-tasks", "editor", {
      title: "x",
      assigneeId: gone.id,
    });
    expect(toGone.statusCode).toBe(404);
    const archived = await createClient({ archivedAt: new Date() });
    const toArchived = await call("POST", "/v1/team-tasks", "editor", {
      title: "x",
      clientId: archived.id,
    });
    expect(toArchived.statusCode).toBe(404);
    expect(await testDb().teamTask.count()).toBe(0);
  });

  it("needs a session", async () => {
    expect((await call("POST", "/v1/team-tasks", "nobody", { title: "x" })).statusCode).toBe(401);
    expect((await call("GET", "/v1/team-tasks", "nobody")).statusCode).toBe(401);
  });
});

/* ── the board ── */

describe("the board", () => {
  it("shows tasks finished in the last 30 days, and counts the older ones", async () => {
    const recent = await add({ title: "Recent", status: "DONE" });
    const old = await add({ title: "Old", status: "DONE" });
    await testDb().teamTask.update({
      where: { id: old.id },
      data: { completedAt: new Date("2026-09-01T09:00:00.000Z") },
    });
    const open = await add({ title: "Open" });

    const shown = await board();
    expect(shown.items.map((task) => task.id).sort()).toEqual([open.id, recent.id].sort());
    expect(shown.olderDoneCount).toBe(1);

    const year = await board("?doneDays=365");
    expect(year.items).toHaveLength(3);
    expect(year.olderDoneCount).toBe(0);
  });

  it("is the same for every role", async () => {
    await add({ title: "Shared" });
    for (const who of ["admin", "manager", "other"] as const) {
      expect((await board("", who)).items.map((task) => task.title)).toEqual(["Shared"]);
    }
  });
});

/* ── editing ── */

describe("editing a task", () => {
  it("changes the fields and writes each change into the history", async () => {
    const task = await add({ title: "Draft", priority: "LOW", assigneeId: ids.editor });
    const response = await call("PATCH", `/v1/team-tasks/${task.id}`, "other", {
      title: "Final",
      description: "Only the description: no history line",
      priority: "URGENT",
      dueDate: "2026-11-20",
      assigneeId: ids.other,
      clientId: client.id,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<TeamTaskCardDto>()).toMatchObject({
      title: "Final",
      description: "Only the description: no history line",
      priority: "URGENT",
      dueDate: "2026-11-20",
      assignee: { id: ids.other },
      client: { id: client.id },
    });

    const lines = (await history(task.id)).filter((entry) => entry.kind !== "created");
    const byKind = Object.fromEntries(lines.map((entry) => [entry.kind, entry]));
    expect(Object.keys(byKind).sort()).toEqual(["assignee", "client", "due", "priority", "title"]);
    expect(byKind.title!.change).toEqual({ from: "Draft", to: "Final" });
    expect(byKind.priority!.change).toEqual({ from: "LOW", to: "URGENT" });
    expect(byKind.due!.change).toEqual({ from: null, to: "2026-11-20" });
    expect(byKind.assignee!.change).toEqual({ from: "Layla Editor", to: "Omar Editor" });
    expect(byKind.client!.change).toEqual({ from: null, to: "Qahwa Co" });
    expect(lines.every((entry) => entry.actor?.id === ids.other)).toBe(true);
  });

  it("writes no history when nothing really changed, and clears fields with null", async () => {
    const task = await add({ title: "Same", dueDate: "2026-11-20", assigneeId: ids.editor });
    await call("PATCH", `/v1/team-tasks/${task.id}`, "editor", {
      title: "Same",
      assigneeId: ids.editor,
    });
    expect((await history(task.id)).map((entry) => entry.kind)).toEqual(["created"]);

    const cleared = await call("PATCH", `/v1/team-tasks/${task.id}`, "editor", {
      dueDate: null,
      assigneeId: null,
    });
    expect(cleared.json<TeamTaskCardDto>()).toMatchObject({ dueDate: null, assignee: null });
  });

  it("refuses an empty change and an unknown task", async () => {
    const task = await add({ title: "x" });
    expect((await call("PATCH", `/v1/team-tasks/${task.id}`, "editor", {})).statusCode).toBe(400);
    expect(
      (await call("PATCH", "/v1/team-tasks/missing", "editor", { title: "y" })).statusCode,
    ).toBe(404);
  });
});

/* ── deleting ── */

describe("deleting a task", () => {
  it("is for the person who added it, or a manager", async () => {
    const task = await add({ title: "Mine" }, "editor");
    const byOther = await call("PATCH", `/v1/team-tasks/${task.id}`, "other", { archived: true });
    expect(byOther.statusCode).toBe(403);

    const byAuthor = await call("PATCH", `/v1/team-tasks/${task.id}`, "editor", { archived: true });
    expect(byAuthor.statusCode).toBe(200);
    expect((await board()).items).toEqual([]);

    const theirs = await add({ title: "Theirs" }, "other");
    const byManager = await call("PATCH", `/v1/team-tasks/${theirs.id}`, "manager", {
      archived: true,
    });
    expect(byManager.statusCode).toBe(200);
  });

  it("can be undone, and a deleted task can't be changed otherwise", async () => {
    const task = await add({ title: "Oops" });
    await call("PATCH", `/v1/team-tasks/${task.id}`, "editor", { archived: true });
    expect(
      (await call("PATCH", `/v1/team-tasks/${task.id}`, "editor", { title: "x" })).statusCode,
    ).toBe(404);
    expect(
      (await call("POST", `/v1/team-tasks/${task.id}/move`, "editor", { status: "DONE" }))
        .statusCode,
    ).toBe(404);

    const back = await call("PATCH", `/v1/team-tasks/${task.id}`, "editor", { archived: false });
    expect(back.statusCode, back.body).toBe(200);
    expect((await board()).items.map((item) => item.id)).toEqual([task.id]);
  });
});

/* ── moving ── */

describe("moving a task", () => {
  it("finishes a task in Done and reopens it out of Done, with a history line each", async () => {
    const task = await add({ title: "Order coffee" });
    t.clock.set(Date.parse("2026-11-10T15:00:00.000Z"));
    const done = await move(task.id, { status: "DONE" });
    expect(done).toMatchObject({ status: "DONE", completedAt: "2026-11-10T15:00:00.000Z" });

    const reopened = await move(task.id, { status: "IN_PROGRESS" });
    expect(reopened).toMatchObject({ status: "IN_PROGRESS", completedAt: null });

    const changes = (await history(task.id))
      .filter((entry) => entry.kind === "status")
      .map((entry) => entry.change);
    expect(changes).toEqual([
      { from: "TODO", to: "DONE" },
      { from: "DONE", to: "IN_PROGRESS" },
    ]);
  });

  it("orders a column: above a card, or at the bottom", async () => {
    const c = await add({ title: "C" });
    const b = await add({ title: "B" });
    const a = await add({ title: "A" });
    expect(await column("TODO")).toEqual(["A", "B", "C"]);

    await move(a.id, { status: "TODO", beforeId: null });
    expect(await column("TODO")).toEqual(["B", "C", "A"]);
    await move(a.id, { status: "TODO", beforeId: c.id });
    expect(await column("TODO")).toEqual(["B", "A", "C"]);
    await move(c.id, { status: "TODO", beforeId: b.id });
    expect(await column("TODO")).toEqual(["C", "B", "A"]);

    // Reordering inside a column is not a change of status: no history line.
    expect((await history(a.id)).map((entry) => entry.kind)).toEqual(["created"]);
  });

  it("keeps the order when cards were squeezed close together", async () => {
    const first = await add({ title: "First" });
    const second = await add({ title: "Second" });
    await testDb().teamTask.update({ where: { id: second.id }, data: { position: 0 } });
    await testDb().teamTask.update({ where: { id: first.id }, data: { position: 1e-9 } });
    const third = await add({ title: "Third", status: "WAITING" });
    await move(third.id, { status: "TODO", beforeId: first.id });
    expect(await column("TODO")).toEqual(["Second", "Third", "First"]);
  });

  it("refuses to go above a card in another column, or above itself", async () => {
    const todo = await add({ title: "Todo" });
    const done = await add({ title: "Done", status: "DONE" });
    const across = await call("POST", `/v1/team-tasks/${todo.id}/move`, "editor", {
      status: "IN_PROGRESS",
      beforeId: done.id,
    });
    expect(across.statusCode).toBe(404);
    const self = await call("POST", `/v1/team-tasks/${todo.id}/move`, "editor", {
      status: "TODO",
      beforeId: todo.id,
    });
    expect(self.statusCode).toBe(404);
  });
});

/* ── comments ── */

describe("comments", () => {
  it("adds a comment to the history and counts it on the card", async () => {
    const task = await add({ title: "Prepare the expense report" });
    const response = await call("POST", `/v1/team-tasks/${task.id}/comments`, "other", {
      text: "  Receipts are in the shared folder  ",
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<TeamTaskActivityDto>()).toMatchObject({
      kind: "comment",
      text: "Receipts are in the shared folder",
      actor: { id: ids.other, name: "Omar Editor" },
      change: null,
    });
    expect((await board()).items[0]!.commentCount).toBe(1);
    expect((await history(task.id)).map((entry) => entry.kind)).toEqual(["created", "comment"]);
  });

  it("refuses an empty comment", async () => {
    const task = await add({ title: "x" });
    const response = await call("POST", `/v1/team-tasks/${task.id}/comments`, "editor", {
      text: "   ",
    });
    expect(response.statusCode).toBe(400);
  });
});

/* ── realtime ── */

it("tells open boards through entity.updated", async () => {
  const task = await add({ title: "Live", clientId: client.id });
  await move(task.id, { status: "DONE" });
  await call("POST", `/v1/team-tasks/${task.id}/comments`, "editor", { text: "Done!" });
  const events = await testDb().realtimeEvent.findMany({ where: { type: "entity.updated" } });
  const payloads = events.map((event) => event.payload as { entity: string; id: string });
  expect(payloads.filter((payload) => payload.entity === "teamTask")).toHaveLength(3);
  expect(payloads.every((payload) => payload.id === task.id)).toBe(true);
});
