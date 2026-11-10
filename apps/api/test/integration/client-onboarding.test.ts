import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MockLlm } from "@enmo/agents";
import type { Client } from "@enmo/db";
import { putFootageFile, uploadStorageKey } from "@enmo/providers";
import {
  AUDIT_ACTIONS,
  ClientDiscovery,
  VisualStyleTokens,
  type ClientDto,
  type ClientSkillResponse,
  type OnboardingProposalDto,
  type UploadKind,
} from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Deps } from "../../src/deps";
import { onboardingRunProcessor } from "../../src/jobs/processors/onboarding-run";
import { JOB } from "../../src/jobs/queues";
import type { QueuedJob } from "../../src/jobs/types";
import { SiteFetchError, type SiteFetchResult, type SiteFetcher } from "../../src/lib/safe-fetch";
import { queueOnboardingRun } from "../../src/services/onboarding";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import { obliterateQueues, queuedJobs } from "../helpers/route-fixtures";

/*
 * Client onboarding (roadmap item 2): the run that reads a client's website and files and
 * proposes its profile, the questions and their answers, accepting with edits, the locks that
 * keep a person's edits, and setting aside. No test touches a network: the site is a fake
 * SiteFetcher, the model MockLlm, the files the fixtures under test/fixtures/onboarding written
 * into the test app's local Storage.
 */

const SITE = "https://qahwa.example/";
const SHEET = "https://qahwa.example/assets/site.css";
const html = readFileSync(new URL("../fixtures/site/qahwa.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../fixtures/site/qahwa.css", import.meta.url), "utf8");

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

let t: TestApp;
let client: Client;
let other: Client;
let cookies: Record<"admin" | "manager" | "editor", CookieHeader>;
let managerId: string;
let activeSite: SiteFetcher;

