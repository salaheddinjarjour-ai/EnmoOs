import { request as httpRequest, createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Client } from "@enmo/db";
import {
  QUICK_IMAGE_MODESTY_RULE,
  type CapabilitiesResponse,
  type DesignSessionResponse,
} from "@enmo/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BRAND_FILE_NAME } from "../../src/design/brand-snapshot";
import { startDesignGateway, type DesignGatewayServer } from "../../src/design/gateway-server";
import { tickPruneProcessor } from "../../src/jobs/processors/tick-prune";
import { odProjectIdFor } from "../../src/services/design";
import { buildTestApp, TEST_ORIGIN, type TestApp } from "../helpers/app";
import { testDb } from "../helpers/db";
import { createClient } from "../helpers/factories";
import { createTeam, sender, type Team } from "../helpers/route-fixtures";

/*
 * The Design workspace (services/design.ts, design/gateway-server.ts): one OpenDesign project per
 * client, the brand written in, and a one-time hand-over into a session good for that project
 * only, no longer than the ENMO sign-in behind it. The daemon is a fake that answers the way the
 * pinned daemon answered on 2026-11-08.
 */

interface Seen {
  method: string;
  url: string;
  body: string;
}

let daemon: Server;
let daemonUrl: string;
const seen: Seen[] = [];
const projects = new Map<string, { id: string; name: string }>();
const files = new Map<string, string>();
let t: TestApp;
let gateway: DesignGatewayServer;
let gatewayUrl: string;
let team: Team;
let client: Client;
const send = sender(() => t.app);

function readAll(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

beforeAll(async () => {
  daemon = createServer((request, response) => {
    const url = request.url ?? "/";
    // A live event stream: headers and one event, then it stays open.
    if (request.method === "GET" && /^\/api\/projects\/[^/]+\/events$/.test(url)) {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write("event: ready\ndata: {}\n\n");
      return;
    }
    void readAll(request).then((body) => {
      seen.push({ method: request.method ?? "", url, body });
      const json = (status: number, value: unknown) => {
        response.writeHead(status, { "content-type": "application/json" });
        response.end(JSON.stringify(value));
      };
      const one = /^\/api\/projects\/([^/?]+)$/.exec(url);
      if (request.method === "GET" && one) {
        const project = projects.get(decodeURIComponent(one[1]!));
        if (!project) {
          return json(404, { error: { code: "PROJECT_NOT_FOUND", message: "not found" } });
        }
        return json(200, {
          project: { ...project, workspaceId: null },
          resolvedDir: "/home/od/data/projects/x",
        });
      }
      if (request.method === "POST" && url === "/api/projects") {
        const { id, name } = JSON.parse(body) as { id: string; name: string };
        projects.set(id, { id, name });
        return json(200, { project: { id, name }, conversationId: "conv-1" });
      }
      const write = /^\/api\/projects\/([^/?]+)\/files$/.exec(url);
      if (request.method === "POST" && write) {
        const { name, content } = JSON.parse(body) as { name: string; content: string };
        files.set(`${decodeURIComponent(write[1]!)}/${name}`, content);
        return json(200, { file: { name, path: name, size: content.length } });
      }
      // Express matches a trailing slash too, as the daemon does.
      if (request.method === "GET" && /^\/api\/projects\/[^/]+\/files\/?$/.test(url)) {
        return json(200, {
          files: [
            {
              name: "promo.png",
              path: "promo.png",
              localPath: "/home/od/data/projects/x/promo.png",
              type: "file",
              size: 10,
              artifactManifest: { localPath: "/home/od/data/projects/x/promo.png" },
            },
          ],
        });
      }
      if (request.method === "PUT" && url.includes("/conversations/")) {
        return json(200, {
          message: {
            id: "m1",
            producedFiles: [{ path: "a.png", localPath: "/home/od/data/a.png" }],
          },
        });
      }
      if (url.endsWith("/files/broken.png")) {
        return json(500, {
          error: { code: "FILE_READ_FAILED", message: "Error: ENOENT /home/od/data/x/broken.png" },
        });
      }
      if (/\/raw\//.test(url)) {
        response.writeHead(200, { "content-type": "text/html" });
        response.end("<script>fetch('/api/app-config',{method:'PUT'})</script>");
        return;
      }
      if (request.method === "GET" && url.startsWith("/projects/")) {
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end("<!doctype html><title>workspace</title>");
        return;
      }
      return json(200, { ok: true, url });
    });
  });
  await new Promise<void>((resolve) => daemon.listen(0, "127.0.0.1", () => resolve()));
  daemonUrl = `http://127.0.0.1:${(daemon.address() as AddressInfo).port}`;

  t = await buildTestApp({ env: { OPEN_DESIGN_URL: daemonUrl }, fetch: globalThis.fetch });
  gateway = await startDesignGateway(t.deps, { port: 0, host: "127.0.0.1" });
  gatewayUrl = `http://127.0.0.1:${gateway.port}`;
});

afterAll(async () => {
  await gateway.close();
  await t.close();
  daemon.closeAllConnections();
  await new Promise<void>((resolve) => daemon.close(() => resolve()));
});

beforeEach(async () => {
  seen.length = 0;
  team = await createTeam();
  client = await createClient({ name: "Layla Bakery", brandVoice: "Warm and plain." });
});

async function open(cookie = team.cookies.editor, clientId = client.id) {
  return send("POST", `/v1/clients/${clientId}/design/session`, cookie);
}

async function opened(cookie = team.cookies.editor, clientId = client.id) {
  const response = await open(cookie, clientId);
  expect(response.statusCode).toBe(201);
  return response.json<DesignSessionResponse>();
}

/** The hand-over, at the gateway: the path and query of the link the frame opens. */
function enter(session: DesignSessionResponse) {
  const link = new URL(session.enterUrl);
  return fetch(`${gatewayUrl}${link.pathname}${link.search}`, { redirect: "manual" });
}

/** The `name=value` of the cookie the hand-over sets. */
async function cookieFrom(session: DesignSessionResponse): Promise<string> {
  const response = await enter(session);
  expect(response.status).toBe(302);
  return (response.headers.get("set-cookie") ?? "").split(";")[0]!;
}

function viaGateway(path: string, cookie?: string, init: RequestInit = {}) {
  return fetch(`${gatewayUrl}${path}`, {
    ...init,
    headers: { ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string>) },
  });
}

