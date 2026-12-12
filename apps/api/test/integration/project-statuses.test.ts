import type { ProjectDto, ProjectNoteListResponse } from "@enmo/shared";
import type { InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createUser } from "../helpers/factories";

/*
 * Each stage of a project has its own statuses (PROJECT_STAGES[…].statuses): the one chosen sets
 * the general status the boards go by, a new stage starts at its first, and a project from before
 * shows its stage's first of its kind.
 */

let t: TestApp;
let cookie: CookieHeader;

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  t.clock.set(Date.now());
  cookie = await sessionCookieFor(await createUser({ role: "EDITOR" }));
});

type Method = NonNullable<InjectOptions["method"]>;

function send(method: Method, url: string, payload?: object) {
  return t.app.inject({ method, url, headers: browserHeaders(cookie), payload });
}

async function create(payload: object = {}): Promise<ProjectDto> {
  const response = await send("POST", "/v1/projects", { name: "Ordering system", ...payload });
  expect(response.statusCode).toBe(201);
  return response.json<ProjectDto>();
}

async function update(id: string, payload: object): Promise<ProjectDto> {
  const response = await send("PATCH", `/v1/projects/${id}`, payload);
  expect(response.statusCode).toBe(200);
  return response.json<ProjectDto>();
}

describe("a project's status in its stage", () => {
  it("starts a new project at its stage's first status", async () => {
    const project = await create();
    expect(project).toMatchObject({
      stage: "offer",
      stageStatus: "offer.new",
      status: "WAITING_START",
    });
  });

  it("sets the general status from the stage's own, and refuses another stage's", async () => {
    const project = await create();
    expect(await update(project.id, { stageStatus: "offer.sent" })).toMatchObject({
      stageStatus: "offer.sent",
      status: "WAITING_CLIENT",
    });
    const refused = await send("PATCH", `/v1/projects/${project.id}`, {
      stageStatus: "build.developing",
    });
    expect(refused.statusCode).toBe(422);

    const notes = (
      await send("GET", `/v1/projects/${project.id}/notes`)
    ).json<ProjectNoteListResponse>();
    expect(notes.items.filter((note) => note.kind === "status").map((note) => note.change)).toEqual(
      [{ from: "offer.new", to: "offer.sent" }],
    );
  });

  it("starts a new stage at its first status, or at one that comes with it", async () => {
    const project = await create();
    await update(project.id, { stageStatus: "offer.sent" });
    expect(await update(project.id, { stage: "agree" })).toMatchObject({
      stageStatus: "agree.not-started",
      status: "WAITING_START",
    });
    expect(
      await update(project.id, { stage: "build", stageStatus: "build.developing" }),
    ).toMatchObject({ stageStatus: "build.developing", status: "RUNNING" });
  });

  it("keeps the status shown for a kind alone when it is of that kind, else shows the kind", async () => {
    const project = await create({ stage: "build" });
    await update(project.id, { stageStatus: "build.testing" });
    expect(await update(project.id, { status: "RUNNING", health: "ATTENTION" })).toMatchObject({
      stageStatus: "build.testing",
      status: "RUNNING",
    });
    expect(await update(project.id, { status: "PAUSED" })).toMatchObject({
      stageStatus: null,
      status: "PAUSED",
    });
  });

  it("shows a project from before its general status, with no guess", async () => {
    const project = await create({ stage: "discover" });
    await testDb().project.update({
      where: { id: project.id },
      data: { stageStatus: null, status: "DONE" },
    });
    const list = (await send("GET", "/v1/projects")).json<{ items: ProjectDto[] }>();
    expect(list.items.find((item) => item.id === project.id)).toMatchObject({
      stageStatus: null,
      status: "DONE",
    });
    // Choosing one from the stage's list replaces it, and the history says what it was.
    await update(project.id, { stageStatus: "discover.writing" });
    const notes = (
      await send("GET", `/v1/projects/${project.id}/notes`)
    ).json<ProjectNoteListResponse>();
    expect(notes.items.find((note) => note.kind === "status")?.change).toEqual({
      from: "DONE",
      to: "discover.writing",
    });
  });
});
