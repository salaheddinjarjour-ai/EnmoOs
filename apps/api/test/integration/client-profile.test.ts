import { readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import {
  MANAGER_PROFILE_PROMPT_VERSION,
  MockLlm,
  type LlmClient,
  type LlmRequest,
  type LlmResponse,
  renderBrandBlock,
} from "@enmo/agents";
import type { Client } from "@enmo/db";
import {
  AUDIT_ACTIONS,
  BrandKitFindings,
  VisualStyleTokens,
  type BrandKitProposalDto,
  type ClientDto,
  type ClientSkillDto,
  type ClientSkillResponse,
} from "@enmo/shared";
import { UnrecoverableError } from "bullmq";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Deps } from "../../src/deps";
import { brandKitExtractProcessor } from "../../src/jobs/processors/brandkit-extract";
import { JOB } from "../../src/jobs/queues";
import type { QueuedJob } from "../../src/jobs/types";
import {
  SiteFetchError,
  type SiteFetchOptions,
  type SiteFetchResult,
  type SiteFetcher,
} from "../../src/lib/safe-fetch";
import { runAgentFor } from "../../src/orchestrator/agent-run";
import { brandContextOf } from "../../src/orchestrator/context";
import { buildExtraction, readPage } from "../../src/services/brand-kit-model";
import { appendAnalystLearnings, withClientSkill } from "../../src/services/client-skill";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { sessionCookieFor, type CookieHeader } from "../helpers/auth";
import { testDb } from "../helpers/db";
import { createClient, createUser } from "../helpers/factories";
import { obliterateQueues, queuedJobs } from "../helpers/route-fixtures";

/*
 * A client's profile (Phase 2, unit D): the skill file and its versions, the brand-kit proposal
 * made from the client's website (scan job, review, apply, dismiss), and the skill file reaching
 * the agents. No test touches a network: the site comes from a fake SiteFetcher, the model is
 * MockLlm.
 */

const html = readFileSync(new URL("../fixtures/site/qahwa.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../fixtures/site/qahwa.css", import.meta.url), "utf8");

const SITE = "https://qahwa.example/";
const SHEET = "https://qahwa.example/assets/site.css";
const LOGO_URL = "https://qahwa.example/img/logo-dark.png";
/** The start of a PNG: all the logo check looks at. */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("a logo, more or less"),
]);

let t: TestApp;
let client: Client;
let other: Client;
let cookies: Record<"admin" | "manager" | "editor", CookieHeader>;
let managerId: string;
/** What the app's site fetcher reads from: a test sets it before it applies a proposal. */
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
  activeSite = { fetch: () => Promise.reject(new Error("this test did not set a site")) };
  t.clock.set(Date.now());
  await obliterateQueues(t.deps);
  const admin = await createUser({ role: "ADMIN" });
  const manager = await createUser({ role: "MANAGER" });
  const editor = await createUser({ role: "EDITOR" });
  managerId = manager.id;
  cookies = {
    admin: await sessionCookieFor(admin),
    manager: await sessionCookieFor(manager),
    editor: await sessionCookieFor(editor),
  };
  client = await createClient({ name: "Qahwa Co" });
  other = await createClient({ name: "Dar Beauty" });
});

/* ── helpers ── */

type Who = keyof typeof cookies | "nobody";