const filesOf = (clientId: string) => `/api/projects/${odProjectIdFor(clientId)}/files`;

describe("POST /v1/clients/:id/design/session", () => {
  it("creates the client's project once and writes its brand on every opening", async () => {
    const first = await opened();
    const projectId = odProjectIdFor(client.id);
    expect(first.workspace).toMatchObject({
      clientId: client.id,
      projectId,
      projectName: "Layla Bakery",
    });
    const creates = () =>
      seen.filter((call) => call.method === "POST" && call.url === "/api/projects");
    const brandWrites = () =>
      seen.filter(
        (call) => call.method === "POST" && call.url === `/api/projects/${projectId}/files`,
      );
    expect(creates()).toHaveLength(1);
    const brand = files.get(`${projectId}/${BRAND_FILE_NAME}`) ?? "";
    expect(brand).toContain("# Layla Bakery: brand, from ENMO");
    expect(brand).toContain("Warm and plain.");
    expect(brand).toContain(QUICK_IMAGE_MODESTY_RULE);

    // The same profile: no second project, but the brand file is written again, so whatever was
    // done to it in the workspace is undone; the time it changed stays the time it changed.
    seen.length = 0;
    files.set(`${projectId}/${BRAND_FILE_NAME}`, "tampered");
    const again = await opened(team.cookies.manager);
    expect(again.workspace.brandSyncedAt).toBe(first.workspace.brandSyncedAt);
    expect(creates()).toHaveLength(0);
    expect(brandWrites()).toHaveLength(1);
    expect(files.get(`${projectId}/${BRAND_FILE_NAME}`)).toContain(QUICK_IMAGE_MODESTY_RULE);

    // A changed profile is written into the same project, and its time moves.
    await testDb().client.update({
      where: { id: client.id },
      data: { brandVoice: "Bold and short." },
    });
    t.clock.advance(60_000);
    const changed = await opened();
    expect(changed.workspace.projectId).toBe(projectId);
    expect(changed.workspace.brandSyncedAt > first.workspace.brandSyncedAt).toBe(true);
    expect(files.get(`${projectId}/${BRAND_FILE_NAME}`)).toContain("Bold and short.");
    expect(creates()).toHaveLength(0);
    expect(await testDb().designWorkspace.count({ where: { clientId: client.id } })).toBe(1);
  });

  it("finds a project that already exists on the daemon instead of making another", async () => {
    projects.set(odProjectIdFor(client.id), { id: odProjectIdFor(client.id), name: "Earlier" });
    await opened();
    expect(
      seen.filter((call) => call.method === "POST" && call.url === "/api/projects"),
    ).toHaveLength(0);
  });

  it("refuses a client in setup or archived", async () => {
    await testDb().client.update({ where: { id: client.id }, data: { inSetup: true } });
    expect((await open()).statusCode).toBe(409);
    await testDb().client.update({
      where: { id: client.id },
      data: { inSetup: false, archivedAt: new Date() },
    });
    expect((await open()).statusCode).toBe(404);
    expect((await open(team.cookies.editor, "nope")).statusCode).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("says so in plain words when the daemon doesn't answer", async () => {
    const down = await buildTestApp({
      env: { OPEN_DESIGN_URL: "http://127.0.0.1:1" },
      fetch: globalThis.fetch,
    });
    try {
      const response = await down.app.inject({
        method: "POST",
        url: `/v1/clients/${client.id}/design/session`,
        headers: { origin: TEST_ORIGIN, cookie: team.cookies.editor },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json<{ error: { message: string } }>().error.message).toContain(
        "not answering",
      );
      expect(await testDb().designWorkspace.count({ where: { clientId: client.id } })).toBe(0);
    } finally {
      await down.close();
    }
  });

  it("is reported by GET /v1/capabilities with the origin to frame", async () => {
    const response = await send("GET", "/v1/capabilities", team.cookies.editor);
    expect(response.json<CapabilitiesResponse>().design).toEqual({
      available: true,
      origin: "http://localhost:4100",
    });
  });
});

describe("the hand-over at the gateway", () => {
  it("works once, inside its window, and stores neither the token nor the cookie in clear", async () => {
    const session = await opened();
    const response = await enter(session);
    expect(response.status).toBe(302);
    const projectId = odProjectIdFor(client.id);
    expect(response.headers.get("location")).toBe(`/projects/${projectId}`);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(
      new RegExp(`^od_s_${projectId}=[A-Za-z0-9_-]{43}; Path=/; HttpOnly; SameSite=Strict$`),
    );

    // Spent: the same link a second time is refused.
    expect((await enter(session)).status).toBe(401);
    // A link used after its minute is refused.
    const late = await opened();
    t.clock.advance(61_000);
    expect((await enter(late)).status).toBe(401);
    // A link that was never issued is refused.
    expect(
      (await viaGateway(`/__enmo/enter?t=${"a".repeat(43)}`, undefined, { redirect: "manual" }))
        .status,
    ).toBe(401);

    const token = new URL(session.enterUrl).searchParams.get("t") ?? "";
    const secret = setCookie.split(";")[0]!.split("=")[1] ?? "";
    const rows = JSON.stringify(
      await testDb().designSession.findMany({ where: { userId: team.editor.id } }),
    );
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(rows).not.toContain(token);
    expect(rows).not.toContain(secret);
  });

  it("opens this client's project and nothing of another's", async () => {
    const other = await createClient({ name: "Other client" });
    await opened(team.cookies.editor, other.id);
    const cookie = await cookieFrom(await opened());

    expect((await viaGateway(filesOf(client.id))).status).toBe(401);
    seen.length = 0;
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(200);
    expect(seen.map((call) => call.url)).toContain(filesOf(client.id));
    seen.length = 0;
    expect((await viaGateway(filesOf(other.id), cookie)).status).toBe(403);
    expect(seen).toHaveLength(0);
    // A cookie of any other shape opens nothing.
    expect(
      (await viaGateway(filesOf(client.id), `od_s_${odProjectIdFor(client.id)}=x`)).status,
    ).toBe(401);

    // The workspace may be framed by ENMO's web app and by itself, nobody else.
    const page = await viaGateway(`/projects/${odProjectIdFor(client.id)}`, cookie);
    expect(page.status).toBe(200);
    const policy = page.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("frame-ancestors 'self'");
    expect(policy).toContain(TEST_ORIGIN);
  });

  it("keeps two clients open side by side in one browser, for one person", async () => {
    const other = await createClient({ name: "Other client" });
    const mine = await cookieFrom(await opened());
    const second = await cookieFrom(await opened(team.cookies.editor, other.id));
    const both = `${mine}; ${second}`;
    expect((await viaGateway(filesOf(client.id), both)).status).toBe(200);
    expect((await viaGateway(filesOf(other.id), both)).status).toBe(200);

    // A browser that carries another person's older cookie works as the person who came last.
    t.clock.advance(1_000);
    const later = await cookieFrom(await opened(team.cookies.manager, other.id));
    const shared = `${mine}; ${later}`;
    expect((await viaGateway(filesOf(other.id), shared)).status).toBe(200);
    expect((await viaGateway(filesOf(client.id), shared)).status).toBe(403);
  });

  it("leaves the workspace's shared settings to someone who is an admin now", async () => {
    const editor = await cookieFrom(await opened(team.cookies.editor));
    const manager = await cookieFrom(await opened(team.cookies.manager));
    const admin = await cookieFrom(await opened(team.cookies.admin));
    const change = (cookie: string) =>
      viaGateway("/api/app-config", cookie, {
        method: "PUT",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: "{}",
      });
    expect((await change(editor)).status).toBe(403);
    expect((await change(manager)).status).toBe(403);
    expect((await change(admin)).status).toBe(200);

    // Demoted: once the cached answer runs out, the admin's open workspace can't change them.
    await testDb().user.update({ where: { id: team.admin.id }, data: { role: "MANAGER" } });
    t.clock.advance(15_001);
    expect((await change(admin)).status).toBe(403);
  });

  it("refuses a change sent by another page", async () => {
    const cookie = await cookieFrom(await opened());
    const write = (headers: Record<string, string>) =>
      viaGateway(`${filesOf(client.id)}/notes.txt`, cookie, { method: "PUT", headers, body: "x" });
    expect((await write({ "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await write({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await write({ origin: "http://localhost:3000" })).status).toBe(403);
    expect((await write({ "sec-fetch-site": "same-origin" })).status).toBe(200);
    // Reading is fine from anywhere the cookie goes (SameSite=Strict keeps that to this site).
    expect(
      (await viaGateway(filesOf(client.id), cookie, { headers: { "sec-fetch-site": "same-site" } }))
        .status,
    ).toBe(200);
  });

  it("serves a project's files sandboxed, so an uploaded page can't act for the viewer", async () => {
    const cookie = await cookieFrom(await opened());
    const page = await viaGateway(
      `/api/projects/${odProjectIdFor(client.id)}/raw/promo.html`,
      cookie,
    );
    expect(page.status).toBe(200);
    const policy = page.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("sandbox allow-scripts");
    expect(policy).not.toContain("allow-same-origin");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("keeps the daemon's folders and error text out of the browser", async () => {
    projects.set(odProjectIdFor(client.id), { id: odProjectIdFor(client.id), name: "Layla" });
    const cookie = await cookieFrom(await opened());
    const project = await viaGateway(`/api/projects/${odProjectIdFor(client.id)}`, cookie);
    expect(project.status).toBe(200);
    const listed = await viaGateway(filesOf(client.id), cookie);
    expect(listed.status).toBe(200);
    const listing = await listed.text();
    expect(listing).toContain("promo.png");
    expect(listing).not.toContain("/home/od");
    // However the list is spelled, and whatever the method of a JSON answer.
    const slashed = await viaGateway(`${filesOf(client.id)}/`, cookie);
    expect(slashed.status).toBe(200);
    const slashedText = await slashed.text();
    expect(slashedText).toContain("promo.png");
    expect(slashedText).not.toContain("/home/od");
    const edited = await viaGateway(
      `/api/projects/${odProjectIdFor(client.id)}/conversations/c1/messages/m1`,
      cookie,
      {
        method: "PUT",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: JSON.stringify({ content: "hi" }),
      },
    );
    expect(edited.status).toBe(200);
    const editedText = await edited.text();
    expect(editedText).toContain("a.png");
    expect(editedText).not.toContain("/home/od");
    const body = (await project.json()) as { project: { id: string }; resolvedDir: unknown };
    expect(body.project.id).toBe(odProjectIdFor(client.id));
    expect(body.resolvedDir).toBeNull();

    const broken = await viaGateway(`${filesOf(client.id)}/broken.png`, cookie);
    expect(broken.status).toBe(500);
    const text = await broken.text();
    expect(text).not.toContain("/home/od");
    expect(JSON.parse(text)).toEqual({
      error: { code: "FILE_READ_FAILED", message: "The design workspace couldn't do that." },
    });
  });

  it("refuses changes to the brand file, which only ENMO writes", async () => {
    const cookie = await cookieFrom(await opened());
    seen.length = 0;
    const brand = `${filesOf(client.id)}/${BRAND_FILE_NAME}`;
    for (const method of ["DELETE", "PUT", "PATCH", "POST"]) {
      const response = await viaGateway(brand, cookie, {
        method,
        headers: { "sec-fetch-site": "same-origin" },
        body: method === "DELETE" ? undefined : "x",
      });
      expect(response.status, method).toBe(403);
    }
    expect(
      (
        await viaGateway(brand.replace("ENMO-BRAND.md", "enmo-brand.MD"), cookie, {
          method: "DELETE",
        })
      ).status,
    ).toBe(403);
    expect(seen).toHaveLength(0);
    // Reading it is fine.
    expect((await viaGateway(brand, cookie)).status).toBe(200);
  });
});

describe("how a session ends", () => {
  it("ends with leaving, and leaving takes a POST from the workspace itself", async () => {
    const cookie = await cookieFrom(await opened());
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(200);
    expect((await viaGateway("/__enmo/leave", cookie)).status).toBe(405);
    expect(
      (
        await viaGateway("/__enmo/leave", cookie, {
          method: "POST",
          headers: { "sec-fetch-site": "same-site" },
        })
      ).status,
    ).toBe(403);
    const left = await viaGateway("/__enmo/leave", cookie, {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(left.status).toBe(204);
    expect(left.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(401);
  });

  it("ends with the ENMO sign-in it came from, and with a deactivated account", async () => {
    const cookie = await cookieFrom(await opened());
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(200);
    expect((await send("POST", "/v1/auth/logout", team.cookies.editor)).statusCode).toBeLessThan(
      300,
    );
    t.clock.advance(15_001);
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(401);

    const manager = await cookieFrom(await opened(team.cookies.manager));
    expect((await viaGateway(filesOf(client.id), manager)).status).toBe(200);
    await testDb().user.update({ where: { id: team.manager.id }, data: { isActive: false } });
    t.clock.advance(15_001);
    expect((await viaGateway(filesOf(client.id), manager)).status).toBe(401);
  });

  it("ends at its twelve hours, and with the client's archiving, for good", async () => {
    const idle = await cookieFrom(await opened());
    t.clock.advance(12 * 60 * 60_000 + 1);
    expect((await viaGateway(filesOf(client.id), idle)).status).toBe(401);

    const cookie = await cookieFrom(await opened());
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(200);
    const archived = await send("POST", `/v1/clients/${client.id}/archive`, team.cookies.admin);
    expect(archived.statusCode).toBe(200);
    t.clock.advance(15_001);
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(401);
    // Brought back, the client doesn't bring old sessions back with it.
    await testDb().client.update({ where: { id: client.id }, data: { archivedAt: null } });
    t.clock.advance(15_001);
    expect((await viaGateway(filesOf(client.id), cookie)).status).toBe(401);
  });

  it("cuts a live event stream once its session has ended", async () => {
    const cookie = await cookieFrom(await opened());
    const events = `/api/projects/${odProjectIdFor(client.id)}/events`;
    const closed = new Promise<string>((resolve, reject) => {
      const req = httpRequest(`${gatewayUrl}${events}`, { headers: { cookie } }, (response) => {
        let got = "";
        response.on("data", (chunk: Buffer) => {
          got += chunk.toString("utf8");
        });
        response.on("close", () => resolve(got));
        response.on("error", () => resolve(got));
      });
      req.on("error", reject);
      req.end();
    });
    // The stream is open and has said its first event.
    await new Promise((resolve) => setTimeout(resolve, 200));
    await testDb().designSession.updateMany({
      where: { userId: team.editor.id },
      data: { revokedAt: new Date() },
    });
    await gateway.recheck();
    expect(await closed).toContain("event: ready");
  });

  it("is pruned once it is over", async () => {
    const ended = await opened();
    await cookieFrom(ended);
    await opened(); // never entered
    const live = await opened();
    await cookieFrom(live);
    await testDb().designSession.updateMany({
      where: { userId: team.editor.id, enteredAt: { not: null } },
      data: { revokedAt: new Date() },
    });
    const keep = await opened();
    t.clock.advance(61_000);
    await cookieFrom(await opened());
    void keep;
    await tickPruneProcessor({} as never, t.deps);
    const left = await testDb().designSession.findMany({ where: { userId: team.editor.id } });
    // Only the one entered after the others were revoked is left.
    expect(left).toHaveLength(1);
    expect(left[0]?.enteredAt).not.toBeNull();
    expect(left[0]?.revokedAt).toBeNull();
  });
});
