import { createHash } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Asset, Client } from "@enmo/db";
import { putFootageFile } from "@enmo/providers";
import {
  QUICK_IMAGE_DESIGN_NOTE,
  type ApplyDesignResponse,
  type AssetDetailDto,
  type DesignArtifactDto,
  type DesignArtifactListResponse,
  type DesignFileListResponse,
} from "@enmo/shared";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openApprovalRound } from "../../src/orchestrator/approval-round";
import { odProjectIdFor } from "../../src/services/design";
import {
  DESIGN_IMPORT_STALE_MS,
  failStaleDesignImports,
} from "../../src/services/design-artifacts";
import { browserHeaders, buildTestApp, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createAsset, createClient, createVariantFrame } from "../helpers/factories";
import {
  createTeam,
  obliterateQueues,
  queuedJobs,
  seedCampaign,
  seedPipeline,
  sender,
  testCopy,
  type Team,
} from "../helpers/route-fixtures";

/*
 * Designs brought back from the Design workspace (services/design-artifacts.ts): the project's
 * files listed from the daemon, a file brought in as a private draft (exact bytes, checked and
 * fingerprinted), then used as a new picture or as the next version of a post's shot or a
 * conversation picture, with the post sent back to approval the way a replaced take is. The daemon
 * is a fake that lists files in the shape the pinned daemon used on 2026-11-09 (with each file's
 * place on its disk, which must never reach a browser) and serves their bytes.
 */

interface FakeFile {
  bytes: Buffer;
  mtime: number;
  /** What the list says the size is, when it isn't the bytes' (a file that grew). */
  listedSize?: number;
  /** The bytes are sent only once this settles: a slow read. */
  hold?: Promise<void>;
}

let daemon: Server;
let t: TestApp;
let team: Team;
let client: Client;
const projects = new Map<string, { id: string; name: string }>();
const projectFiles = new Map<string, Map<string, FakeFile>>();
let listFails = false;
const send = sender(() => t.app);

