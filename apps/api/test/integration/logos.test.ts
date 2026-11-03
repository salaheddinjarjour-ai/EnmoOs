import { MockProvider } from "@enmo/providers";
import type { LogoSetDto, LogoSetListResponse } from "@enmo/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { processors } from "../../src/jobs/registry";
import { runLogoMake, runLogoRender } from "../../src/orchestrator/logo";
import type { LogoMakeJob, LogoRenderJob } from "../../src/jobs/queues";
import { utcDayStart } from "../../src/services/budget";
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

afterEach(() => {
  vi.restoreAllMocks();
});

async function firstIdea(setId: string) {
  return testDb().logoIdea.findFirstOrThrow({ where: { setId }, orderBy: { position: "asc" } });
}

describe("what a logo idea may cost", () => {
  it("claims the idea before the paid call, so a retry can't pay again", async () => {
    const created = await create();
    await make(created.id);
    const idea = await firstIdea(created.id);
    const submit = vi.spyOn(t.deps.visual, "submit").mockRejectedValue(new Error("502 from them"));
    const job = { ideaId: idea.id, attempt: 1 };
    await runLogoRender(t.deps, job, { isLast: false });
    await runLogoRender(t.deps, job, { isLast: false });
    expect(submit).toHaveBeenCalledTimes(1);
    expect((await firstIdea(created.id)).status).toBe("FAILED");
  });

  it("doesn't pay twice when the database loses the answer to a paid call", async () => {
    const created = await create();
    await make(created.id);
    const idea = await firstIdea(created.id);
    const submit = vi.spyOn(t.deps.visual, "submit");
    // The provider took the job, then the write recording it failed.
    const prisma = t.deps.prisma;
    const flaky = new Proxy(prisma, {
      get(target, key, receiver) {
        if (key !== "logoIdea") return Reflect.get(target, key, receiver) as unknown;
        return new Proxy(target.logoIdea, {
          get(delegate, method, inner) {
            if (method !== "updateMany") return Reflect.get(delegate, method, inner) as unknown;
            return (args: { data: { status?: string } }) =>
              args.data.status === "RENDERING"
                ? Promise.reject(new Error("the database blinked"))
                : (delegate.updateMany as (a: unknown) => Promise<unknown>)(args);
          },
        });
      },
    });
    const job = { ideaId: idea.id, attempt: 1 };
    await expect(
      runLogoRender({ ...t.deps, prisma: flaky }, job, { isLast: false }),
    ).rejects.toThrow("the database blinked");
    await runLogoRender(t.deps, job, { isLast: false });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("never submits an idea an earlier attempt claimed, and fails it once stale", async () => {
    const created = await create();
    await make(created.id);
    const idea = await firstIdea(created.id);
    await testDb().logoIdea.update({ where: { id: idea.id }, data: { status: "SUBMITTING" } });
    const submit = vi.spyOn(t.deps.visual, "submit");
    await runLogoRender(t.deps, { ideaId: idea.id, attempt: 1 }, LAST);
    expect(submit).not.toHaveBeenCalled();

    await testDb().logoIdea.update({
      where: { id: idea.id },
      data: { updatedAt: new Date(t.clock.now().getTime() - 31 * 60_000) },
    });
    const set = await read(created.id);
    expect(set.ideas[0]?.state).toBe("failed");
  });

  it("gives the same set back on a second click, and only makes one", async () => {
    const [one, two] = await Promise.all([create(), create()]);
    expect(one?.id).toBe(two?.id);
    const third = await create();
    expect(third.id).toBe(one?.id);
    expect(third.notice).toContain("already have logos being made");
    expect(await testDb().logoSet.count({ where: { createdById: team.editor.id } })).toBe(1);
  });

  it("stops one person at ten sets an hour, in plain words", async () => {
    await testDb().logoSet.createMany({
      data: Array.from({ length: 10 }, () => ({
        businessName: "Earlier",
        error: "finished",
        createdById: team.editor.id,
        createdAt: t.clock.now(),
      })),
    });
    const response = await send("POST", "/v1/logos", team.cookies.editor, { businessName: "X" });
    expect(response.statusCode).toBe(429);
    expect(response.json<{ error: { message: string } }>().error.message).toContain("this hour");
    const other = await send("POST", "/v1/logos", team.cookies.manager, { businessName: "X" });
    expect(other.statusCode).toBe(201);
  });

  it("doesn't start a render once the day's allowance has run out", async () => {
    const created = await create();
    await make(created.id);
    const idea = await firstIdea(created.id);
    const submit = vi.spyOn(t.deps.visual, "submit");
    const day = utcDayStart(t.clock.now());
    const spent = BigInt(t.deps.config.DAILY_TOKEN_CAP);
    await testDb().tokenUsage.upsert({
      where: { day },
      create: { day, inputTokens: spent },
      update: { inputTokens: spent },
    });
    try {
      await runLogoRender(t.deps, { ideaId: idea.id, attempt: 1 }, LAST);
    } finally {
      await testDb().tokenUsage.delete({ where: { day } });
    }
    expect(submit).not.toHaveBeenCalled();
    const after = await firstIdea(created.id);
    expect(after.status).toBe("FAILED");
    expect(after.error).toContain("allowance");
  });

  it("keeps an expired idea failed, whatever the render does later", async () => {
    const created = await create();
    await make(created.id);
    const idea = await firstIdea(created.id);
    await runLogoRender(t.deps, { ideaId: idea.id, attempt: 1 }, LAST);
    expect((await firstIdea(created.id)).status).toBe("RENDERING");
    await testDb().logoIdea.update({
      where: { id: idea.id },
      data: { updatedAt: new Date(t.clock.now().getTime() - 31 * 60_000) },
    });
    await read(created.id);
    expect((await firstIdea(created.id)).status).toBe("FAILED");

    await runLogoRender(t.deps, { ideaId: idea.id, attempt: 2 }, LAST);
    const after = await firstIdea(created.id);
    expect(after.status).toBe("FAILED");
    expect(after.url).toBeNull();
  });
});

describe("no people in a logo", () => {
  it("refuses them in plain words, and lets a name say what it likes", async () => {
    const refused = await send("POST", "/v1/logos", team.cookies.editor, {
      businessName: "Layali",
      style: "a woman with long hair",
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json<{ error: { message: string } }>().error.message).toBe(
      "Logos here don't show people. Try a shape or a symbol.",
    );
    const created = await create({ businessName: "Bride Salon", about: "A salon for women" });
    await make(created.id);
    const idea = await firstIdea(created.id);
    expect(idea.prompt).toContain('"Bride Salon" is lettering only');
  });
});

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
    expect((await firstIdea(created.id)).status).toBe("FAILED");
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