function call(method: "GET" | "POST" | "PUT", url: string, who: Who, payload?: unknown) {
  return t.app.inject({
    method,
    url,
    headers: browserHeaders(who === "nobody" ? undefined : cookies[who]),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

const skillUrl = (id: string) => `/v1/clients/${id}/skill`;
const kitUrl = (id: string) => `/v1/clients/${id}/brand-kit`;

const saveSkill = (id: string, payload: unknown, who: Who = "manager") =>
  call("PUT", skillUrl(id), who, payload);

const readSkill = async (id: string) =>
  (await call("GET", skillUrl(id), "editor")).json<ClientSkillResponse>();

const audits = (action: string) =>
  testDb().auditLog.findMany({ where: { action }, orderBy: { createdAt: "asc" } });

interface FakeSite extends SiteFetcher {
  calls: { url: string; options: SiteFetchOptions }[];
}

/** A picture the fake site serves, with the content type it claims. */
interface FakeImage {
  type: string;
  body: Buffer;
}

/** A site that answers from a table of URL → text, a picture (or → an error to throw). */
function fakeSite(table: Record<string, string | Error | FakeImage>): FakeSite {
  const calls: FakeSite["calls"] = [];
  return {
    calls,
    fetch: (url, options) => {
      calls.push({ url, options });
      const entry = table[url];
      if (entry === undefined) {
        return Promise.reject(
          new SiteFetchError("bad_status", "The site answered with status 404."),
        );
      }
      if (entry instanceof Error) return Promise.reject(entry);
      if (typeof entry === "object") {
        return Promise.resolve({
          url,
          contentType: entry.type,
          charset: null,
          kind: "image",
          body: entry.body,
          redirects: 0,
        });
      }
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

function jobFor(proposalId: string, attemptsMade = 0): QueuedJob {
  return {
    id: `brandkit-${proposalId}`,
    name: JOB.brandKitExtract,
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
  const deps: Deps = { ...t.deps, siteFetcher: qahwa(), ...overrides };
  return brandKitExtractProcessor(jobFor(proposalId, attemptsMade), deps);
}

async function requestScan(who: Who = "manager", id = client.id, url = SITE) {
  const response = await call("POST", kitUrl(id), who, { url });
  return response;
}

/** A READY proposal for `client`, scanned from the fixture site. */
async function readyProposal(forClient: Client = client) {
  const queued = (await requestScan("manager", forClient.id)).json<BrandKitProposalDto>();
  await runJob(queued.id);
  return proposalRow(queued.id);
}

/** The logo copies in a client's Storage folder: every apply writes its own, named `logo-…`. */
async function logoFiles(clientId: string): Promise<string[]> {
  const dir = path.join(t.storageDir, "clients", clientId, "assets");
  const names = await readdir(dir).catch(() => [] as string[]);
  return names.filter((name) => name.startsWith("logo-")).sort();
}

/** The Storage key a logo URL points at, or null when it is not one of ours. */
function keyOfLogoUrl(url: string | null): string | null {
  const prefix = `${t.deps.config.PUBLIC_ASSET_BASE_URL}/`;
  return url?.startsWith(prefix) ? url.slice(prefix.length) : null;
}

const proposalRow = (id: string) => testDb().brandKitProposal.findUniqueOrThrow({ where: { id } });
const clientRow = (id: string) => testDb().client.findUniqueOrThrow({ where: { id } });

/* ── skill file ── */

describe("the skill file", () => {
  it("is empty before the first save, and every signed-in role reads it", async () => {
    for (const who of ["admin", "manager", "editor"] as const) {
      const response = await call("GET", skillUrl(client.id), who);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toEqual({ current: null, history: [] });
    }
  });

  it("needs a session, and a client that exists", async () => {
    expect((await call("GET", skillUrl(client.id), "nobody")).statusCode).toBe(401);
    expect((await call("GET", skillUrl("missing-client"), "editor")).statusCode).toBe(404);
    expect((await saveSkill("missing-client", { content: "x" })).statusCode).toBe(404);
  });

  it("saves numbered versions, newest first, each with its author and source", async () => {
    const first = await saveSkill(client.id, { content: "# Qahwa\nFirst", note: "Start" });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json<ClientSkillDto>()).toMatchObject({
      version: 1,
      content: "# Qahwa\nFirst",
      source: "MANUAL",
      note: "Start",
      clientId: client.id,
      createdBy: { id: managerId },
    });
    const second = await saveSkill(client.id, { content: "# Qahwa\nSecond" }, "admin");
    expect(second.json<ClientSkillDto>()).toMatchObject({ version: 2, note: "" });

    const now = await readSkill(client.id);
    expect(now.current).toMatchObject({ version: 2, content: "# Qahwa\nSecond" });
    expect(now.history.map((v) => v.version)).toEqual([2, 1]);
    // The history lists versions, not their text.
    expect(now.history[0]).not.toHaveProperty("content");

    const old = await call("GET", `${skillUrl(client.id)}/versions/1`, "editor");
    expect(old.json<ClientSkillDto>()).toMatchObject({ version: 1, content: "# Qahwa\nFirst" });
    expect((await call("GET", `${skillUrl(client.id)}/versions/9`, "editor")).statusCode).toBe(404);
    // Another client's versions are not reachable through this client.
    const theirs = await saveSkill(other.id, { content: "theirs" });
    expect(theirs.json<ClientSkillDto>().version).toBe(1);
    expect((await readSkill(client.id)).history).toHaveLength(2);
  });

  it("is saved by managers and admins only", async () => {
    const response = await saveSkill(client.id, { content: "x" }, "editor");
    expect(response.statusCode).toBe(403);
    expect((await saveSkill(client.id, { content: "x" }, "nobody")).statusCode).toBe(401);
    expect((await readSkill(client.id)).current).toBeNull();
    expect((await saveSkill(client.id, { content: "x" }, "admin")).statusCode).toBe(200);
  });

  it("keeps the text it is given exactly, and refuses one that is too long", async () => {
    const text = "# Title\n\n  indented  \n\n- one\n- two\n\n";
    await saveSkill(client.id, { content: text });
    expect((await readSkill(client.id)).current?.content).toBe(text);
    expect((await saveSkill(client.id, { content: "x".repeat(20_001) })).statusCode).toBe(400);
    expect((await saveSkill(client.id, { note: "no text" })).statusCode).toBe(400);
    expect((await readSkill(client.id)).history).toHaveLength(1);
  });

  it("makes no new version for the text it already has", async () => {
    await saveSkill(client.id, { content: "Same" });
    const again = await saveSkill(client.id, { content: "Same", note: "ignored" });
    expect(again.statusCode).toBe(200);
    expect(again.json<ClientSkillDto>().version).toBe(1);
    expect((await readSkill(client.id)).history).toHaveLength(1);
    expect(await audits(AUDIT_ACTIONS.clientSkillWrite)).toHaveLength(1);
  });

  it("refuses a save made from an out-of-date copy instead of overwriting the newer one", async () => {
    expect((await saveSkill(client.id, { content: "one", baseVersion: 0 })).statusCode).toBe(200);
    expect((await saveSkill(client.id, { content: "two", baseVersion: 1 })).statusCode).toBe(200);
    const stale = await saveSkill(client.id, { content: "mine", baseVersion: 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: { code: "CONFLICT" } });
    const first = await saveSkill(other.id, { content: "x", baseVersion: 3 });
    expect(first.statusCode).toBe(409);
    expect((await readSkill(client.id)).current?.content).toBe("two");
  });

  it("lets only one of two saves from the same copy through", async () => {
    const results = await Promise.all([
      saveSkill(client.id, { content: "left", baseVersion: 0 }),
      saveSkill(client.id, { content: "right", baseVersion: 0 }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await readSkill(client.id)).history).toHaveLength(1);
  });

  it("restores an older version as a new one, and leaves the old one in the history", async () => {
    await saveSkill(client.id, { content: "v1 text" });
    await saveSkill(client.id, { content: "v2 text" });
    const restored = await call("POST", `${skillUrl(client.id)}/restore`, "manager", {
      version: 1,
    });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json<ClientSkillDto>()).toMatchObject({
      version: 3,
      content: "v1 text",
      source: "MANUAL",
      note: "Restored version 1",
    });
    const now = await readSkill(client.id);
    expect(now.history.map((v) => v.version)).toEqual([3, 2, 1]);
    expect((await call("GET", `${skillUrl(client.id)}/versions/2`, "editor")).json()).toMatchObject(
      {
        content: "v2 text",
      },
    );

    // Restoring what is already current changes nothing.
    const same = await call("POST", `${skillUrl(client.id)}/restore`, "manager", { version: 3 });
    expect(same.json<ClientSkillDto>().version).toBe(3);
    expect((await readSkill(client.id)).history).toHaveLength(3);

    const missing = await call("POST", `${skillUrl(client.id)}/restore`, "manager", {
      version: 42,
    });
    expect(missing.statusCode).toBe(404);
    expect(
      (await call("POST", `${skillUrl(client.id)}/restore`, "editor", { version: 1 })).statusCode,
    ).toBe(403);
    expect(
      (await call("POST", `${skillUrl(other.id)}/restore`, "manager", { version: 1 })).statusCode,
    ).toBe(404);
  });

  it("is audited like other client edits", async () => {
    await saveSkill(client.id, { content: "one" });
    await call("POST", `${skillUrl(client.id)}/restore`, "admin", { version: 1 });
    await saveSkill(client.id, { content: "two" });
    await call("POST", `${skillUrl(client.id)}/restore`, "admin", { version: 1 });
    const rows = await audits(AUDIT_ACTIONS.clientSkillWrite);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      actorId: managerId,
      entityType: "ClientSkill",
      data: { clientId: client.id, version: 1, source: "MANUAL", characters: 3 },
    });
    expect(rows[0]?.ip).toEqual(expect.any(String));
  });

  it("cannot be changed once the client is archived", async () => {
    await saveSkill(client.id, { content: "before" });
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    expect((await saveSkill(client.id, { content: "after" })).statusCode).toBe(409);
    expect(
      (await call("POST", `${skillUrl(client.id)}/restore`, "manager", { version: 1 })).statusCode,
    ).toBe(409);
    expect((await readSkill(client.id)).current?.content).toBe("before");
  });
});

/* ── asking for a brand kit ── */

describe("POST /v1/clients/:id/brand-kit", () => {
  it("queues a scan and answers 202 with the waiting proposal", async () => {
    const publish = vi.spyOn(t.deps.realtime, "publish");
    const response = await requestScan();
    expect(response.statusCode, response.body).toBe(202);
    const proposal = response.json<BrandKitProposalDto>();
    expect(proposal).toMatchObject({
      clientId: client.id,
      url: SITE,
      status: "QUEUED",
      findings: null,
      voiceSummary: null,
      error: null,
      appliedAt: null,
      createdBy: { id: managerId },
    });
    expect(await queuedJobs(t.deps)).toEqual([
      {
        id: `brandkit-${proposal.id}`,
        name: JOB.brandKitExtract,
        data: { proposalId: proposal.id },
      },
    ]);
    expect(publish).toHaveBeenCalledWith(
      expect.anything(),
      "entity.updated",
      expect.objectContaining({ entity: "clientProfile", id: proposal.id, clientId: client.id }),
    );
    publish.mockRestore();
    // It changes nothing about the client.
    expect(await clientRow(client.id)).toMatchObject({ website: null, logoUrl: null });
  });

  it("is for managers and admins", async () => {
    expect((await requestScan("editor")).statusCode).toBe(403);
    expect((await requestScan("nobody")).statusCode).toBe(401);
    expect((await requestScan("admin")).statusCode).toBe(202);
    expect(await testDb().brandKitProposal.count()).toBe(1);
  });

  it.each([
    ["plain http", "http://qahwa.example/", 400],
    ["no address", "qahwa.example", 400],
    ["a made-up scheme", "ftp://qahwa.example/", 400],
    ["localhost", "https://localhost/", 422],
    ["a loopback address", "https://127.0.0.1/", 422],
    ["a loopback address written as a number", "https://2130706433/", 422],
    ["the cloud metadata address", "https://169.254.169.254/latest/meta-data/", 422],
    ["a private address", "https://10.0.0.5/", 422],
    ["a shared (CGNAT) address", "https://100.64.0.1/", 422],
    ["an IPv6 loopback", "https://[::1]/", 422],
    ["an IPv4-mapped IPv6 address", "https://[::ffff:7f00:1]/", 422],
    ["a name that is only local", "https://intranet/", 422],
    ["credentials in the address", "https://user:pw@qahwa.example/", 422],
    ["an unusual port", "https://qahwa.example:8443/", 422],
  ])("refuses %s before anything is queued", async (_name, url, status) => {
    const response = await requestScan("manager", client.id, url);
    expect(response.statusCode, response.body).toBe(status);
    expect(await testDb().brandKitProposal.count()).toBe(0);
    expect(await queuedJobs(t.deps)).toEqual([]);
  });

  it("runs one scan per client at a time, until a stuck one is old enough to ignore", async () => {
    expect((await requestScan()).statusCode).toBe(202);
    const second = await requestScan();
    expect(second.statusCode).toBe(409);
    // Another client is unaffected.
    expect((await requestScan("manager", other.id)).statusCode).toBe(202);
    t.clock.set(Date.now() + 16 * 60_000);
    expect((await requestScan()).statusCode).toBe(202);
  });

  it("answers 404 for an unknown client and 409 for an archived one", async () => {
    expect((await requestScan("manager", "missing-client")).statusCode).toBe(404);
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
    expect((await requestScan()).statusCode).toBe(409);
  });

  it("lists the client's proposals, newest first, to anyone who can read the client", async () => {
    const first = (await requestScan()).json<BrandKitProposalDto>();
    await testDb().brandKitProposal.update({ where: { id: first.id }, data: { status: "FAILED" } });
    const second = (await requestScan()).json<BrandKitProposalDto>();
    await requestScan("manager", other.id);
    const list = await call("GET", kitUrl(client.id), "editor");
    expect(list.statusCode, list.body).toBe(200);
    expect(list.json<{ items: BrandKitProposalDto[] }>().items.map((p) => p.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect((await call("GET", kitUrl(client.id), "nobody")).statusCode).toBe(401);
    expect((await call("GET", kitUrl("missing-client"), "editor")).statusCode).toBe(404);
  });
});

/* ── creating a client with a website ── */

describe("creating a client with a website", () => {
  const create = (payload: object) => call("POST", "/v1/clients", "manager", payload);

  it("queues its brand kit", async () => {
    const response = await create({ name: "Zaytoun Foods", website: "https://zaytoun.example/" });
    expect(response.statusCode, response.body).toBe(201);
    const created = response.json<ClientDto>();
    expect(created.website).toBe("https://zaytoun.example/");
    const proposals = await testDb().brandKitProposal.findMany({ where: { clientId: created.id } });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({
      url: "https://zaytoun.example/",
      status: "QUEUED",
      createdById: managerId,
    });
    // Beside it, the onboarding run (roadmap item 2) reads the site and the shelf.
    const jobs = await queuedJobs(t.deps);
    expect(jobs.filter((job) => job.name === JOB.brandKitExtract)).toMatchObject([
      { name: JOB.brandKitExtract, data: { proposalId: proposals[0]?.id } },
    ]);
  });

  it("queues nothing for a client without one", async () => {
    const response = await create({ name: "Nowhere Ltd" });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<ClientDto>().website).toBeNull();
    expect(await testDb().brandKitProposal.count()).toBe(0);
  });

  it("still creates the client when the address can't be scanned", async () => {
    const response = await create({ name: "Local Only", website: "https://localhost/" });
    expect(response.statusCode, response.body).toBe(201);
    expect(await testDb().brandKitProposal.count()).toBe(0);
  });

  it("refuses a website that is not https", async () => {
    expect(
      (await create({ name: "Plain Http", website: "http://plain.example/" })).statusCode,
    ).toBe(400);
  });
});

/* ── the scan job ── */

describe("brandkit.extract", () => {
  it("reads the site and its style sheet and leaves a proposal to review, changing nothing else", async () => {
    const before = await clientRow(client.id);
    const site = qahwa();
    const queued = (await requestScan()).json<BrandKitProposalDto>();
    const publish = vi.spyOn(t.deps.realtime, "publish");

    await runJob(queued.id, { siteFetcher: site });

    // The page, then its own style sheet, each with the limits for its kind. Google's font sheet
    // is not fetched.
    expect(site.calls.map((c) => [c.url, c.options.allow])).toEqual([
      [SITE, ["html"]],
      [SHEET, ["css"]],
    ]);
    expect(site.calls.map((c) => c.options.maxBytes)).toEqual([1_048_576, 524_288]);

    const row = await proposalRow(queued.id);
    expect(row.status).toBe("READY");
    expect(row.error).toBeNull();
    const findings = BrandKitFindings.parse(row.findings);
    expect(findings).toMatchObject({
      pageUrl: SITE,
      title: "Qahwa Co — Small-batch coffee",
      stylesheetsRead: 1,
    });
    expect(findings.colors[0]).toMatchObject({ hex: "#7A4B2A", role: "primary" });
    expect(findings.logos[0]?.url).toBe("https://qahwa.example/brand/logo.svg");
    expect(findings.fonts.map((f) => f.family)).toContain("Inter");
    // The Manager's proposal, from what the site really uses.
    expect(findings.suggestion).not.toBeNull();
    expect(findings.suggestion?.palette).toMatchObject({
      primary: "#7A4B2A",
      background: "#F5E6D3",
      accent: "#D9822B",
    });
    expect(findings.suggestion?.typography).toEqual({ display: "INTER", body: "POPPINS" });
    expect(findings.suggestion?.skillFile).toContain("# Qahwa Co");
    expect(row.voiceSummary).toBe(findings.suggestion?.voiceSummary);
    const run = await testDb().agentRun.findUniqueOrThrow({ where: { id: row.agentRunId! } });
    expect(run).toMatchObject({
      agent: "MANAGER",
      action: "profile",
      outcome: "OK",
      clientId: client.id,
      promptVersion: MANAGER_PROFILE_PROMPT_VERSION,
    });

    // Nothing about the client changed, and no skill file was written.
    expect(await clientRow(client.id)).toEqual(before);
    expect(await testDb().clientSkill.count()).toBe(0);
    expect(publish).toHaveBeenCalledWith(
      expect.anything(),
      "entity.updated",
      expect.objectContaining({ entity: "clientProfile", id: queued.id }),
    );
    publish.mockRestore();
  });

  it("gives the Manager the page as data, the discovery answers and the voice already on file", async () => {
    await testDb().client.update({
      where: { id: client.id },
      data: { brandVoice: "Warm and unhurried." },
    });
    await saveSkill(client.id, { content: "# Qahwa Co\n\n- Closed on Fridays" });
    const queued = (await requestScan()).json<BrandKitProposalDto>();
    await runJob(queued.id);
    const run = await testDb().agentRun.findFirstOrThrow({
      where: { clientId: client.id, action: "profile" },
    });
    const input = run.inputSnapshot as {
      brand: { brandVoice: string; skillFile: string };
      site: { pageUrl: string };
    };
    expect(input.brand.brandVoice).toBe("Warm and unhurried.");
    expect(input.brand.skillFile).toContain("Closed on Fridays");
    expect(input.site.pageUrl).toBe(SITE);
    const findings = BrandKitFindings.parse((await proposalRow(queued.id)).findings);
    // The model builds on the file the team has instead of dropping it.
    expect(findings.suggestion?.skillFile).toContain("Closed on Fridays");
  });

  it("carries on without a style sheet it can't read", async () => {
    const site = fakeSite({
      [SITE]: html,
      [SHEET]: new SiteFetchError("blocked_address", "private"),
    });
    const queued = (await requestScan()).json<BrandKitProposalDto>();
    await runJob(queued.id, { siteFetcher: site });
    const row = await proposalRow(queued.id);
    expect(row.status).toBe("READY");
    expect(BrandKitFindings.parse(row.findings).stylesheetsRead).toBe(0);
  });

  it("fails with the reason when the site is refused, and does not retry", async () => {
    const queued = (await requestScan()).json<BrandKitProposalDto>();
    const refusal = new SiteFetchError(
      "blocked_address",
      "That address points inside a private network, so it is not read.",
    );
    await expect(runJob(queued.id, { siteFetcher: fakeSite({ [SITE]: refusal }) })).rejects.toThrow(
      UnrecoverableError,
    );
    const row = await proposalRow(queued.id);
    expect(row).toMatchObject({ status: "FAILED", error: refusal.message, findings: null });
    expect(await clientRow(client.id)).toMatchObject({ website: null, logoUrl: null });
    // A person can look at it and ask again.
    const listed = (await call("GET", kitUrl(client.id), "editor")).json<{
      items: BrandKitProposalDto[];
    }>();
    expect(listed.items[0]).toMatchObject({ status: "FAILED", error: refusal.message });
    expect((await requestScan()).statusCode).toBe(202);
  });

  it("waits and tries again when the site is slow, and gives up on the last attempt", async () => {
    const queued = (await requestScan()).json<BrandKitProposalDto>();
    const slow = new SiteFetchError("timeout", "The site took too long to answer.");
    await expect(runJob(queued.id, { siteFetcher: fakeSite({ [SITE]: slow }) })).rejects.toBe(slow);
    expect((await proposalRow(queued.id)).status).toBe("QUEUED");

    await expect(runJob(queued.id, { siteFetcher: fakeSite({ [SITE]: slow }) }, 2)).rejects.toThrow(
      UnrecoverableError,
    );
    expect(await proposalRow(queued.id)).toMatchObject({ status: "FAILED", error: slow.message });
  });

  it("fails readably when the Manager can't produce a usable profile", async () => {
    const queued = (await requestScan()).json<BrandKitProposalDto>();
    const llm = new MockLlm({ faults: "MANAGER.profile:invalid*5" });
    await expect(runJob(queued.id, { llm })).rejects.toThrow(UnrecoverableError);
    const row = await proposalRow(queued.id);
    expect(row.status).toBe("FAILED");
    expect(row.error).toMatch(/could not write a usable profile/);
    expect(row.findings).toBeNull();
  });

  it("does nothing for a proposal that is not waiting, or whose client was archived", async () => {
    const site = qahwa();
    const ready = await readyProposal();
    expect(await runJob(ready.id, { siteFetcher: site })).toEqual({ skipped: "not waiting" });
    expect(await runJob("missing-proposal", { siteFetcher: site })).toEqual({
      skipped: "not waiting",
    });
    expect(site.calls).toEqual([]);

    const queued = (await requestScan("manager", other.id)).json<BrandKitProposalDto>();
    await testDb().client.update({ where: { id: other.id }, data: { archivedAt: new Date() } });
    expect(await runJob(queued.id, { siteFetcher: site })).toEqual({ skipped: "client archived" });
    expect((await proposalRow(queued.id)).status).toBe("FAILED");
    expect(site.calls).toEqual([]);
  });
});

/* ── reviewing a proposal ── */

describe("applying a proposal", () => {
  const apply = (id: string, proposalId: string, payload: unknown, who: Who = "manager") =>
    call("POST", `${kitUrl(id)}/${proposalId}/apply`, who, payload);

  it("changes only what the person chose, with their own edits, and records it", async () => {
    await saveSkill(client.id, { content: "Old notes" });
    const proposal = await readyProposal();
    const before = await clientRow(client.id);
    const site = fakeSite({ [LOGO_URL]: { type: "image/png", body: PNG } });
    activeSite = site;

    const response = await apply(client.id, proposal.id, {
      website: true,
      logoUrl: LOGO_URL,
      palette: { primary: "#7a4b2a", accent: "#112233" },
      typography: { display: "POPPINS" },
      voice: "Warm, unhurried, never pushy.",
      skill: "# Qahwa Co\n\nEdited by a person.",
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<BrandKitProposalDto>()).toMatchObject({
      id: proposal.id,
      status: "APPLIED",
      appliedAt: expect.any(String) as string,
    });
    expect(response.json<BrandKitProposalDto>().notice ?? null).toBeNull();

    const after = await clientRow(client.id);
    // The logo is a copy in our own Storage, never a link to the scanned site.
    // Each apply stores its own copy, under a key with a random segment.
    const logoKey = keyOfLogoUrl(after.logoUrl) ?? "";
    expect(logoKey).toMatch(
      new RegExp(`^clients/${client.id}/assets/logo-${proposal.id}-[0-9a-f]{32}\\.png$`),
    );
    expect(after).toMatchObject({
      website: SITE,
      brandVoice: "Warm, unhurried, never pushy.",
    });
    expect(after.logoUrl).not.toContain("qahwa.example");
    expect((await t.deps.storage.get(logoKey))?.body.equals(PNG)).toBe(true);
    expect((await t.deps.storage.get(logoKey))?.contentType).toBe("image/png");
    // Fetched through the guarded fetcher: pictures only, and no more than 2 MB.
    expect(site.calls).toEqual([
      { url: LOGO_URL, options: { allow: ["image"], maxBytes: 2 * 1024 * 1024 } },
    ]);
    const style = VisualStyleTokens.parse(after.visualStyle);
    const was = VisualStyleTokens.parse(before.visualStyle);
    // The two slots chosen change; the rest of the palette and the body font stay as they were.
    expect(style.palette).toEqual({ ...was.palette, primary: "#7A4B2A", accent: "#112233" });
    expect(style.typography).toEqual({ ...was.typography, display: "POPPINS" });
    expect({ ...style, palette: was.palette, typography: was.typography }).toEqual(was);

    const skill = await readSkill(client.id);
    expect(skill.current).toMatchObject({
      version: 2,
      source: "BRAND_KIT",
      content: "# Qahwa Co\n\nEdited by a person.",
      createdBy: { id: managerId },
    });
    expect(skill.history.map((v) => v.version)).toEqual([2, 1]);

    const [applied] = await audits(AUDIT_ACTIONS.brandKitApply);
    expect(applied).toMatchObject({
      actorId: managerId,
      entityType: "BrandKitProposal",
      entityId: proposal.id,
      data: {
        clientId: client.id,
        url: SITE,
        applied: ["website", "logoUrl", "brandVoice", "palette", "typography", "skillFile"],
      },
    });
    const [edit] = await audits(AUDIT_ACTIONS.clientUpdate);
    expect(edit).toMatchObject({
      actorId: managerId,
      entityType: "Client",
      entityId: client.id,
      data: { brandKitId: proposal.id },
    });
    expect(edit?.data).toMatchObject({
      fields: expect.arrayContaining([
        "website",
        "logoUrl",
        "brandVoice",
        "visualStyle",
      ]) as string[],
    });
  });

  describe("the logo", () => {
    const PROBLEMS: [string, FakeImage | Error][] = [
      ["an SVG, which can carry script", { type: "image/svg+xml", body: Buffer.from("<svg/>") }],
      ["a picture of a kind we don't keep", { type: "image/gif", body: Buffer.from("GIF89a....") }],
      [
        "bytes that are not the picture they claim",
        { type: "image/png", body: Buffer.from("<svg onload=alert(1)>") },
      ],
      [
        "a PNG too big for the limit",
        { type: "image/png", body: Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]) },
      ],
      [
        "a site that refuses it",
        new SiteFetchError("bad_status", "The site answered with status 404."),
      ],
      [
        "a picture that is too large",
        new SiteFetchError("too_large", "The page is too large to read."),
      ],
      ["a connection that breaks", new Error("socket hang up")],
    ];

    it.each(PROBLEMS)(
      "is left out, and the rest still applies, when the site sends %s",
      async (_name, entry) => {
        const proposal = await readyProposal();
        activeSite = fakeSite({ [LOGO_URL]: entry });

        const response = await apply(client.id, proposal.id, {
          website: true,
          logoUrl: LOGO_URL,
          voice: "Still applied.",
        });
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json<BrandKitProposalDto>()).toMatchObject({
          status: "APPLIED",
          notice: expect.stringMatching(/logo.*left out/i) as string,
        });
        expect(await clientRow(client.id)).toMatchObject({
          website: SITE,
          logoUrl: null,
          brandVoice: "Still applied.",
        });
        expect(await logoFiles(client.id)).toEqual([]);
        const [applied] = await audits(AUDIT_ACTIONS.brandKitApply);
        expect(applied?.data).toMatchObject({ applied: ["website", "brandVoice"] });
      },
    );

    it("keeps a JPEG and a WebP as they are", async () => {
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jfif")]);
      const webp = Buffer.concat([
        Buffer.from("RIFF"),
        Buffer.from([0x20, 0, 0, 0]),
        Buffer.from("WEBPVP8 "),
      ]);
      for (const [type, body, ext] of [
        ["image/jpeg", jpeg, "jpg"],
        ["image/webp", webp, "webp"],
      ] as const) {
        const proposal = await readyProposal();
        activeSite = fakeSite({ [LOGO_URL]: { type, body } });
        const response = await apply(client.id, proposal.id, { logoUrl: LOGO_URL });
        expect(response.statusCode, response.body).toBe(200);
        const key = keyOfLogoUrl((await clientRow(client.id)).logoUrl) ?? "";
        expect(key).toMatch(
          new RegExp(`^clients/${client.id}/assets/logo-${proposal.id}-[0-9a-f]{32}\\.${ext}$`),
        );
        expect((await t.deps.storage.get(key))?.body).toEqual(body);
      }
    });

    it("is only fetched when it is one of the logos the scan found, and when nothing else is refused", async () => {
      const proposal = await readyProposal();
      const site = fakeSite({ "https://evil.example/logo.png": { type: "image/png", body: PNG } });
      activeSite = site;
      const refused = await apply(client.id, proposal.id, {
        website: true,
        logoUrl: "https://evil.example/logo.png",
      });
      expect(refused.statusCode, refused.body).toBe(422);
      expect(site.calls).toEqual([]);
      expect(await logoFiles(client.id)).toEqual([]);

      // A person who ticks no logo costs no fetch.
      activeSite = site;
      expect((await apply(client.id, proposal.id, { website: true })).statusCode).toBe(200);
      expect(site.calls).toEqual([]);
    });

    it("is not left in Storage when the apply itself is refused afterwards", async () => {
      const proposal = await readyProposal();
      activeSite = fakeSite({ [LOGO_URL]: { type: "image/png", body: PNG } });
      await testDb().client.update({ where: { id: client.id }, data: { archivedAt: new Date() } });
      const response = await apply(client.id, proposal.id, { logoUrl: LOGO_URL });
      expect(response.statusCode).toBe(409);
      expect(await logoFiles(client.id)).toEqual([]);
    });

    it("survives a second apply of the same proposal at the same moment: one wins, and its logo is still stored", async () => {
      const proposal = await readyProposal();
      // Both calls have read the proposal as READY and fetched the logo before either writes.
      let arrived = 0;
      let release!: () => void;
      const bothArrived = new Promise<void>((resolve) => {
        release = resolve;
      });
      activeSite = {
        fetch: async (url) => {
          arrived += 1;
          if (arrived === 2) release();
          await bothArrived;
          return {
            url,
            contentType: "image/png",
            charset: null,
            kind: "image",
            body: PNG,
            redirects: 0,
          } satisfies SiteFetchResult;
        },
      };

      const responses = await Promise.all([
        apply(client.id, proposal.id, { logoUrl: LOGO_URL }),
        apply(client.id, proposal.id, { logoUrl: LOGO_URL }),
      ]);
      expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);

      // The client's logo points at an object that still exists; the loser's copy is gone.
      const key = keyOfLogoUrl((await clientRow(client.id)).logoUrl);
      expect(key).not.toBeNull();
      expect((await t.deps.storage.get(key!))?.body.equals(PNG)).toBe(true);
      expect(await logoFiles(client.id)).toEqual([path.basename(key!)]);
    });
  });

  it("applies just the voice, leaving the rest of the client alone", async () => {
    const proposal = await readyProposal();
    const before = await clientRow(client.id);
    const response = await apply(client.id, proposal.id, { voice: "Plain and warm." });
    expect(response.statusCode, response.body).toBe(200);
    const after = await clientRow(client.id);
    expect(after.brandVoice).toBe("Plain and warm.");
    expect({ ...after, brandVoice: "", updatedAt: before.updatedAt }).toEqual({
      ...before,
      brandVoice: "",
    });
    expect(await testDb().clientSkill.count()).toBe(0);
  });

  it("applies the model's own suggestion as it stands", async () => {
    const proposal = await readyProposal();
    const { suggestion } = BrandKitFindings.parse((await proposalRow(proposal.id)).findings);
    const response = await apply(client.id, proposal.id, {
      // Only the slots the model filled: a slot it left empty is simply not sent.
      palette: Object.fromEntries(
        Object.entries(suggestion!.palette).filter(([, hex]) => hex !== null),
      ),
      voice: suggestion!.voiceSummary,
      skill: suggestion!.skillFile,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(VisualStyleTokens.parse((await clientRow(client.id)).visualStyle).palette.primary).toBe(
      "#7A4B2A",
    );
    expect((await readSkill(client.id)).current?.content).toBe(suggestion!.skillFile);
  });

  it("applies nothing at all when one part is refused", async () => {
    const proposal = await readyProposal();
    const before = await clientRow(client.id);
    const response = await apply(client.id, proposal.id, {
      website: true,
      voice: "Should not stick.",
      logoUrl: "https://evil.example/logo.png",
    });
    expect(response.statusCode, response.body).toBe(422);
    expect(await clientRow(client.id)).toEqual(before);
    expect((await proposalRow(proposal.id)).status).toBe("READY");
    expect(await audits(AUDIT_ACTIONS.brandKitApply)).toEqual([]);
  });

  it("refuses an empty choice, a bad value, and a second go", async () => {
    const proposal = await readyProposal();
    for (const payload of [
      {},
      { palette: {} },
      { voice: "" },
      { palette: { primary: "brown" } },
      { typography: { body: "COMIC_SANS" } },
      { logoUrl: "http://qahwa.example/logo.png" },
    ]) {
      expect((await apply(client.id, proposal.id, payload)).statusCode).toBe(400);
    }
    expect((await apply(client.id, proposal.id, { website: true })).statusCode).toBe(200);
    const again = await apply(client.id, proposal.id, { voice: "Too late." });
    expect(again.statusCode).toBe(409);
    expect((await clientRow(client.id)).brandVoice).not.toBe("Too late.");
  });

  it("is for managers and admins, and for the client the proposal belongs to", async () => {
    const proposal = await readyProposal();
    expect((await apply(client.id, proposal.id, { website: true }, "editor")).statusCode).toBe(403);
    expect((await apply(client.id, proposal.id, { website: true }, "nobody")).statusCode).toBe(401);
    expect((await apply(other.id, proposal.id, { website: true })).statusCode).toBe(404);
    expect((await apply(client.id, "missing-proposal", { website: true })).statusCode).toBe(404);
    expect((await proposalRow(proposal.id)).status).toBe("READY");
    expect((await apply(client.id, proposal.id, { website: true }, "admin")).statusCode).toBe(200);
  });

  it("refuses a scan that has not finished or has failed, and an archived client", async () => {
    const waiting = (await requestScan()).json<BrandKitProposalDto>();
    expect((await apply(client.id, waiting.id, { website: true })).statusCode).toBe(409);
    await testDb().brandKitProposal.update({
      where: { id: waiting.id },
      data: { status: "FAILED" },
    });
    expect((await apply(client.id, waiting.id, { website: true })).statusCode).toBe(409);

    const proposal = await readyProposal(other);
    await testDb().client.update({ where: { id: other.id }, data: { archivedAt: new Date() } });
    expect((await apply(other.id, proposal.id, { website: true })).statusCode).toBe(409);
    expect((await clientRow(other.id)).website).toBeNull();
  });

  it("loses nothing when two people apply at once", async () => {
    const proposal = await readyProposal();
    const results = await Promise.all([
      apply(client.id, proposal.id, { voice: "First." }),
      apply(client.id, proposal.id, { voice: "Second." }),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await audits(AUDIT_ACTIONS.brandKitApply)).toHaveLength(1);
  });
});

describe("dismissing a proposal", () => {
  const dismiss = (id: string, proposalId: string, who: Who = "manager") =>
    call("POST", `${kitUrl(id)}/${proposalId}/dismiss`, who);

  it("sets it aside without touching the client, and is safe to repeat", async () => {
    const proposal = await readyProposal();
    const before = await clientRow(client.id);
    const response = await dismiss(client.id, proposal.id);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<BrandKitProposalDto>().status).toBe("DISMISSED");
    expect((await dismiss(client.id, proposal.id)).json<BrandKitProposalDto>().status).toBe(
      "DISMISSED",
    );
    expect(await clientRow(client.id)).toEqual(before);
    const apply = await call("POST", `${kitUrl(client.id)}/${proposal.id}/apply`, "manager", {
      website: true,
    });
    expect(apply.statusCode).toBe(409);
  });

  it("also clears away a failed scan, but not one still running or already applied", async () => {
    const scan = (await requestScan()).json<BrandKitProposalDto>();
    expect((await dismiss(client.id, scan.id)).statusCode).toBe(409);
    await testDb().brandKitProposal.update({ where: { id: scan.id }, data: { status: "FAILED" } });
    expect((await dismiss(client.id, scan.id)).json<BrandKitProposalDto>().status).toBe(
      "DISMISSED",
    );

    const proposal = await readyProposal();
    await call("POST", `${kitUrl(client.id)}/${proposal.id}/apply`, "manager", { website: true });
    expect((await dismiss(client.id, proposal.id)).statusCode).toBe(409);
  });

  it("is for managers and admins, and for the client the proposal belongs to", async () => {
    const proposal = await readyProposal();
    expect((await dismiss(client.id, proposal.id, "editor")).statusCode).toBe(403);
    expect((await dismiss(client.id, proposal.id, "nobody")).statusCode).toBe(401);
    expect((await dismiss(other.id, proposal.id)).statusCode).toBe(404);
    expect((await dismiss(client.id, "missing-proposal")).statusCode).toBe(404);
    expect((await proposalRow(proposal.id)).status).toBe("READY");
  });
});

/* ── the skill file reaches the agents ── */

/** Passes every request to MockLlm and keeps it. */
class SpyLlm implements LlmClient {
  readonly provider = "mock" as const;
  readonly model: string;
  readonly requests: LlmRequest[] = [];
  readonly #inner = new MockLlm();
  constructor() {
    this.model = this.#inner.model;
  }
  complete(request: LlmRequest): Promise<LlmResponse> {
    this.requests.push(request);
    return this.#inner.complete(request);
  }
}

describe("the skill file in the agents' prompts", () => {
  const siteFindings = () => buildExtraction(readPage(html, SITE), [css]);

  async function brandBlockSeenBy(forClient: Client): Promise<string> {
    const spy = new SpyLlm();
    const row = await clientRow(forClient.id);
    await runAgentFor(
      { ...t.deps, llm: spy },
      "MANAGER.profile",
      { brand: brandContextOf(row), site: siteFindings() },
      { taskId: null, campaignId: null, clientId: forClient.id },
    );
    expect(spy.requests).toHaveLength(1);
    const blocks = spy.requests[0]!.system;
    expect(blocks).toHaveLength(2);
    return blocks[1]!.text;
  }

  it("holds the client's current skill file when it has one", async () => {
    await saveSkill(client.id, { content: "# Qahwa Co\n\n- Roasts every Thursday" });
    await saveSkill(client.id, {
      content: "# Qahwa Co\n\n- Roasts every Thursday\n- Sells out Saturday",
    });
    const block = await brandBlockSeenBy(client);
    expect(block).toContain("## Skill file");
    expect(block).toContain("<skill_file>\n# Qahwa Co");
    expect(block).toContain("- Sells out Saturday");
    // The agent's record of what it was given says so too.
    const run = await testDb().agentRun.findFirstOrThrow({ where: { clientId: client.id } });
    expect((run.inputSnapshot as { brand: { skillFile: string } }).brand.skillFile).toContain(
      "Sells out Saturday",
    );
  });

  it("follows the newest version, including a restored one", async () => {
    await saveSkill(client.id, { content: "first draft" });
    await saveSkill(client.id, { content: "second draft" });
    await call("POST", `${skillUrl(client.id)}/restore`, "manager", { version: 1 });
    const block = await brandBlockSeenBy(client);
    expect(block).toContain("first draft");
    expect(block).not.toContain("second draft");
  });

  it("leaves the prompt exactly as it was for a client without one", async () => {
    const row = await clientRow(client.id);
    const block = await brandBlockSeenBy(client);
    expect(block).toBe(renderBrandBlock(brandContextOf(row)));
    expect(block).not.toContain("Skill file");
    // A file with only blank space is no file.
    await saveSkill(client.id, { content: "  \n " });
    expect(await brandBlockSeenBy(client)).toBe(renderBrandBlock(brandContextOf(row)));
  });

  it("does not hand one client's file to another", async () => {
    await saveSkill(other.id, { content: "Only for Dar Beauty" });
    expect(await brandBlockSeenBy(client)).not.toContain("Only for Dar Beauty");
  });

  describe("withClientSkill", () => {
    it("returns inputs that have no brand, or no skill file to add, untouched", async () => {
      const db = t.deps.prisma;
      const none = { name: "x" };
      expect(await withClientSkill(db, none)).toBe(none);
      const noBrand = { brand: null };
      expect(await withClientSkill(db, noBrand)).toBe(noBrand);
      expect(await withClientSkill(db, "text")).toBe("text");
      const plain = { brand: { clientId: client.id, name: "Qahwa Co" } };
      expect(await withClientSkill(db, plain)).toBe(plain);
    });

    it("adds the file without changing the input it was given, and keeps one already there", async () => {
      await saveSkill(client.id, { content: "Notes" });
      const input = { brand: { clientId: client.id, name: "Qahwa Co" }, extra: 1 };
      const withSkill = await withClientSkill(t.deps.prisma, input);
      expect(withSkill).toEqual({
        brand: { clientId: client.id, name: "Qahwa Co", skillFile: "Notes" },
        extra: 1,
      });
      expect(input.brand).not.toHaveProperty("skillFile");
      const given = { brand: { clientId: client.id, skillFile: "Mine" } };
      expect(await withClientSkill(t.deps.prisma, given)).toBe(given);
    });
  });
});

/* ── the Analyst's additions ── */

describe("appendAnalystLearnings", () => {
  const week = (weekOf: string, ...takeaways: string[]) => ({
    clientName: "Qahwa Co",
    weekOf,
    takeaways,
  });

  it("adds a week under the Analyst's heading as a new ANALYST version, keeping the team's text", async () => {
    await saveSkill(client.id, { content: "# Qahwa Co\n\n## How it sounds\nWarm." });
    const version = await appendAnalystLearnings(
      t.deps,
      client.id,
      week("2026-10-05", "Reels won"),
    );
    expect(version).toBe(2);
    const skill = await readSkill(client.id);
    expect(skill.current).toMatchObject({
      version: 2,
      source: "ANALYST",
      note: "Learnings from the week of 2026-10-05",
      createdBy: null,
    });
    expect(skill.current?.content).toContain("## How it sounds\nWarm.");
    expect(skill.current?.content).toContain("### Week of 2026-10-05\n- Reels won");
    // The version before it is untouched.
    expect((await call("GET", `${skillUrl(client.id)}/versions/1`, "editor")).json()).toMatchObject(
      {
        content: "# Qahwa Co\n\n## How it sounds\nWarm.",
      },
    );
    const [row] = (await audits(AUDIT_ACTIONS.clientSkillWrite)).slice(-1);
    expect(row).toMatchObject({ actorId: null, data: { source: "ANALYST", version: 2 } });
  });

  it("starts a skill file for a client that has none, and adds nothing for a week with no learnings", async () => {
    expect(await appendAnalystLearnings(t.deps, client.id, week("2026-10-05"))).toBeNull();
    expect((await readSkill(client.id)).current).toBeNull();
    expect(await appendAnalystLearnings(t.deps, client.id, week("2026-10-05", "Reels won"))).toBe(
      1,
    );
    expect((await readSkill(client.id)).current?.content.startsWith("# Qahwa Co\n")).toBe(true);
  });

  it("makes no new version when the same week is read again with the same result", async () => {
    await appendAnalystLearnings(t.deps, client.id, week("2026-10-05", "Reels won"));
    expect(
      await appendAnalystLearnings(t.deps, client.id, week("2026-10-05", "Reels won")),
    ).toBeNull();
    expect((await readSkill(client.id)).history).toHaveLength(1);
  });

  it("never throws: a failure is logged and the analysis goes on", async () => {
    const warn = vi.spyOn(t.deps.logger, "warn");
    const broken = {
      logger: t.deps.logger,
      prisma: new Proxy(t.deps.prisma, {
        get: (target, key) =>
          key === "$transaction"
            ? () => Promise.reject(new Error("db down"))
            : (Reflect.get(target, key) as unknown),
      }),
    };
    expect(await appendAnalystLearnings(broken, client.id, week("2026-10-05", "x"))).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