function readAll(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function filesOf(projectId: string): Map<string, FakeFile> {
  let files = projectFiles.get(projectId);
  if (!files) {
    files = new Map();
    projectFiles.set(projectId, files);
  }
  return files;
}

beforeAll(async () => {
  daemon = createServer((request, response) => {
    void readAll(request).then((body) => {
      const url = request.url ?? "/";
      const json = (status: number, value: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      const one = /^\/api\/projects\/([^/?]+)$/.exec(url);
      if (request.method === "GET" && one) {
        const project = projects.get(decodeURIComponent(one[1]!));
        if (!project) return json(404, { error: { code: "PROJECT_NOT_FOUND" } });
        return json(200, { project, resolvedDir: "/home/od/data/projects/x" });
      }
      if (request.method === "POST" && url === "/api/projects") {
        const { id, name } = JSON.parse(body) as { id: string; name: string };
        projects.set(id, { id, name });
        return json(200, { project: { id, name }, conversationId: "conv-1" });
      }
      const files = /^\/api\/projects\/([^/?]+)\/files$/.exec(url);
      if (files && request.method === "POST") {
        const { name, content } = JSON.parse(body) as { name: string; content: string };
        filesOf(decodeURIComponent(files[1]!)).set(name, {
          bytes: Buffer.from(content),
          mtime: Date.now(),
        });
        return json(200, { file: { name } });
      }
      if (files && request.method === "GET") {
        if (listFails) return json(500, { error: { code: "LIST_FAILED" } });
        const projectId = decodeURIComponent(files[1]!);
        return json(200, {
          files: [...filesOf(projectId)].map(([filePath, file]) => ({
            name: filePath,
            path: filePath,
            localPath: `/home/od/data/projects/${projectId}/${filePath}`,
            type: "file",
            size: file.listedSize ?? file.bytes.length,
            mtime: file.mtime + 0.4321,
            kind: "image",
            mime: "application/octet-stream",
          })),
        });
      }
      const read = /^\/api\/projects\/([^/?]+)\/(raw|files)\/(.+)$/.exec(url);
      if (read && request.method === "GET") {
        const filePath = read[3]!.split("/").map(decodeURIComponent).join("/");
        const file = filesOf(decodeURIComponent(read[1]!)).get(filePath);
        if (!file) return json(404, { error: { code: "FILE_NOT_FOUND" } });
        // Like the daemon, the raw route rewrites a page for its preview.
        const page = read[2] === "raw" && filePath.endsWith(".html");
        const bytes = page
          ? Buffer.concat([file.bytes, Buffer.from("<!-- preview -->")])
          : file.bytes;
        void (file.hold ?? Promise.resolve()).then(() => {
          response.writeHead(200, { "content-type": "application/octet-stream" });
          response.end(bytes);
        });
        return;
      }
      return json(200, { ok: true });
    });
  });
  await new Promise<void>((resolve) => daemon.listen(0, "127.0.0.1", () => resolve()));
  const daemonUrl = `http://127.0.0.1:${(daemon.address() as AddressInfo).port}`;
  t = await buildTestApp({ env: { OPEN_DESIGN_URL: daemonUrl }, fetch: globalThis.fetch });
});

afterAll(async () => {
  await obliterateQueues(t.deps);
  await t.close();
  daemon.closeAllConnections();
  await new Promise<void>((resolve) => daemon.close(() => resolve()));
});

beforeEach(async () => {
  listFails = false;
  team = await createTeam();
  client = await createClient({ name: "Layla Bakery" });
});

const solid = (width: number, height: number, r = 42) =>
  sharp({ create: { width, height, channels: 3, background: { r, g: 111, b: 75 } } });
const png = (width: number, height: number, r?: number) => solid(width, height, r).png().toBuffer();
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const VIDEO = path.resolve(__dirname, "../fixtures/design/portrait-faststart.mp4");

/** Opens Design for the client, as the EnmoLab view does: the project and the brand file appear. */
async function openDesign(forClient: Client = client) {
  const response = await send(
    "POST",
    `/v1/clients/${forClient.id}/design/session`,
    team.cookies.editor,
  );
  expect(response.statusCode, response.body).toBe(201);
}

function put(filePath: string, bytes: Buffer, extra: Partial<FakeFile> = {}, forClient = client) {
  filesOf(odProjectIdFor(forClient.id)).set(filePath, { bytes, mtime: Date.now(), ...extra });
}

function bringIn(filePath: string, cookie = team.cookies.editor, forClient = client) {
  return send("POST", `/v1/clients/${forClient.id}/design/artifacts`, cookie, { path: filePath });
}

async function broughtIn(filePath: string): Promise<DesignArtifactDto> {
  const response = await bringIn(filePath);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<DesignArtifactDto>();
}

function apply(artifactId: string, body: unknown, cookie = team.cookies.editor) {
  return send("POST", `/v1/design/artifacts/${artifactId}/apply`, cookie, body);
}

function getFile(url: string, cookie: string | null = team.cookies.editor) {
  return t.app.inject({ method: "GET", url, headers: cookie ? browserHeaders(cookie) : {} });
}

/** The files a refused or failed attempt might have left, in either storage space. */
async function leftovers(forClient: Client, folder: "design" | "assets", prefix = "") {
  const found: string[] = [];
  for (const root of [t.storageDir, path.join(t.storageDir, ".private")]) {
    const dir = path.join(root, "clients", forClient.id, folder);
    const names = await readdir(dir).catch(() => [] as string[]);
    found.push(...names.filter((name) => name.startsWith(prefix)));
  }
  return found;
}

describe("GET /v1/clients/:id/design/files", () => {
  it("lists what may be brought in, newest first, with no brand file, hidden file or disk path", async () => {
    await openDesign();
    const now = Date.now();
    put("old.png", await png(90, 160), { mtime: now - 60_000 });
    put("reel/clip.mp4", await readFile(VIDEO), { mtime: now + 10_000 });
    put("deck/page.html", Buffer.from("<h1>hi</h1>"), { mtime: now - 30_000 });
    put(".file-versions/old.png", await png(90, 160));
    put("huge.png", Buffer.from("x"), { listedSize: 26 * 1024 * 1024, mtime: now + 5_000 });

    const response = await send(
      "GET",
      `/v1/clients/${client.id}/design/files`,
      team.cookies.editor,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.body).not.toContain("/home/od");
    const { files } = response.json<DesignFileListResponse>();
    expect(files.map((file) => file.path)).toEqual([
      "reel/clip.mp4",
      "huge.png",
      "deck/page.html",
      "old.png",
    ]);
    expect(files[0]).toMatchObject({
      name: "clip.mp4",
      kind: "VIDEO",
      blocked: null,
      broughtIn: null,
    });
    expect(files[1]).toMatchObject({
      kind: "IMAGE",
      blocked: "It's larger than 25 MB, the most ENMO takes for a picture.",
    });
    expect(files[2]).toMatchObject({ kind: "FILE", blocked: null });
    expect(files[3]!.modifiedAt).not.toBeNull();
  });

  it("asks for Design to be opened first, and says when the workspace doesn't answer", async () => {
    const before = await send("GET", `/v1/clients/${client.id}/design/files`, team.cookies.editor);
    expect(before.statusCode).toBe(409);
    expect(before.json<{ error: { message: string } }>().error.message).toBe(
      "Open the Design workspace for this client first",
    );
    await openDesign();
    listFails = true;
    const down = await send("GET", `/v1/clients/${client.id}/design/files`, team.cookies.editor);
    expect(down.statusCode).toBe(503);
    expect(down.json<{ error: { message: string } }>().error.message).toBe(
      "The design workspace is not answering. Try again in a moment.",
    );
    expect(down.body).not.toContain("LIST_FAILED");
  });

  it("needs a signed-in member", async () => {
    await openDesign();
    expect((await send("GET", `/v1/clients/${client.id}/design/files`)).statusCode).toBe(401);
  });
});

describe("POST /v1/clients/:id/design/artifacts", () => {
  it("copies a picture's exact bytes into private storage as a draft", async () => {
    await openDesign();
    const bytes = await png(90, 160);
    put("poster.png", bytes);

    const draft = await broughtIn("poster.png");
    expect(draft).toMatchObject({
      clientId: client.id,
      path: "poster.png",
      name: "poster.png",
      kind: "IMAGE",
      status: "STAGED",
      mimeType: "image/png",
      bytes: bytes.length,
      digest: sha256(bytes),
      width: 90,
      height: 160,
      durationSec: null,
      asset: null,
      createdBy: { id: team.editor.id },
    });
    expect(draft.fileUrl).toBe(`/v1/design/artifacts/${draft.id}/file`);

    // Private: never in the public space, served only to a signed-in member, never cached or run.
    const row = await testDb().designArtifact.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.storageKey).toMatch(
      new RegExp(`^clients/${client.id}/design/${draft.id}-[0-9a-f]{32}\\.png$`),
    );
    expect(await t.deps.storage.statObject("private", row.storageKey!)).not.toBeNull();
    expect(await t.deps.storage.statObject("public", row.storageKey!)).toBeNull();
    const file = await getFile(draft.fileUrl!);
    expect(file.statusCode).toBe(200);
    expect(Buffer.compare(file.rawPayload, bytes)).toBe(0);
    expect(file.headers["cache-control"]).toBe("private, no-store");
    expect(file.headers["x-content-type-options"]).toBe("nosniff");
    expect(file.headers["content-security-policy"]).toContain("sandbox");
    expect(file.headers["content-disposition"]).toBeUndefined();
    const saved = await getFile(`${draft.fileUrl}?download=1`);
    expect(saved.headers["content-disposition"]).toContain('filename="poster.png"');
    expect((await getFile(draft.fileUrl!, null)).statusCode).toBe(401);

    // The file list now knows ENMO holds it, and says so when OpenDesign changes the file.
    const listed = async () =>
      (
        await send("GET", `/v1/clients/${client.id}/design/files`, team.cookies.editor)
      ).json<DesignFileListResponse>().files[0]!.broughtIn;
    expect(await listed()).toEqual({ artifactId: draft.id, status: "STAGED", changedSince: false });
    put("poster.png", await png(90, 160, 200), { mtime: Date.now() + 5_000 });
    expect(await listed()).toMatchObject({ artifactId: draft.id, changedSince: true });
  });

  it("holds one copy of one exact version, also when two people bring it in at once", async () => {
    await openDesign();
    put("poster.png", await png(90, 160));
    const [a, b] = await Promise.all([
      bringIn("poster.png"),
      bringIn("poster.png", team.cookies.manager),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201]);
    expect(a.json<DesignArtifactDto>().id).toBe(b.json<DesignArtifactDto>().id);
    const again = await bringIn("poster.png");
    expect(again.statusCode).toBe(200);
    expect(again.json<DesignArtifactDto>().id).toBe(a.json<DesignArtifactDto>().id);
    expect(await testDb().designArtifact.count({ where: { clientId: client.id } })).toBe(1);
    expect(await leftovers(client, "design")).toHaveLength(1);

    put("poster.png", await png(90, 160, 210));
    const changed = await bringIn("poster.png");
    expect(changed.statusCode).toBe(201);
    expect(changed.json<DesignArtifactDto>().id).not.toBe(a.json<DesignArtifactDto>().id);
  });

  it("brings a video in with its size and length read from the file", async () => {
    await openDesign();
    put("reel/clip.mp4", await readFile(VIDEO));
    expect(await broughtIn("reel/clip.mp4")).toMatchObject({
      kind: "VIDEO",
      mimeType: "video/mp4",
      width: 108,
      height: 192,
      durationSec: 1,
    });
  });

  it("goes by the bytes: a page named like a picture is refused and nothing is kept", async () => {
    await openDesign();
    put("poster.png", Buffer.from("<script>alert(1)</script>"));
    const response = await bringIn("poster.png");
    expect(response.statusCode).toBe(422);
    expect(response.json<{ error: { message: string } }>().error.message).toBe(
      "It isn't a picture ENMO can read. Export it as PNG, JPEG or WebP.",
    );
    expect(await testDb().designArtifact.count({ where: { clientId: client.id } })).toBe(0);
    expect(await leftovers(client, "design")).toEqual([]);
  });

  it("refuses a file too large, by its listing and while it is read", async () => {
    await openDesign();
    put("listed-large.png", Buffer.from("x"), { listedSize: 26 * 1024 * 1024 });
    put("grew.png", Buffer.alloc(26 * 1024 * 1024, 1), { listedSize: 1000 });
    for (const name of ["listed-large.png", "grew.png"]) {
      const response = await bringIn(name);
      expect(response.statusCode, name).toBe(422);
      expect(response.json<{ error: { message: string } }>().error.message).toBe(
        "It's larger than 25 MB, the most ENMO takes for a picture.",
      );
    }
    expect(await testDb().designArtifact.count({ where: { clientId: client.id } })).toBe(0);
    expect(await leftovers(client, "design")).toEqual([]);
  });

  it("keeps a page as a Design file: exact, saved, never shown, never used as an asset", async () => {
    await openDesign();
    const page = Buffer.from("<script>fetch('/v1/users')</script>");
    put("deck/page.html", page);
    const draft = await broughtIn("deck/page.html");
    expect(draft).toMatchObject({
      kind: "FILE",
      mimeType: "application/octet-stream",
      width: null,
      digest: sha256(page),
    });
    const file = await getFile(draft.fileUrl!);
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-type"]).toBe("application/octet-stream");
    expect(file.headers["content-disposition"]).toContain('filename="page.html"');
    const used = await apply(draft.id, { as: "new" });
    expect(used.statusCode).toBe(409);
    expect(used.json<{ error: { message: string } }>().error.message).toBe(
      "Only pictures and videos can be used as assets; this stays a Design file",
    );
  });

  it("refuses a file that changed between the list and the read", async () => {
    await openDesign();
    put("poster.png", await png(90, 160), { listedSize: 100 });
    const response = await bringIn("poster.png");
    expect(response.statusCode).toBe(422);
    expect(response.json<{ error: { message: string } }>().error.message).toBe(
      "The file changed while it was being brought in. Try again.",
    );
    expect(await testDb().designArtifact.count({ where: { clientId: client.id } })).toBe(0);
  });

  it("leaves nothing behind when the sweeper fails an import that was too slow", async () => {
    await openDesign();
    let release = () => {};
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    put("slow.png", await png(90, 160), { hold });
    const pending = bringIn("slow.png");
    let row = null;
    for (let tries = 0; tries < 100 && !row; tries += 1) {
      row = await testDb().designArtifact.findFirst({ where: { clientId: client.id } });
      if (!row) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!row) throw new Error("The import never started");
    expect(row.status).toBe("IMPORTING");
    const old = new Date(t.deps.clock.now().getTime() - DESIGN_IMPORT_STALE_MS - 60_000);
    await testDb()
      .$executeRaw`UPDATE "DesignArtifact" SET "updatedAt" = ${old} WHERE "id" = ${row.id}`;
    expect(await failStaleDesignImports(t.deps)).toBe(1);
    release();
    const response = await pending;
    expect(response.statusCode).toBe(409);
    expect(response.json<{ error: { message: string } }>().error.message).toBe(
      "Bringing it in took too long. Try again.",
    );
    expect(
      (await testDb().designArtifact.findUniqueOrThrow({ where: { id: row.id } })).status,
    ).toBe("FAILED");
    expect(await leftovers(client, "design")).toEqual([]);
  });

  it("only brings in a file the project lists: not the brand file, a hidden one or a made-up path", async () => {
    await openDesign();
    put(".file-versions/poster.png", await png(90, 160));
    for (const name of [
      "ENMO-BRAND.md",
      ".file-versions/poster.png",
      "../etc/passwd",
      "missing.png",
    ]) {
      expect((await bringIn(name)).statusCode, name).toBe(404);
    }
  });
});

describe("POST /v1/design/artifacts/:id/apply", () => {
  /** A planned post in approval (round 1 open) with one current 9:16 take of s1. */
  async function plannedTake() {
    const pipeline = await seedPipeline({ createdBy: team.manager, client });
    const post = pipeline.posts[0]!;
    const v1 = await createAsset({ client, campaignId: pipeline.campaign.id, postId: post.id });
    return { pipeline, post, v1 };
  }

  /** A post outside any plan, in approval with round 1 open, and one current 9:16 take of s1. */
  async function offPlanTake() {
    const { campaign } = await seedCampaign({
      createdBy: team.manager,
      client,
      status: "PRODUCING",
    });
    const post = await testDb().post.create({
      data: {
        campaignId: campaign.id,
        clientId: client.id,
        ref: "p1",
        type: "STATIC",
        platforms: ["INSTAGRAM"],
        status: "PENDING_APPROVAL",
        copy: testCopy(),
      },
    });
    const v1 = await createAsset({ client, campaignId: campaign.id, postId: post.id });
    const round = await openApprovalRound(testDb(), post);
    return { campaign, post, v1, round };
  }

  async function draftOf(width = 90, height = 160, name = "poster.png") {
    put(name, await png(width, height, Math.floor(Math.random() * 200)));
    return broughtIn(name);
  }

  async function expectRefused(
    response: Awaited<ReturnType<typeof apply>>,
    message: string,
    artifactId: string,
  ) {
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json<{ error: { message: string } }>().error.message).toContain(message);
    const row = await testDb().designArtifact.findUniqueOrThrow({ where: { id: artifactId } });
    expect(row.status).toBe("STAGED");
    expect(row.assetId).toBeNull();
    expect(await leftovers(client, "assets", artifactId)).toEqual([]);
  }

  it("makes a new picture of the client: real bytes in public storage, the draft's copy removed", async () => {
    await openDesign();
    const draft = await draftOf();
    const response = await apply(draft.id, { as: "new" });
    expect(response.statusCode, response.body).toBe(200);
    const { artifact, approval } = response.json<ApplyDesignResponse>();
    expect(approval).toBe("none");
    expect(artifact).toMatchObject({
      status: "APPLIED",
      fileUrl: null,
      appliedBy: { id: team.editor.id },
      asset: { version: 1, isCurrent: true, post: null },
    });
    const asset = await testDb().asset.findUniqueOrThrow({ where: { id: artifact.asset!.id } });
    expect(asset).toMatchObject({
      clientId: client.id,
      role: "STANDALONE",
      kind: "IMAGE",
      status: "READY",
      provider: "opendesign",
      postId: null,
      version: 1,
      isCurrent: true,
      width: 90,
      height: 160,
      createdById: team.editor.id,
    });
    expect(asset.params).toMatchObject({
      origin: "design",
      design: {
        artifactId: draft.id,
        projectId: odProjectIdFor(client.id),
        path: "poster.png",
        digest: draft.digest,
      },
    });
    const stored = await t.deps.storage.get(asset.storageKey!);
    expect(stored && sha256(stored.body)).toBe(draft.digest);
    expect(await leftovers(client, "design")).toEqual([]);
    expect((await getFile(draft.fileUrl!)).statusCode).toBe(404);
    expect(
      await testDb().auditLog.count({ where: { action: "design.applied", entityId: draft.id } }),
    ).toBe(1);

    const twice = await apply(draft.id, { as: "new" });
    expect(twice.statusCode).toBe(409);
    expect(twice.json<{ error: { message: string } }>().error.message).toContain("already in use");

    // Bringing the unchanged file in again gives a fresh draft of the same bytes, to use once more.
    const again = await bringIn("poster.png");
    expect(again.statusCode).toBe(201);
    const second = again.json<DesignArtifactDto>();
    expect(second).toMatchObject({ status: "STAGED", digest: draft.digest });
    expect(second.id).not.toBe(draft.id);
    expect((await apply(second.id, { as: "new" })).statusCode).toBe(200);
  });

  it("replaces a planned post's shot: one new current version, then the Adapter and QA", async () => {
    await openDesign();
    const { pipeline, post, v1 } = await plannedTake();
    const draft = await draftOf();
    const response = await apply(draft.id, { as: "version", assetId: v1.id });
    expect(response.statusCode, response.body).toBe(200);
    const { artifact, approval } = response.json<ApplyDesignResponse>();
    expect(approval).toBe("revision");
    expect(artifact.asset).toMatchObject({
      version: 2,
      isCurrent: true,
      post: { id: post.id, ref: "p1" },
    });

    const db = testDb();
    const lineage = await db.asset.findMany({
      where: { OR: [{ id: v1.id }, { rootAssetId: v1.id }] },
      orderBy: { version: "asc" },
    });
    expect(lineage.map((row) => [row.version, row.isCurrent, row.provider])).toEqual([
      [1, false, "mock"],
      [2, true, "opendesign"],
    ]);
    expect(lineage[1]).toMatchObject({
      parentAssetId: v1.id,
      rootAssetId: v1.id,
      shotId: "s1",
      postId: post.id,
    });
    expect(lineage[1]!.params).toMatchObject({
      origin: "design",
      shot: { shotId: "s1", aspectRatio: "9:16" },
    });

    // Round 1 covered v1: it is cancelled. The post goes back through the Adapter and QA, and QA
    // opens the next round on what the post holds then.
    expect(
      (await db.approvalRequest.findUniqueOrThrow({ where: { id: pipeline.requests[0]!.id } }))
        .status,
    ).toBe("CANCELLED");
    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "CHANGES_REQUESTED",
    );
    const chain = await db.agentTask.findMany({
      where: { postId: post.id, status: { not: "SUCCEEDED" } },
      orderBy: { createdAt: "asc" },
    });
    expect(chain.map((task) => task.action)).toEqual(["adapt", "qa"]);

    const detail = await send("GET", `/v1/assets/${v1.id}`, team.cookies.editor);
    const versions = detail.json<AssetDetailDto>().lineage.versions;
    expect(versions[1]).toMatchObject({
      provider: "opendesign",
      params: { origin: "design" },
      createdBy: { id: team.editor.id },
    });
  });

  it("reopens a post outside any plan on the exact new version", async () => {
    await openDesign();
    const { post, v1, round } = await offPlanTake();
    const draft = await draftOf();
    const response = await apply(draft.id, { as: "version", assetId: v1.id });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<ApplyDesignResponse>().approval).toBe("reopened");
    const rounds = await testDb().approvalRequest.findMany({
      where: { postId: post.id },
      orderBy: { round: "asc" },
    });
    expect(rounds.map((row) => [row.round, row.status])).toEqual([
      [1, "CANCELLED"],
      [2, "PENDING"],
    ]);
    // What the new round approves is the design's version, not the take it replaced.
    expect(rounds[1]!.contentHash).not.toBe(round.contentHash);
  });

  it("holds a post outside any plan for a re-cut when its frames came from the old take", async () => {
    await openDesign();
    const { post, v1 } = await offPlanTake();
    const variant = await testDb().postVariant.create({
      data: { postId: post.id, platform: "INSTAGRAM", format: "PORTRAIT_4_5" },
    });
    await createVariantFrame({ variant, source: v1, position: 0 });
    const draft = await draftOf();
    const response = await apply(draft.id, { as: "version", assetId: v1.id });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<ApplyDesignResponse>().approval).toBe("recut");
    expect(
      await testDb().approvalRequest.count({ where: { postId: post.id, status: "PENDING" } }),
    ).toBe(0);
    const jobs = await queuedJobs(t.deps);
    expect(
      jobs.some(
        (job) => job.name === "variant.readapt" && JSON.stringify(job.data).includes(post.id),
      ),
    ).toBe(true);
  });

  it("makes one version when two people use designs on the same shot at once", async () => {
    await openDesign();
    const { v1 } = await plannedTake();
    const first = await draftOf(90, 160, "a.png");
    const second = await draftOf(90, 160, "b.png");
    const answers = await Promise.all([
      apply(first.id, { as: "version", assetId: v1.id }),
      apply(second.id, { as: "version", assetId: v1.id }, team.cookies.manager),
    ]);
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([200, 409]);
    const lineage = await testDb().asset.findMany({
      where: { OR: [{ id: v1.id }, { rootAssetId: v1.id }] },
    });
    expect(lineage).toHaveLength(2);
    expect(lineage.filter((row) => row.isCurrent)).toHaveLength(1);
    const loser = answers[0].statusCode === 409 ? first : second;
    expect(
      (await testDb().designArtifact.findUniqueOrThrow({ where: { id: loser.id } })).status,
    ).toBe("STAGED");
    expect(await leftovers(client, "assets", loser.id)).toEqual([]);
  });

  it("uses one draft once, also when it is used twice at once", async () => {
    await openDesign();
    const draft = await draftOf();
    const answers = await Promise.all([
      apply(draft.id, { as: "new" }),
      apply(draft.id, { as: "new" }),
    ]);
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([200, 409]);
    expect(
      await testDb().asset.count({ where: { clientId: client.id, provider: "opendesign" } }),
    ).toBe(1);
  });

  it("refuses a version that is no longer current, and says why", async () => {
    await openDesign();
    const { v1 } = await plannedTake();
    await apply((await draftOf(90, 160, "a.png")).id, { as: "version", assetId: v1.id });
    const late = await draftOf(90, 160, "b.png");
    await expectRefused(
      await apply(late.id, { as: "version", assetId: v1.id }),
      "v1 isn't the current version any more. Choose again.",
      late.id,
    );
  });

  it("refuses a picture of another shape than the shot, and a video for a picture", async () => {
    await openDesign();
    const { v1 } = await plannedTake();
    const square = await draftOf(100, 100, "square.png");
    await expectRefused(
      await apply(square.id, { as: "version", assetId: v1.id }),
      "The design is 100×100; this shot is 9:16. Make it 9:16 in Design and bring it in again.",
      square.id,
    );
    put("clip.mp4", await readFile(VIDEO));
    const video = await broughtIn("clip.mp4");
    await expectRefused(
      await apply(video.id, { as: "version", assetId: v1.id }),
      "That's a picture: a video can only replace a video",
      video.id,
    );
  });

  it.each(["LIVE", "PUBLISHING"] as const)(
    "refuses a post that is out in the world (%s)",
    async (postStatus) => {
      await openDesign();
      const pipeline = await seedPipeline({ createdBy: team.manager, client, postStatus });
      const v1 = await createAsset({
        client,
        campaignId: pipeline.campaign.id,
        postId: pipeline.posts[0]!.id,
      });
      const draft = await draftOf();
      await expectRefused(
        await apply(draft.id, { as: "version", assetId: v1.id }),
        "This post's visuals can't change any more",
        draft.id,
      );
    },
  );

  it("refuses while an agent works on the post", async () => {
    await openDesign();
    const { pipeline, post, v1 } = await plannedTake();
    await testDb().agentTask.create({
      data: {
        graphId: pipeline.graph.id,
        nodeKey: "n9",
        agent: "MANAGER",
        action: "qa",
        postId: post.id,
        status: "RUNNING",
      },
    });
    const draft = await draftOf();
    await expectRefused(
      await apply(draft.id, { as: "version", assetId: v1.id }),
      "An agent is working on this post right now",
      draft.id,
    );
  });

  it("keeps clients apart: another client's picture is not found", async () => {
    await openDesign();
    const other = await createClient({ name: "Other" });
    const theirs = await createAsset({ client: other, role: "STANDALONE" });
    const draft = await draftOf();
    const response = await apply(draft.id, { as: "version", assetId: theirs.id });
    expect(response.statusCode).toBe(404);
  });

  it("gives a conversation picture its next version, but not while a change to it is being made", async () => {
    await openDesign();
    const thread = await testDb().chatThread.create({
      data: { kind: "QUICK", clientId: client.id, title: "Poster" },
    });
    const v1: Asset = await createAsset({ client, role: "STANDALONE" });
    await testDb().asset.update({ where: { id: v1.id }, data: { threadId: thread.id } });
    const draft = await draftOf(100, 100, "square.png");
    const response = await apply(draft.id, { as: "version", assetId: v1.id });
    expect(response.statusCode, response.body).toBe(200);
    const v2 = await testDb().asset.findUniqueOrThrow({
      where: { id: response.json<ApplyDesignResponse>().artifact.asset!.id },
    });
    expect(v2).toMatchObject({
      role: "STANDALONE",
      version: 2,
      isCurrent: true,
      threadId: thread.id,
      parentAssetId: v1.id,
    });

    await testDb().imageRequest.create({
      data: {
        threadId: thread.id,
        clientId: client.id,
        request: "Warmer",
        subject: "Poster",
        prompt: "Poster, warmer",
        negativePrompt: "",
        aspectRatio: "1:1",
        status: "RENDERING",
        provider: "mock",
        parentAssetId: v2.id,
        version: 3,
      },
    });
    const next = await draftOf(100, 100, "square2.png");
    await expectRefused(
      await apply(next.id, { as: "version", assetId: v2.id }),
      "A change to this picture is still being made",
      next.id,
    );
  });
});

