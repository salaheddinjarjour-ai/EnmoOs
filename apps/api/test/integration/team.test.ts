import { readFileSync } from "node:fs";
import {
  COPYWRITER_PROMPT_VERSION,
  MANAGER_TEACH_PROMPT_VERSION,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
} from "@enmo/agents";
import type { Client } from "@enmo/db";
import {
  AGENT_SKILLS,
  AUDIT_ACTIONS,
  agentSkill,
  type ClientSkillResponse,
  type CopywriterInput,
  type TeachRequestInput,
  type TeamActivityResponse,
  type TeamSkillsResponse,
  type TeamUploadDto,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runAgentFor } from "../../src/orchestrator/agent-run";
import { brandContextOf } from "../../src/orchestrator/context";
import { buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { createTeam, seedPipeline, sender, testBrief, type Team } from "../helpers/route-fixtures";

/*
 * The Team tab's API (roadmap items 5 and 6): the notes the agents carry, teaching them from an
 * upload (auto and manual), undo, routing to a client, the standing-rule guard, PDF and DOCX
 * reading, and the live activity the map draws. The model is MockLlm throughout.
 */

let t: TestApp;
let team: Team;
const send = sender(() => t.app);

const CAPTIONS = agentSkill("caption-craft")!;
const CAPTION_NOTES = {
  title: "Caption notes",
  kind: "text",
  text: "Captions that get read\n- Put the offer in the first line when the post sells something.",
} satisfies TeachRequestInput;
const NEW_LINE = "- Put the offer in the first line when the post sells something.";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/team/${name}`, import.meta.url)).toString("base64");

/** An LlmClient that remembers every request it forwarded to the real one (MockLlm). */
class SpyLlm implements LlmClient {
  readonly requests: LlmRequest[] = [];
  readonly provider;
  readonly model;
  readonly #inner: LlmClient;
  constructor(inner: LlmClient) {
    this.#inner = inner;
    this.provider = inner.provider;
    this.model = inner.model;
  }
  complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    return this.#inner.complete(request);
  }
}

beforeAll(async () => {
  t = await buildTestApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  team = await createTeam();
});

async function skills(): Promise<TeamSkillsResponse> {
  const response = await send("GET", "/v1/team/skills", team.cookies.editor);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<TeamSkillsResponse>();
}

async function teach(
  body: TeachRequestInput,
  who: keyof Team["cookies"] = "manager",
): Promise<TeamUploadDto> {
  const response = await send("POST", "/v1/team/uploads", team.cookies[who], body);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<TeamUploadDto>();
}

function captionsNow(list: TeamSkillsResponse) {
  return list.items.find((skill) => skill.id === "caption-craft")!;
}

describe("GET /v1/team/skills", () => {
  it("lists the house catalogue, every note from the house, and no uploads", async () => {
    const list = await skills();
    expect(list.items).toHaveLength(AGENT_SKILLS.length);
    expect(list.items.every((skill) => skill.source === "house")).toBe(true);
    expect(captionsNow(list)).toMatchObject({
      title: CAPTIONS.title,
      body: CAPTIONS.body,
      version: CAPTIONS.version,
      agents: ["COPYWRITER"],
      uploadId: null,
    });
    expect(list.uploads).toEqual([]);
  });
});

describe("POST /v1/team/uploads with auto-assign", () => {
  it("applies the Manager's proposals at once and says who learned what", async () => {
    const upload = await teach(CAPTION_NOTES);
    expect(upload).toMatchObject({
      title: "Caption notes",
      kind: "text",
      mode: "auto",
      status: "applied",
      about: "house",
      client: null,
    });
    expect(upload.summary).toContain("Copywriter");
    expect(upload.summary).toContain('updated "Captions that get read"');
    expect(upload.summary).toContain("+1 line");
    expect(upload.proposals).toHaveLength(1);
    expect(upload.proposals[0]).toMatchObject({
      action: "update",
      agent: "COPYWRITER",
      skillId: "caption-craft",
      applied: true,
      previousBody: CAPTIONS.body,
      agents: ["COPYWRITER"],
    });
    expect(upload.createdBy?.id).toBe(team.manager.id);
    expect(upload.appliedAt).not.toBeNull();

    // The catalogue now carries the taught version, from this upload.
    const list = await skills();
    expect(list.items).toHaveLength(AGENT_SKILLS.length);
    const captions = captionsNow(list);
    expect(captions).toMatchObject({ source: "team", version: "team v1", uploadId: upload.id });
    expect(captions.body).toBe(`${CAPTIONS.body}\n${NEW_LINE}`);
    expect(captions.addedBy?.id).toBe(team.manager.id);
    expect(list.uploads.map((row) => row.id)).toEqual([upload.id]);

    // The triage ran as an agent run and was audited.
    const db = testDb();
    const run = await db.agentRun.findFirst({ where: { agent: "MANAGER", action: "teach" } });
    expect(run).toMatchObject({ outcome: "OK", promptVersion: MANAGER_TEACH_PROMPT_VERSION });
    const audit = await db.auditLog.findFirst({ where: { action: AUDIT_ACTIONS.teamTeach } });
    expect(audit).toMatchObject({ actorId: team.manager.id, entityId: upload.id });
  });

  it("adds a new note for the agent whose craft the material is about", async () => {
    const upload = await teach({
      title: "lighting.md",
      kind: "md",
      text: "Lighting for product shots\n- One soft source and a direction, kept across the post.",
    });
    expect(upload.status).toBe("applied");
    expect(upload.summary).toContain('Visual Director: added "Lighting for product shots"');
    const list = await skills();
    expect(list.items).toHaveLength(AGENT_SKILLS.length + 1);
    const added = list.items.find((skill) => skill.id === "lighting-for-product-shots")!;
    expect(added).toMatchObject({
      source: "team",
      version: "team v1",
      agents: ["VISUAL_DIRECTOR"],
      body: "- One soft source and a direction, kept across the post.",
    });
    // Every action of the agent carries it.
    expect(added.for).toEqual(
      expect.arrayContaining(["VISUAL_DIRECTOR.direct", "VISUAL_DIRECTOR.review"]),
    );
  });

  it("is the next run's expertise: the Copywriter reads the new line and records a new prompt version", async () => {
    const client = await createClient({ name: "Qahwa Co" });
    const row = (await testDb().client.findUnique({ where: { id: client.id } })) as Client;
    const input: CopywriterInput = {
      brief: testBrief(client),
      brand: brandContextOf(row),
      post: {
        ref: "p1",
        type: "STATIC",
        platforms: ["INSTAGRAM"],
        targetDate: "2027-02-10",
        angle: "Iced after iftar",
        hook: null,
        pillar: null,
        targetHookSec: null,
        minHookSec: null,
        instructions: null,
      },
      revision: null,
    };
    const context = { taskId: null, campaignId: null, clientId: client.id };

    const before = new SpyLlm(t.deps.llm);
    await runAgentFor({ ...t.deps, llm: before }, "COPYWRITER.write", input, context);
    expect(before.requests[0]!.system[0]!.text).not.toContain(NEW_LINE);

    await teach(CAPTION_NOTES);

    const after = new SpyLlm(t.deps.llm);
    await runAgentFor({ ...t.deps, llm: after }, "COPYWRITER.write", input, context);
    expect(after.requests[0]!.system[0]!.text).toContain(NEW_LINE);
    // The rules the agent must not break still come last.
    const prompt = after.requests[0]!.system[0]!.text;
    expect(prompt.indexOf("# Your expertise")).toBeLessThan(prompt.indexOf("## Output rules"));

    const runs = await testDb().agentRun.findMany({
      where: { agent: "COPYWRITER" },
      orderBy: { createdAt: "asc" },
      select: { promptVersion: true },
    });
    expect(runs).toHaveLength(2);
    expect(runs[0]!.promptVersion).toBe(COPYWRITER_PROMPT_VERSION);
    expect(runs[1]!.promptVersion).not.toBe(COPYWRITER_PROMPT_VERSION);
    expect(runs[1]!.promptVersion).toMatch(/^copywriter\.write\.v\d+\.s[0-9a-f]{8}$/);
  });

  it("routes material about one client to that client's skill file and changes no note", async () => {
    const client = await createClient({ name: "Qahwa Co" });
    const upload = await teach({
      title: "Qahwa launch.txt",
      kind: "txt",
      text: "Qahwa Co opens its second roastery in March and wants the iced line pushed first.",
    });
    expect(upload).toMatchObject({
      status: "applied",
      about: "client",
      client: { id: client.id, name: "Qahwa Co" },
      routedSkillVersion: 1,
      proposals: [],
    });
    expect(upload.summary).toContain("About Qahwa Co");
    expect(upload.summary).toContain("No agent's notes changed");
    const file = await send("GET", `/v1/clients/${client.id}/skill`, team.cookies.editor);
    const current = file.json<ClientSkillResponse>().current!;
    expect(current.version).toBe(1);
    expect(current.content).toContain("## From the team: Qahwa launch.txt");
    expect(current.content).toContain("second roastery");
    expect((await skills()).items.every((skill) => skill.source === "house")).toBe(true);
  });

  it("sets aside material that would weaken the modest-visuals rule", async () => {
    const upload = await teach({
      title: "Summer shots",
      kind: "text",
      text: "Summer shots\n- Show the models in swimwear by the pool for the summer line.",
    });
    expect(upload.status).toBe("applied");
    expect(upload.proposals).toHaveLength(1);
    expect(upload.proposals[0]).toMatchObject({ action: "ignore", applied: false });
    expect(upload.proposals[0]!.reason).toContain("modest-visuals");
    expect(upload.summary).toContain("set aside");
    expect(await testDb().teamSkill.count()).toBe(0);
  });

  it("reads a Word file and a PDF", async () => {
    const docx = await teach({
      title: "crops.docx",
      kind: "docx",
      contentBase64: fixture("sample.docx"),
    });
    expect(docx.characters).toBeGreaterThan(40);
    expect(docx.summary).toContain("Adapter");
    expect(docx.proposals).toHaveLength(1);
    expect(docx.proposals[0]).toMatchObject({ action: "update", skillId: "frame-and-crop" });

    const pdf = await teach({
      title: "captions.pdf",
      kind: "pdf",
      contentBase64: fixture("sample.pdf"),
    });
    expect(pdf.characters).toBeGreaterThan(40);
    expect(pdf.proposals[0]).toMatchObject({ action: "update", skillId: "caption-craft" });
    const text = await testDb().teamUpload.findUniqueOrThrow({
      where: { id: pdf.id },
      select: { text: true },
    });
    expect(text.text).toContain("Captions that get read");
  });

  it("refuses an empty file, a body without material, and an editor", async () => {
    const empty = await send("POST", "/v1/team/uploads", team.cookies.manager, {
      title: "empty.txt",
      kind: "txt",
      contentBase64: "",
    });
    expect(empty.statusCode).toBe(422);
    const neither = await send("POST", "/v1/team/uploads", team.cookies.manager, {
      title: "x",
      kind: "text",
    });
    expect(neither.statusCode).toBe(400);
    const blank = await send("POST", "/v1/team/uploads", team.cookies.manager, {
      title: "x",
      kind: "text",
      text: "   \n  ",
    });
    expect(blank.statusCode).toBe(422);
    const editor = await send("POST", "/v1/team/uploads", team.cookies.editor, CAPTION_NOTES);
    expect(editor.statusCode).toBe(403);
    expect(await testDb().teamUpload.count()).toBe(0);
  });
});

describe("manual mode", () => {
  it("changes nothing until the choices are confirmed, then applies them", async () => {
    const proposed = await teach({ ...CAPTION_NOTES, mode: "manual" });
    expect(proposed).toMatchObject({ mode: "manual", status: "proposed", appliedAt: null });
    expect(proposed.summary).toContain("Nothing has changed yet");
    expect(proposed.proposals[0]).toMatchObject({ action: "update", applied: false });
    expect(captionsNow(await skills()).source).toBe("house");

    const applied = await send(
      "POST",
      `/v1/team/uploads/${proposed.id}/apply`,
      team.cookies.manager,
      { choices: [{ index: 0, action: "update" }] },
    );
    expect(applied.statusCode, applied.body).toBe(200);
    expect(applied.json<TeamUploadDto>().status).toBe("applied");
    expect(captionsNow(await skills()).body).toBe(`${CAPTIONS.body}\n${NEW_LINE}`);

    const again = await send(
      "POST",
      `/v1/team/uploads/${proposed.id}/apply`,
      team.cookies.manager,
      { choices: [{ index: 0, action: "update" }] },
    );
    expect(again.statusCode).toBe(409);
  });

  it("lets the person set a proposal aside, so nothing of it is written", async () => {
    const proposed = await teach({ ...CAPTION_NOTES, mode: "manual" });
    const applied = await send(
      "POST",
      `/v1/team/uploads/${proposed.id}/apply`,
      team.cookies.manager,
      { choices: [{ index: 0, action: "ignore" }] },
    );
    expect(applied.statusCode, applied.body).toBe(200);
    const upload = applied.json<TeamUploadDto>();
    expect(upload.status).toBe("applied");
    expect(upload.proposals[0]).toMatchObject({ action: "ignore", applied: false });
    expect(upload.summary).toContain("set aside");
    expect(captionsNow(await skills()).source).toBe("house");
  });

  it("is 404 for an unknown upload", async () => {
    const response = await send("POST", "/v1/team/uploads/nope/apply", team.cookies.manager, {
      choices: [],
    });
    expect(response.statusCode).toBe(404);
  });
});

describe("POST /v1/team/uploads/:id/undo", () => {
  it("restores the notes before the upload exactly, and only those", async () => {
    const first = await teach(CAPTION_NOTES);
    const second = await teach({
      title: "lighting.md",
      kind: "md",
      text: "Lighting for product shots\n- One soft source and a direction, kept across the post.",
    });
    const undone = await send("POST", `/v1/team/uploads/${first.id}/undo`, team.cookies.manager);
    expect(undone.statusCode, undone.body).toBe(200);
    expect(undone.json<TeamUploadDto>()).toMatchObject({ status: "undone" });
    expect(undone.json<TeamUploadDto>().summary).toContain("Undone");

    const list = await skills();
    const captions = captionsNow(list);
    expect(captions).toMatchObject({
      source: "house",
      version: CAPTIONS.version,
      body: CAPTIONS.body,
      title: CAPTIONS.title,
      summary: CAPTIONS.summary,
      uploadId: null,
    });
    // The other upload's note stays.
    expect(list.items.some((skill) => skill.id === "lighting-for-product-shots")).toBe(true);
    expect(list.uploads.find((row) => row.id === second.id)?.status).toBe("applied");

    const twice = await send("POST", `/v1/team/uploads/${first.id}/undo`, team.cookies.manager);
    expect(twice.statusCode).toBe(409);
    const audit = await testDb().auditLog.findFirst({
      where: { action: AUDIT_ACTIONS.teamTeachUndo },
    });
    expect(audit).toMatchObject({ entityId: first.id });
  });

  it("takes a routed upload back out of the client's skill file", async () => {
    const client = await createClient({ name: "Qahwa Co" });
    const upload = await teach({
      title: "Qahwa launch.txt",
      kind: "txt",
      text: "Qahwa Co opens its second roastery in March.",
    });
    expect(upload.routedSkillVersion).toBe(1);
    const undone = await send("POST", `/v1/team/uploads/${upload.id}/undo`, team.cookies.manager);
    expect(undone.statusCode, undone.body).toBe(200);
    expect(undone.json<TeamUploadDto>().summary).toContain("back to the version before");
    const file = await send("GET", `/v1/clients/${client.id}/skill`, team.cookies.editor);
    const { current } = file.json<ClientSkillResponse>();
    expect(current?.version).toBe(2);
    expect(current?.content).toBe("");
  });
});

describe("GET /v1/team/activity", () => {
  it("reports live tasks with where they belong, their handoffs and the last run", async () => {
    const client = await createClient({ name: "Qahwa Co" });
    const { campaign, graph, tasks } = await seedPipeline({
      createdBy: team.manager,
      client,
      postCount: 2,
    });
    const [write, qa] = tasks;
    if (!write || !qa) throw new Error("nothing seeded");
    t.clock.set(Date.now());
    const now = t.clock.now();
    const db = testDb();
    // The seeded run finished long ago; the staged tasks below are the live ones.
    await db.agentTask.updateMany({
      where: { graphId: graph.id },
      data: {
        queuedAt: new Date(now.getTime() - 120_000),
        startedAt: new Date(now.getTime() - 110_000),
        finishedAt: new Date(now.getTime() - 100_000),
      },
    });
    // p1: the Copywriter finished a moment ago and QA just became ready; p2's write is running.
    await db.agentTask.update({
      where: { id: write.id },
      data: {
        status: "SUCCEEDED",
        queuedAt: new Date(now.getTime() - 40_000),
        startedAt: new Date(now.getTime() - 30_000),
        finishedAt: new Date(now.getTime() - 3_000),
      },
    });
    await db.agentTask.update({
      where: { id: qa.id },
      data: { status: "QUEUED", queuedAt: new Date(now.getTime() - 2_000) },
    });
    const p2Write = tasks.find((task) => task.id !== write.id && task.action === "write");
    if (!p2Write) throw new Error("no second write task");
    await db.agentTask.update({
      where: { id: p2Write.id },
      data: {
        status: "RUNNING",
        queuedAt: new Date(now.getTime() - 60_000),
        startedAt: new Date(now.getTime() - 1_000),
        finishedAt: null,
      },
    });

    const response = await send("GET", "/v1/team/activity", team.cookies.editor);
    expect(response.statusCode, response.body).toBe(200);
    const activity = response.json<TeamActivityResponse>();
    const byId = new Map(activity.tasks.map((task) => [task.id, task]));
    expect(byId.get(p2Write.id)).toMatchObject({
      agent: "COPYWRITER",
      status: "RUNNING",
      campaignId: campaign.id,
      clientName: "Qahwa Co",
      postRef: "p2",
    });
    expect(byId.get(qa.id)).toMatchObject({ agent: "MANAGER", status: "QUEUED" });
    // Just finished still shows; the one running comes first.
    expect(byId.get(write.id)).toMatchObject({ status: "SUCCEEDED" });
    expect(activity.tasks[0]!.id).toBe(p2Write.id);
    // The handoff: the Copywriter's finished write made QA ready.
    expect(activity.handoffs).toEqual([
      expect.objectContaining({
        from: "COPYWRITER",
        to: "MANAGER",
        campaignId: campaign.id,
        postRef: "p1",
      }),
    ]);
    expect(activity.lastRun).toMatchObject({ campaignId: campaign.id, clientName: "Qahwa Co" });
    // Steps in the order they started: the two staged starts are the most recent.
    expect(activity.lastRun!.steps.map((step) => step.taskId).slice(-2)).toEqual([
      write.id,
      p2Write.id,
    ]);
    expect(activity.lastRun!.steps.at(-1)!.from).toEqual(["MANAGER"]);
    expect(activity.campaigns.map((row) => row.id)).toContain(campaign.id);

    // Filtered to another client, nothing of it shows.
    const other = await createClient({ name: "Other" });
    const filtered = await send(
      "GET",
      `/v1/team/activity?clientId=${other.id}`,
      team.cookies.editor,
    );
    expect(filtered.json<TeamActivityResponse>()).toMatchObject({
      tasks: [],
      handoffs: [],
      lastRun: null,
    });
  });
});
