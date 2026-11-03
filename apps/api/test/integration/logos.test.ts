import { MockProvider } from "@enmo/providers";
import type { LogoSetDto, LogoSetListResponse } from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { processors } from "../../src/jobs/registry";
import { runLogoMake, runLogoRender } from "../../src/orchestrator/logo";
import type { LogoMakeJob, LogoRenderJob } from "../../src/jobs/queues";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  sender,
  type Team,
} from "../helpers/route-fixtures";

/* Logo ideas: three concept marks, no client needed, nothing to approve (orchestrator/logo.ts). */

let t: TestApp;
let team: Team;
let failing: string | null = null;
const send = sender(() => t.app);
const LAST = { isLast: true };

beforeAll(async () => {
  t = await buildTestApp({
    visual: new MockProvider({
      pollsBeforeSuccess: 0,
      outcome: () => (failing ? { state: "failed", error: failing } : null),
    }),
  });
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
});

beforeEach(async () => {
  team = await createTeam();
  failing = null;
});

async function create(body: object = { businessName: "Layali Tea" }): Promise<LogoSetDto> {
  const response = await send("POST", "/v1/logos", team.cookies.editor, body);
  expect(response.statusCode).toBe(201);
  return response.json<LogoSetDto>();
}

async function read(id: string): Promise<LogoSetDto> {
  const response = await send("GET", "/v1/logos", team.cookies.editor);
  expect(response.statusCode).toBe(200);
  const found = response.json<LogoSetListResponse>().items.find((set) => set.id === id);
  if (!found) throw new Error(`no set ${id}`);
  return found;
}

/** Runs the queued renders of a set until nothing more is queued for them. */
async function runRenders(setId: string): Promise<void> {
  const ideas = await testDb().logoIdea.findMany({ where: { setId }, select: { id: true } });
  const ids = new Set(ideas.map((idea) => idea.id));
  const done = new Set<string>();
  for (let round = 0; round < 12; round += 1) {
    const jobs = (await queuedJobs(t.deps, "media")).filter(
      (job) =>
        job.name === "logo.render" &&
        ids.has((job.data as LogoRenderJob).ideaId) &&
        !done.has(String(job.id)),
    );
    if (jobs.length === 0) return;
    for (const job of jobs) {
      done.add(String(job.id));
      await runLogoRender(t.deps, job.data as LogoRenderJob, LAST);
    }
  }
}

async function make(setId: string): Promise<void> {
  const job: LogoMakeJob = { setId };
  await runLogoMake(t.deps, job, LAST);
}

describe("logo ideas", () => {
  it("makes three different concepts for a business that isn't a client", async () => {
    const clients = await testDb().client.count();
    const created = await create({ businessName: "Layali Tea", about: "A tea house" });
    expect(created).toMatchObject({ businessName: "Layali Tea", making: true, ideas: [] });

    await make(created.id);
    const written = await read(created.id);
    expect(written.ideas).toHaveLength(3);
    expect(written.making).toBe(true);
    expect(new Set(written.ideas.map((idea) => idea.concept)).size).toBe(3);

    await runRenders(created.id);
    const finished = await read(created.id);
    expect(finished.making).toBe(false);
    expect(finished.ideas.map((idea) => idea.state)).toEqual(["ready", "ready", "ready"]);
    for (const idea of finished.ideas) expect(idea.url).toBeTruthy();
    // No client, post or approval came of it.
    expect(await testDb().client.count()).toBe(clients);
    const rows = await testDb().logoIdea.findMany({ where: { setId: created.id } });
    for (const row of rows) {
      expect(row.prompt).toContain('"Layali Tea"');
      expect(row.prompt).toContain("no people");
    }
  });

  it("marks a mock render as a stand-in, never a logo", async () => {
    const created = await create();
    await make(created.id);
    await runRenders(created.id);
    const set = await read(created.id);
    expect(set.ideas.every((idea) => idea.standIn)).toBe(true);
  });

  it("says a failed render in plain words, and out of credit as such", async () => {
    failing = "403 not_enough_credits";
    const created = await create();
    await make(created.id);
    await runRenders(created.id);
    const set = await read(created.id);
    expect(set.making).toBe(false);
    expect(set.ideas.map((idea) => idea.state)).toEqual(["failed", "failed", "failed"]);
    expect(set.ideas[0]?.error).toContain("out of credit");
    expect(set.ideas[0]?.error).not.toContain("not_enough");
    expect(set.ideas[0]?.url).toBeNull();
  });

  it("doesn't run the Manager twice when the job runs again", async () => {
    const created = await create();
    await make(created.id);
    await make(created.id);
    expect(await testDb().logoIdea.count({ where: { setId: created.id } })).toBe(3);
  });

  it("times a new set by the server's clock, so a shifted clock doesn't read it as lost", async () => {
    const before = t.clock.now();
    t.clock.set(new Date(before.getTime() + 3 * 3_600_000));
    try {
      const created = await create();
      expect((await read(created.id)).making).toBe(true);
      await make(created.id);
      expect((await read(created.id)).ideas.every((idea) => idea.state === "making")).toBe(true);
    } finally {
      t.clock.set(before);
    }
  });

  it("reads an idea nothing has moved for half an hour as failed", async () => {
    const created = await create();
    await make(created.id);
    await testDb().logoIdea.updateMany({
      where: { setId: created.id },
      data: { updatedAt: new Date(t.clock.now().getTime() - 31 * 60_000) },
    });
    const set = await read(created.id);
    expect(set.making).toBe(false);
    expect(set.ideas[0]?.state).toBe("failed");
  });

  it("refuses an empty name, and needs a session", async () => {
    const blank = await send("POST", "/v1/logos", team.cookies.editor, { businessName: "  " });
    expect(blank.statusCode).toBe(400);
    const anonymous = await send("POST", "/v1/logos", undefined, { businessName: "X" });
    expect(anonymous.statusCode).toBe(401);
    expect((await send("GET", "/v1/logos")).statusCode).toBe(401);
  });

  it("registers its jobs on the queues the job table names", () => {
    expect(processors.agents["logo.make"]).toBeTypeOf("function");
    expect(processors.media["logo.render"]).toBeTypeOf("function");
  });
});