describe("a conversation picture whose newest version came from Design", () => {
  it("answers a change with a note instead of redrawing it from words", async () => {
    await openDesign();
    const thread = await testDb().chatThread.create({
      data: { kind: "QUICK", clientId: client.id, title: "Poster", createdById: team.editor.id },
    });
    const v1 = await createAsset({ client, role: "STANDALONE" });
    await testDb().asset.update({ where: { id: v1.id }, data: { threadId: thread.id } });
    put("poster.png", await png(90, 160));
    const draft = await broughtIn("poster.png");
    expect((await apply(draft.id, { as: "version", assetId: v1.id })).statusCode).toBe(200);

    const said = await send("POST", `/v1/threads/${thread.id}/messages`, team.cookies.editor, {
      content: "make it warmer",
    });
    expect(said.statusCode, said.body).toBeLessThan(300);
    const listed = await send("GET", `/v1/threads/${thread.id}/messages`, team.cookies.editor);
    const items = listed.json<{ items: { content: string }[] }>().items;
    expect(items.at(-1)?.content).toBe(QUICK_IMAGE_DESIGN_NOTE);
    expect(await testDb().imageRequest.count({ where: { threadId: thread.id } })).toBe(0);
  });
});

describe("POST /v1/design/artifacts/:id/discard", () => {
  it("sets a draft aside, removes its copy and keeps the record; a used one stays", async () => {
    await openDesign();
    put("poster.png", await png(90, 160));
    const draft = await broughtIn("poster.png");
    const response = await send(
      "POST",
      `/v1/design/artifacts/${draft.id}/discard`,
      team.cookies.editor,
    );
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<DesignArtifactDto>()).toMatchObject({
      status: "DISCARDED",
      fileUrl: null,
    });
    expect(await leftovers(client, "design")).toEqual([]);
    expect((await getFile(draft.fileUrl!)).statusCode).toBe(404);
    const list = await send(
      "GET",
      `/v1/clients/${client.id}/design/artifacts`,
      team.cookies.editor,
    );
    expect(list.json<DesignArtifactListResponse>().items).toEqual([]);
    expect(await testDb().designArtifact.count({ where: { id: draft.id } })).toBe(1);

    put("used.png", await png(90, 160, 99));
    const used = await broughtIn("used.png");
    await apply(used.id, { as: "new" });
    const refused = await send(
      "POST",
      `/v1/design/artifacts/${used.id}/discard`,
      team.cookies.editor,
    );
    expect(refused.statusCode).toBe(409);
  });
});