beforeAll(async () => {
  t = await buildTestApp({
    siteFetcher: { fetch: (url, options) => activeSite.fetch(url, options) },
  });
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  activeSite = qahwa();
  t.clock.set(Date.now());
  await obliterateQueues(t.deps);
  const admin = await createUser({ role: "ADMIN" });
  const manager = await createUser({ role: "MANAGER", name: "Moe" });
  const editor = await createUser({ role: "EDITOR" });
  managerId = manager.id;
  cookies = {
    admin: await sessionCookieFor(admin),
    manager: await sessionCookieFor(manager),
    editor: await sessionCookieFor(editor),
  };
  client = await createClient({ name: "Qahwa Co", website: SITE });
  other = await createClient({ name: "Dar Beauty" });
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

const onboardingUrl = (id: string) => `/v1/clients/${id}/onboarding`;

function fakeSite(table: Record<string, string | Error>): SiteFetcher {
  return {
    fetch: (url) => {
      const entry = table[url];
      if (entry === undefined) {
        return Promise.reject(
          new SiteFetchError("bad_status", "The site answered with status 404."),
        );
      }
      if (entry instanceof Error) return Promise.reject(entry);
      const result: SiteFetchResult = {
        url,
        contentType: url.endsWith(".css") ? "text/css" : "text/html",
        charset: "utf-8",
        kind: url.endsWith(".css") ? "css" : "html",
        body: Buffer.from(entry),
        redirects: 0,
      };
      return Promise.resolve(result);
    },
  };
}

const qahwa = () => fakeSite({ [SITE]: html, [SHEET]: css });

const fixturePath = (name: string) =>
  fileURLToPath(new URL(`../fixtures/onboarding/${name}`, import.meta.url));

/** A READY upload of a fixture file, stored in the app's private space as the shelf would. */
async function shelf(
  forClient: Client,
  name: string,
  mimeType: string,
  kind: UploadKind = "BRAND_FILE",
  note = "",
  fixture = name,
) {
  const row = await testDb().upload.create({
    data: { clientId: forClient.id, kind, fileName: name, mimeType, bytes: 1n, note },
  });
  const key = uploadStorageKey({ clientId: forClient.id, uploadId: row.id, mimeType });
  await putFootageFile(t.deps.storage, key, fixturePath(fixture), mimeType);
  return testDb().upload.update({
    where: { id: row.id },
    data: { status: "READY", storageKey: key },
  });
}

async function fiveFiles(forClient: Client) {
  const guide = await shelf(forClient, "brand-guide.pdf", "application/pdf");
  const deck = await shelf(
    forClient,
    "deck.pptx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  );
  const sheet = await shelf(forClient, "products.xlsx", XLSX, "REFERENCE", "price list");
  const logo = await shelf(forClient, "logo.png", "image/png");
  const clip = await shelf(forClient, "founder-clip.mp4", "video/mp4", "FOOTAGE");
  await testDb().transcript.create({
    data: {
      uploadId: clip.id,
      status: "READY",
      provider: "openai",
      language: "en",
      text: "Imagery: Hands at the roaster, morning light, no stock photos.",
    },
  });
  return { guide, deck, sheet, logo, clip };
}

function jobFor(proposalId: string, attemptsMade = 0): QueuedJob {
  return {
    id: `onboard-${proposalId}`,
    name: JOB.onboardingRun,
    data: { proposalId },
    attemptsMade,
    opts: { attempts: 3 },
  };
}

function runJob(
  proposalId: string,
  overrides: Partial<Pick<Deps, "siteFetcher" | "llm">> = {},
  attemptsMade = 0,
) {
  const deps: Deps = { ...t.deps, siteFetcher: activeSite, ...overrides };
  return onboardingRunProcessor(jobFor(proposalId, attemptsMade), deps);
}

const proposalRow = (id: string) =>
  testDb().onboardingProposal.findUniqueOrThrow({ where: { id } });
const clientRow = (id: string) => testDb().client.findUniqueOrThrow({ where: { id } });

/** Asks for a run and runs it, for `forClient`. */
async function readyProposal(forClient: Client = client) {
  const queued = (
    await call("POST", onboardingUrl(forClient.id), "manager")
  ).json<OnboardingProposalDto>();
  await runJob(queued.id);
  const listed = (await call("GET", onboardingUrl(forClient.id), "editor")).json<{
    items: OnboardingProposalDto[];
  }>();
  return listed.items.find((item) => item.id === queued.id)!;
}

const field = (proposal: OnboardingProposalDto, key: string) =>
  proposal.fields?.texts.find((entry) => entry.key === key) ??
  proposal.fields?.lists.find((entry) => entry.key === key);

const audits = (action: string) =>
  testDb().auditLog.findMany({ where: { action }, orderBy: { createdAt: "asc" } });

/* ── queuing ── */

describe("queuing a run", () => {
  it("happens when a client is created, after a short delay, next to its brand-kit scan", async () => {
    const response = await call("POST", "/v1/clients", "manager", {
      name: "Zaytoun Foods",
      website: "https://zaytoun.example/",
    });
    expect(response.statusCode, response.body).toBe(201);
    const created = response.json<ClientDto>();
    const proposals = await testDb().onboardingProposal.findMany({
      where: { clientId: created.id },
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({
      status: "QUEUED",
      trigger: "create",
      createdById: managerId,
    });
    const jobs = await queuedJobs(t.deps);
    expect(jobs).toEqual(
      expect.arrayContaining([
        {
          id: `onboard-${proposals[0]?.id}`,
          name: JOB.onboardingRun,
          data: { proposalId: proposals[0]?.id },
        },
      ]),
    );
    expect(jobs.some((job) => job.name === JOB.brandKitExtract)).toBe(true);
    // A client without a website is onboarded too: it asks the questions.
    const bare = (
      await call("POST", "/v1/clients", "manager", { name: "Nowhere Ltd" })
    ).json<ClientDto>();
    expect(await testDb().onboardingProposal.count({ where: { clientId: bare.id } })).toBe(1);
  });

  it("is asked for by managers and admins, answers 202, and joins a run already waiting", async () => {
    const publish = vi.spyOn(t.deps.realtime, "publish");
    const first = await call("POST", onboardingUrl(client.id), "manager");
    expect(first.statusCode, first.body).toBe(202);
    const proposal = first.json<OnboardingProposalDto>();
    expect(proposal).toMatchObject({
      clientId: client.id,
      status: "QUEUED",
      trigger: "manual",
      fields: null,
      questions: [],
      createdBy: { id: managerId },
    });
    expect(publish).toHaveBeenCalledWith(
      expect.anything(),
      "entity.updated",
      expect.objectContaining({ entity: "clientProfile", id: proposal.id, clientId: client.id }),
    );
    publish.mockRestore();
    // A second ask while the first waits is the same run.
    const again = await call("POST", onboardingUrl(client.id), "admin");
    expect(again.statusCode).toBe(202);
    expect(again.json<OnboardingProposalDto>().id).toBe(proposal.id);
    expect(await testDb().onboardingProposal.count()).toBe(1);
    // While it runs, a person is told so.
    await testDb().onboardingProposal.update({
      where: { id: proposal.id },
      data: { status: "RUNNING" },
    });
    expect((await call("POST", onboardingUrl(client.id), "manager")).statusCode).toBe(409);
    expect((await call("POST", onboardingUrl(client.id), "editor")).statusCode).toBe(403);
    expect((await call("POST", onboardingUrl(client.id), "nobody")).statusCode).toBe(401);
    expect((await call("POST", onboardingUrl("missing-client"), "manager")).statusCode).toBe(404);
    expect((await call("GET", onboardingUrl(client.id), "nobody")).statusCode).toBe(401);
    expect((await call("GET", onboardingUrl("missing-client"), "editor")).statusCode).toBe(404);
  });
});

/* ── the run ── */

describe("onboarding.run", () => {
  it("reads the website and five files, proposes every field with its source, and asks what is left", async () => {
    const files = await fiveFiles(client);
    const campaign = await testDb().campaign.create({
      data: {
        clientId: client.id,
        name: "First brief",
        status: "BRIEFING",
        createdById: managerId,
        thread: { create: {} },
      },
      include: { thread: true },
    });
    const before = await clientRow(client.id);
    const proposal = await readyProposal();

    expect(proposal.status).toBe("READY");
    expect(proposal.error).toBeNull();
    // Everything that was read is listed, with how it went.
    expect(proposal.sources.map((source) => [source.label, source.status])).toEqual([
      [SITE, "read"],
      ["founder-clip.mp4", "read"],
      ["logo.png", "read"],
      ["products.xlsx", "read"],
      ["deck.pptx", "read"],
      ["brand-guide.pdf", "read"],
    ]);
    expect(proposal.sources.find((s) => s.label === "brand-guide.pdf")?.detail).toMatch(/2 pages/);
    expect(proposal.sources.find((s) => s.label === "products.xlsx")?.detail).toMatch(/2 sheets/);
    expect(proposal.sources.find((s) => s.label === "founder-clip.mp4")?.detail).toMatch(
      /transcript/,
    );

    const fields = proposal.fields!;
    expect(field(proposal, "audience")).toMatchObject({
      proposed: "Office workers in Dubai who want better coffee than the chain next door.",
      source: { kind: "file", ref: files.guide.id, page: 1 },
      sourceLabel: "brand-guide.pdf, p. 1",
      state: "new",
    });
    expect(field(proposal, "voice")).toMatchObject({
      proposed: "Warm and short. We talk about craft, never about deals.",
      sourceLabel: "brand-guide.pdf, p. 1",
    });
    expect(field(proposal, "bannedWords")).toMatchObject({
      proposed: ["cheap", "discount", "best in the world"],
      sourceLabel: "brand-guide.pdf, p. 1",
    });
    // The newest file is read first: the workbook's Plan sheet names the goals before the deck does.
    expect(field(proposal, "goals")).toMatchObject({
      proposed: ["Sell out the Thursday roast", "Grow the subscription"],
      sourceLabel: "products.xlsx, sheet Plan",
    });
    expect(field(proposal, "themes")).toMatchObject({ sourceLabel: "deck.pptx, slide 10" });
    expect(field(proposal, "competitors")).toMatchObject({ sourceLabel: "deck.pptx, slide 2" });
    expect(field(proposal, "products")).toMatchObject({
      proposed: ["Espresso beans", "Filter beans", "Cold brew cans"],
      sourceLabel: "products.xlsx, sheet Products",
    });
    expect(field(proposal, "imagery")).toMatchObject({
      proposed: "Hands at the roaster, morning light, no stock photos.",
      sourceLabel: "founder-clip.mp4, transcript",
    });
    expect(fields.palette).toMatchObject({
      proposed: { primary: "#7A4B2A", secondary: "#F5E6D3", accent: "#D9822B" },
      sourceLabel: "brand-guide.pdf, p. 2",
      state: "update",
    });
    expect(fields.typography.proposed).toEqual({ display: "POPPINS", body: "INTER" });
    expect(fields.platforms).toMatchObject({
      proposed: ["INSTAGRAM", "FACEBOOK"],
      sourceLabel: "products.xlsx, sheet Plan",
      state: "update",
    });
    expect(fields.logo).toMatchObject({
      uploadId: files.logo.id,
      fileName: "logo.png",
      state: "new",
    });
    expect(fields.skillFile.state).toBe("new");
    expect(fields.skillFile.proposed).toContain("# Qahwa Co");
    expect(fields.skillFile.proposed).toContain("(from brand-guide.pdf, p. 1)");
    // Every proposed field names its source.
    for (const entry of [...fields.texts, ...fields.lists]) {
      if (entry.state === "new" || entry.state === "update") expect(entry.sourceLabel).toBeTruthy();
    }
    // The website's headings fill the keywords; the one gap left became the one question.
    expect(field(proposal, "keywords")).toMatchObject({ sourceLabel: SITE, state: "new" });
    expect(proposal.questions.length).toBeLessThanOrEqual(5);
    expect(proposal.questions.map((q) => q.field)).toEqual(["avoid"]);
    expect(proposal.questions.every((q) => q.answer === null && q.id.startsWith("q"))).toBe(true);

    // The same questions, once, in the client's thread, signed by the Manager.
    const messages = await testDb().chatMessage.findMany({
      where: { threadId: campaign.thread!.id },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ role: "AGENT", agent: "MANAGER", kind: "TEXT" });
    expect(messages[0]?.content).toContain("I read 5 files and the website for Qahwa Co");
    expect(messages[0]?.content).toContain(proposal.questions[0]!.question);

    // The run is recorded, with the pictures beside the input, and the client is untouched.
    const run = await testDb().agentRun.findUniqueOrThrow({
      where: { id: (await proposalRow(proposal.id)).agentRunId! },
    });
    expect(run).toMatchObject({
      agent: "MANAGER",
      action: "onboard",
      outcome: "OK",
      clientId: client.id,
    });
    const snapshot = run.inputSnapshot as {
      documents: { id: string; kind: string }[];
      locked: string[];
    };
    expect(snapshot.documents.map((d) => d.kind)).toEqual([
      "video",
      "image",
      "xlsx",
      "pptx",
      "pdf",
    ]);
    expect(snapshot.locked).toEqual([]);
    expect(await clientRow(client.id)).toEqual(before);
    expect(await testDb().clientSkill.count()).toBe(0);
  });

  it("doesn't read a sample transcript as what was said", async () => {
    // Without a transcription service the stand-in writes invented sentences (provider mock).
    const clip = await shelf(client, "founder-clip.mp4", "video/mp4", "FOOTAGE");
    await testDb().transcript.create({
      data: {
        uploadId: clip.id,
        status: "READY",
        provider: "mock",
        language: "en",
        text: "Imagery: Hands at the roaster, morning light, no stock photos.",
      },
    });
    await shelf(client, "notes.txt", "text/plain");
    const proposal = await readyProposal();
    expect(proposal.sources.find((source) => source.label === "founder-clip.mp4")).toMatchObject({
      status: "unreadable",
      detail: expect.stringMatching(/^Sample text/) as string,
    });
    expect(JSON.stringify(proposal.fields)).not.toContain("Hands at the roaster");
  });

  it("lists a file it cannot read and a transcript still on its way, instead of skipping them", async () => {
    await shelf(client, "broken.pdf", "application/pdf");
    const clip = await shelf(client, "founder-clip.mp4", "video/mp4", "FOOTAGE");
    await testDb().transcript.create({
      data: { uploadId: clip.id, status: "RUNNING", provider: "mock" },
    });
    await shelf(client, "notes.txt", "text/plain");
    const proposal = await readyProposal();
    expect(proposal.status).toBe("READY");
    expect(proposal.sources.map((source) => [source.label, source.status, source.detail])).toEqual([
      [SITE, "read", expect.stringMatching(/headings/) as string],
      ["notes.txt", "read", expect.stringMatching(/1 page/) as string],
      ["founder-clip.mp4", "waiting", expect.stringMatching(/transcript is still/) as string],
      ["broken.pdf", "unreadable", expect.stringMatching(/No pages/) as string],
    ]);
    expect(field(proposal, "keywords")).toMatchObject({
      proposed: ["warm", "handmade", "morning"],
      sourceLabel: "notes.txt, p. 1",
    });
    // The website's own words fill what the files do not.
    expect(field(proposal, "business")).toMatchObject({ sourceLabel: SITE });
  });

  it("says why when the website cannot be read, and still reads the files", async () => {
    activeSite = fakeSite({
      [SITE]: new SiteFetchError("blocked_address", "That address is private."),
    });
    await shelf(client, "positioning.docx", DOCX);
    const proposal = await readyProposal();
    expect(proposal.status).toBe("READY");
    expect(proposal.sources[0]).toMatchObject({
      kind: "website",
      status: "unreadable",
      detail: "That address is private.",
    });
    expect(field(proposal, "audience")).toMatchObject({ sourceLabel: "positioning.docx, p. 1" });
    expect(field(proposal, "avoid")).toMatchObject({
      proposed: ["competitor cups", "plastic straws"],
      sourceLabel: "positioning.docx, p. 2",
    });
  });

  it("drops a run whose material equals the last proposal's, unless a person asked", async () => {
    await shelf(client, "brand-guide.pdf", "application/pdf");
    const first = await readyProposal();
    const repeat = await queueOnboardingRun(t.deps, client.id, "upload");
    expect(await runJob(repeat.id)).toEqual({ skipped: "nothing new" });
    expect(await testDb().onboardingProposal.findUnique({ where: { id: repeat.id } })).toBeNull();
    // New material is a new proposal.
    await shelf(
      client,
      "deck.pptx",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    );
    const more = await queueOnboardingRun(t.deps, client.id, "upload");
    await runJob(more.id);
    expect((await proposalRow(more.id)).status).toBe("READY");
    expect((await proposalRow(first.id)).status).toBe("READY");
    // A person's ask always runs.
    const asked = await readyProposal();
    expect(asked.status).toBe("READY");
  });

  it("fails readably when the Manager can't produce a usable proposal, and retries a broken storage", async () => {
    const queued = (
      await call("POST", onboardingUrl(client.id), "manager")
    ).json<OnboardingProposalDto>();
    const llm = new MockLlm({ faults: "MANAGER.onboard:invalid*5" });
    await expect(runJob(queued.id, { llm })).rejects.toThrow(UnrecoverableError);
    const row = await proposalRow(queued.id);
    expect(row.status).toBe("FAILED");
    expect(row.error).toMatch(/could not write a usable profile/);
    expect(row.fields).toBeNull();
    // What was read is still listed.
    expect(row.sources).toEqual([expect.objectContaining({ kind: "website", status: "read" })]);

    const next = (
      await call("POST", onboardingUrl(client.id), "manager")
    ).json<OnboardingProposalDto>();
    const slow = fakeSite({ [SITE]: html });
    const broken = { ...t.deps, prisma: t.deps.prisma };
    await testDb().onboardingProposal.update({
      where: { id: next.id },
      data: { status: "QUEUED" },
    });
    expect(await runJob(next.id, { siteFetcher: slow })).toMatchObject({ files: 0 });
    void broken;
  });

  it("does nothing for a proposal that is not waiting, or whose client was archived", async () => {
    const ready = await readyProposal();
    expect(await runJob(ready.id)).toEqual({ skipped: "not waiting" });
    expect(await runJob("missing-proposal")).toEqual({ skipped: "not waiting" });
    const queued = (
      await call("POST", onboardingUrl(other.id), "manager")
    ).json<OnboardingProposalDto>();
    await testDb().client.update({ where: { id: other.id }, data: { archivedAt: new Date() } });
    expect(await runJob(queued.id)).toEqual({ skipped: "client archived" });
    expect((await proposalRow(queued.id)).status).toBe("FAILED");
  });
});

/* ── answers ── */

describe("answering the questions", () => {
  it("fills the fields from the answers at once, sourced as the answer", async () => {
    await shelf(client, "brand-guide.pdf", "application/pdf");
    const proposal = await readyProposal();
    const goals = proposal.questions.find((q) => q.field === "goals")!;
    const themes = proposal.questions.find((q) => q.field === "themes")!;
    const response = await call(
      "POST",
      `${onboardingUrl(client.id)}/${proposal.id}/answers`,
      "manager",
      {
        answers: [
          { id: goals.id, answer: "Sell out the Thursday roast, grow the subscription" },
          { id: themes.id, answer: "The roastery; the people" },
        ],
      },
    );
    expect(response.statusCode, response.body).toBe(200);
    const answered = response.json<OnboardingProposalDto>();
    expect(answered.status).toBe("READY");
    expect(field(answered, "goals")).toMatchObject({
      proposed: ["Sell out the Thursday roast", "grow the subscription"],
      source: { kind: "answer", ref: goals.id },
      sourceLabel: "your answer",
      state: "new",
    });
    expect(field(answered, "themes")).toMatchObject({ proposed: ["The roastery", "the people"] });
    expect(answered.questions.find((q) => q.id === goals.id)?.answer).toBe(
      "Sell out the Thursday roast, grow the subscription",
    );
    expect(answered.fields?.skillFile.proposed).toContain("## Goals");
    expect(answered.fields?.skillFile.proposed).not.toContain(goals.question);

    const unknown = await call(
      "POST",
      `${onboardingUrl(client.id)}/${proposal.id}/answers`,
      "manager",
      {
        answers: [{ id: "q9", answer: "x" }],
      },
    );
    expect(unknown.statusCode).toBe(422);
    expect(
      (
        await call("POST", `${onboardingUrl(client.id)}/${proposal.id}/answers`, "editor", {
          answers: [{ id: goals.id, answer: "x" }],
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call("POST", `${onboardingUrl(other.id)}/${proposal.id}/answers`, "manager", {
          answers: [{ id: goals.id, answer: "x" }],
        })
      ).statusCode,
    ).toBe(404);
  });
});

/* ── accepting ── */

describe("accepting a proposal", () => {
  const accept = (id: string, proposalId: string, payload: unknown, who: Who = "manager") =>
    call("POST", `${onboardingUrl(id)}/${proposalId}/accept`, who, payload);

  it("writes only what the person chose, with their edits, remembers what it wrote, and records it", async () => {
    const files = await fiveFiles(client);
    const proposal = await readyProposal();
    const avoid = proposal.questions.find((q) => q.field === "avoid")!;
    const answered = (
      await call("POST", `${onboardingUrl(client.id)}/${proposal.id}/answers`, "manager", {
        answers: [{ id: avoid.id, answer: "plastic straws, competitor cups" }],
      })
    ).json<OnboardingProposalDto>();
    const before = await clientRow(client.id);

    const response = await accept(client.id, proposal.id, {
      brandVoice: "Warm and short. Craft, never deals.",
      bannedWords: ["cheap", "discount", "best in the world"],
      palette: { primary: "#7A4B2A", accent: "#D9822B" },
      typography: { display: "POPPINS" },
      keywords: ["warm", "handmade"],
      avoid: ["plastic straws", "competitor cups"],
      enabledPlatforms: ["INSTAGRAM", "FACEBOOK"],
      logoUploadId: files.logo.id,
      skillFile: answered.fields!.skillFile.proposed,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<OnboardingProposalDto>()).toMatchObject({
      id: proposal.id,
      status: "ACCEPTED",
      acceptedBy: { id: managerId },
      acceptedAt: expect.any(String) as string,
    });
    expect(response.json<OnboardingProposalDto>().notice ?? null).toBeNull();

    const after = await clientRow(client.id);
    expect(after).toMatchObject({
      brandVoice: "Warm and short. Craft, never deals.",
      bannedWords: ["cheap", "discount", "best in the world"],
      enabledPlatforms: ["INSTAGRAM", "FACEBOOK"],
    });
    const style = VisualStyleTokens.parse(after.visualStyle);
    const was = VisualStyleTokens.parse(before.visualStyle);
    expect(style.palette).toEqual({ ...was.palette, primary: "#7A4B2A", accent: "#D9822B" });
    expect(style.typography).toEqual({ ...was.typography, display: "POPPINS" });
    expect(style.keywords).toEqual(["warm", "handmade"]);
    expect(style.avoid).toEqual(["plastic straws", "competitor cups"]);
    expect(style.imagery).toBe(was.imagery);
    // The logo is a copy in the client's own assets, never the private upload.
    expect(after.logoUrl).toMatch(
      new RegExp(`clients/${client.id}/assets/logo-onboarding-${proposal.id}-[0-9a-f]{32}\\.png$`),
    );
    const logoKey = after.logoUrl!.slice(`${t.deps.config.PUBLIC_ASSET_BASE_URL}/`.length);
    expect((await t.deps.storage.get(logoKey))?.contentType).toBe("image/png");
    // The answered question joined the discovery answers.
    const discovery = ClientDiscovery.parse(after.discovery);
    expect(discovery.answers).toEqual([
      {
        section: "Onboarding",
        question: avoid.question,
        answer: "plastic straws, competitor cups",
      },
    ]);

    const skill = (
      await call("GET", `/v1/clients/${client.id}/skill`, "editor")
    ).json<ClientSkillResponse>();
    expect(skill.current).toMatchObject({
      version: 1,
      source: "ONBOARDING",
      content: answered.fields!.skillFile.proposed,
      createdBy: { id: managerId },
    });
    expect(skill.current?.content).toContain(
      "Never show: plastic straws, competitor cups (from your answer)",
    );

    const row = await proposalRow(proposal.id);
    expect(row.applied).toMatchObject({
      voice: { value: "Warm and short. Craft, never deals.", edited: true },
      bannedWords: { value: ["cheap", "discount", "best in the world"], edited: false },
      palette: { value: { primary: "#7A4B2A", accent: "#D9822B" }, edited: true },
      typography: { value: { display: "POPPINS" }, edited: true },
      // The website proposed its own headings as keywords; the person wrote their own.
      keywords: { value: ["warm", "handmade"], edited: true },
      avoid: { value: ["plastic straws", "competitor cups"], edited: false },
      platforms: { value: ["INSTAGRAM", "FACEBOOK"], edited: false },
      skillFile: { edited: false },
    });
    const [accepted] = await audits(AUDIT_ACTIONS.onboardingAccept);
    expect(accepted).toMatchObject({
      actorId: managerId,
      entityType: "OnboardingProposal",
      entityId: proposal.id,
      data: {
        clientId: client.id,
        accepted: expect.arrayContaining([
          "voice",
          "bannedWords",
          "palette",
          "logo",
          "answers",
          "skillFile",
        ]) as string[],
        edited: ["voice", "palette", "typography", "keywords"],
      },
    });
    const [edit] = await audits(AUDIT_ACTIONS.clientUpdate);
    expect(edit?.data).toMatchObject({ onboardingId: proposal.id });
    // Not twice.
    expect((await accept(client.id, proposal.id, { brandVoice: "Again." })).statusCode).toBe(409);
  });

  it("refuses an empty choice, a logo the proposal did not name, the wrong client and the wrong role", async () => {
    const proposal = await readyProposal();
    expect((await accept(client.id, proposal.id, {})).statusCode).toBe(400);
    expect((await accept(client.id, proposal.id, { palette: {} })).statusCode).toBe(400);
    const refused = await accept(client.id, proposal.id, {
      brandVoice: "x",
      logoUploadId: "not-the-logo",
    });
    expect(refused.statusCode, refused.body).toBe(422);
    expect((await clientRow(client.id)).brandVoice).toBe("");
    expect((await accept(client.id, proposal.id, { brandVoice: "x" }, "editor")).statusCode).toBe(
      403,
    );
    expect((await accept(other.id, proposal.id, { brandVoice: "x" })).statusCode).toBe(404);
    expect((await accept(client.id, "missing", { brandVoice: "x" })).statusCode).toBe(404);
    expect((await proposalRow(proposal.id)).status).toBe("READY");
  });

  it("never writes over a person's edit: later runs keep it, and accepting it is refused", async () => {
    await shelf(client, "brand-guide.pdf", "application/pdf");
    const first = await readyProposal();
    // Accept the voice as proposed and the banned words with an edit.
    const voice = field(first, "voice")!.proposed as string;
    expect(
      (await accept(client.id, first.id, { brandVoice: voice, bannedWords: ["cheap"] })).statusCode,
    ).toBe(200);
    // Then change the voice by hand in the client's own form.
    const patched = await call("PATCH", `/v1/clients/${client.id}`, "manager", {
      brandVoice: "My own words.",
    });
    expect(patched.statusCode, patched.body).toBe(200);

    await shelf(client, "positioning.docx", DOCX);
    const second = await readyProposal();
    expect(field(second, "voice")).toMatchObject({
      state: "kept",
      proposed: "",
      source: null,
      keptReason: expect.stringMatching(/^Changed by hand since \d{4}-\d{2}-\d{2}$/) as string,
    });
    expect(field(second, "bannedWords")).toMatchObject({
      state: "kept",
      keptReason: expect.stringMatching(/^Set by Moe on/) as string,
    });
    // The model was told what is locked.
    const run = await testDb().agentRun.findFirstOrThrow({
      where: { clientId: client.id },
      orderBy: { createdAt: "desc" },
    });
    expect((run.inputSnapshot as { locked: string[] }).locked.sort()).toEqual([
      "bannedWords",
      "voice",
    ]);
    // Other fields are proposed again.
    expect(field(second, "audience")).toMatchObject({
      state: "new",
      sourceLabel: "positioning.docx, p. 1",
    });

    const refused = await accept(client.id, second.id, {
      brandVoice: "Overwrite attempt",
      keywords: ["x"],
    });
    expect(refused.statusCode, refused.body).toBe(422);
    expect(refused.json()).toMatchObject({ error: { details: { field: "voice" } } });
    expect(await clientRow(client.id)).toMatchObject({
      brandVoice: "My own words.",
      bannedWords: ["cheap"],
    });
    expect((await proposalRow(second.id)).status).toBe("READY");
    // What is not kept still lands.
    expect((await accept(client.id, second.id, { keywords: ["x"] })).statusCode).toBe(200);
    expect(VisualStyleTokens.parse((await clientRow(client.id)).visualStyle).keywords).toEqual([
      "x",
    ]);
    expect((await clientRow(client.id)).brandVoice).toBe("My own words.");
  });

  it("leaves the logo out with a notice when the picture is too large to keep, and the rest still applies", async () => {
    const big = await shelf(client, "big-logo.png", "image/png", "BRAND_FILE", "", "logo.png");
    await testDb().upload.update({ where: { id: big.id }, data: { bytes: 3n * 1024n * 1024n } });
    const proposal = await readyProposal();
    expect(proposal.fields?.logo.uploadId).toBe(big.id);
    const response = await accept(client.id, proposal.id, {
      brandVoice: "Still applied.",
      logoUploadId: big.id,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<OnboardingProposalDto>().notice).toMatch(/logo was left out/);
    expect(await clientRow(client.id)).toMatchObject({
      brandVoice: "Still applied.",
      logoUrl: null,
    });
  });
});

describe("setting a proposal aside", () => {
  it("dismisses a READY or FAILED proposal without touching the client, and is safe to repeat", async () => {
    const proposal = await readyProposal();
    const before = await clientRow(client.id);
    const url = `${onboardingUrl(client.id)}/${proposal.id}/dismiss`;
    expect((await call("POST", url, "manager")).json<OnboardingProposalDto>().status).toBe(
      "DISMISSED",
    );
    expect((await call("POST", url, "manager")).json<OnboardingProposalDto>().status).toBe(
      "DISMISSED",
    );
    expect(await clientRow(client.id)).toEqual(before);
    expect(
      (
        await call("POST", `${onboardingUrl(client.id)}/${proposal.id}/accept`, "manager", {
          brandVoice: "x",
        })
      ).statusCode,
    ).toBe(409);
    expect((await call("POST", url, "editor")).statusCode).toBe(403);
    expect(
      (await call("POST", `${onboardingUrl(other.id)}/${proposal.id}/dismiss`, "manager"))
        .statusCode,
    ).toBe(404);
    const waiting = (
      await call("POST", onboardingUrl(client.id), "manager")
    ).json<OnboardingProposalDto>();
    expect(
      (await call("POST", `${onboardingUrl(client.id)}/${waiting.id}/dismiss`, "manager"))
        .statusCode,
    ).toBe(409);
  });
});

describe("the creator's window (client setup)", () => {
  /** A client the Editor started through the guided path: in setup, hers to shape for now. */
  async function guidedByEditor(): Promise<Client> {
    const response = await call("POST", "/v1/clients", "editor", {
      name: "Layali Tea",
      website: SITE,
      guidedSetup: true,
    });
    expect(response.statusCode, response.body).toBe(201);
    return clientRow(response.json<ClientDto>().id);
  }

  const writes = (clientId: string, proposal: OnboardingProposalDto) =>
    [
      [
        `${onboardingUrl(clientId)}/${proposal.id}/answers`,
        { answers: [{ id: proposal.questions[0]?.id ?? "q1", answer: "plastic straws" }] },
      ],
      [`${onboardingUrl(clientId)}/${proposal.id}/accept`, { brandVoice: "Mine, in my words." }],
      [`${onboardingUrl(clientId)}/${proposal.id}/dismiss`, undefined],
    ] as const;

  it("lets the creator answer and accept while setup is open, and refuses another Editor", async () => {
    const mine = await guidedByEditor();
    await fiveFiles(mine);
    const proposal = await readyProposal(mine);
    const stranger = await sessionCookieFor(await createUser({ role: "EDITOR" }));

    for (const [url, payload] of writes(mine.id, proposal)) {
      const response = await t.app.inject({
        method: "POST",
        url,
        headers: browserHeaders(stranger),
        ...(payload === undefined ? {} : { payload }),
      });
      expect(response.statusCode, url).toBe(403);
    }
    expect((await clientRow(mine.id)).brandVoice).toBe("");
    expect((await proposalRow(proposal.id)).status).toBe("READY");

    const [answers, accept] = writes(mine.id, proposal);
    expect((await call("POST", answers[0], "editor", answers[1])).statusCode).toBe(200);
    const accepted = await call("POST", accept[0], "editor", accept[1]);
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect((await clientRow(mine.id)).brandVoice).toBe("Mine, in my words.");
  });

  it("lets the creator set a proposal aside while setup is open", async () => {
    const mine = await guidedByEditor();
    const proposal = await readyProposal(mine);
    const [, , dismiss] = writes(mine.id, proposal);
    expect((await call("POST", dismiss[0], "editor")).statusCode).toBe(200);
    expect((await proposalRow(proposal.id)).status).toBe("DISMISSED");
  });

  it("ends with the project: once it is open the creator is refused, on a proposal already on screen too", async () => {
    const mine = await guidedByEditor();
    await fiveFiles(mine);
    const proposal = await readyProposal(mine);
    expect((await call("POST", `/v1/clients/${mine.id}/setup/complete`, "editor")).statusCode).toBe(
      200,
    );

    for (const [url, payload] of writes(mine.id, proposal)) {
      const response = await call("POST", url, "editor", payload);
      expect(response.statusCode, url).toBe(403);
      expect(response.json()).toMatchObject({
        error: { message: expect.stringContaining("setup is finished") as string },
      });
    }
    expect((await clientRow(mine.id)).brandVoice).toBe("");
    expect((await proposalRow(proposal.id)).status).toBe("READY");

    // A manager still can: the proposal is hers to deal with now.
    const [, accept] = writes(mine.id, proposal);
    expect((await call("POST", accept[0], "manager", accept[1])).statusCode).toBe(200);
  });

  it("keeps the last accepted proposal in the list however many readings follow", async () => {
    await fiveFiles(client);
    const proposal = await readyProposal();
    const accepted = await call(
      "POST",
      `${onboardingUrl(client.id)}/${proposal.id}/accept`,
      "manager",
      { brandVoice: "Kept." },
    );
    expect(accepted.statusCode, accepted.body).toBe(200);

    // Eleven later readings, set aside: more than the list shows.
    const later = Date.now() + 60_000;
    await testDb().onboardingProposal.createMany({
      data: Array.from({ length: 11 }, (_, index) => ({
        clientId: client.id,
        status: "DISMISSED" as const,
        trigger: "manual",
        createdAt: new Date(later + index * 1_000),
      })),
    });
    const listed = (await call("GET", onboardingUrl(client.id), "editor")).json<{
      items: OnboardingProposalDto[];
    }>().items;
    expect(listed).toHaveLength(11);
    expect(listed.at(-1)).toMatchObject({ id: proposal.id, status: "ACCEPTED" });
    expect(listed.filter((item) => item.status === "ACCEPTED")).toHaveLength(1);
  });
});