describe("the sweeper", () => {
  it("fails an import that stopped part way and removes what it wrote", async () => {
    await openDesign();
    const workspace = await testDb().designWorkspace.findUniqueOrThrow({
      where: { clientId: client.id },
    });
    const make = (odPath: string) =>
      testDb().designArtifact.create({
        data: {
          workspaceId: workspace.id,
          clientId: client.id,
          odPath,
          kind: "IMAGE",
          status: "IMPORTING",
        },
      });
    const stopped = await make("stopped.png");
    const running = await make("running.png");
    const key = `clients/${client.id}/design/${stopped.id}-${"a".repeat(32)}.png`;
    const local = path.join(tmpdir(), `${stopped.id}.png`);
    await writeFile(local, await png(10, 10));
    await putFootageFile(t.deps.storage, key, local, "image/png");
    await rm(local, { force: true });
    const old = new Date(t.deps.clock.now().getTime() - DESIGN_IMPORT_STALE_MS - 60_000);
    await testDb()
      .$executeRaw`UPDATE "DesignArtifact" SET "storageKey" = ${key}, "updatedAt" = ${old} WHERE "id" = ${stopped.id}`;

    expect(await failStaleDesignImports(t.deps)).toBe(1);
    expect(
      await testDb().designArtifact.findUniqueOrThrow({ where: { id: stopped.id } }),
    ).toMatchObject({
      status: "FAILED",
      storageKey: null,
      error: "Bringing it in stopped before it finished. Bring it in again.",
    });
    expect(await t.deps.storage.statObject("private", key)).toBeNull();
    expect(
      (await testDb().designArtifact.findUniqueOrThrow({ where: { id: running.id } })).status,
    ).toBe("IMPORTING");
  });
});
