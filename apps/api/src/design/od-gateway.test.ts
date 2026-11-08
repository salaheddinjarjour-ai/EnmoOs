import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDesignGateway, type DesignScope, type GatewayDecisionLog } from "./od-gateway";

/*
 * The gateway against a fake OpenDesign daemon: a real HTTP server that records what reached it.
 * The test "session" is a header the fake authorize reads; the real one is an ENMO session.
 */

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: string;
}

let daemon: Server;
let gateway: Server;
let gatewayUrl: string;
let daemonHost: string;
const seen: Seen[] = [];
const decisions: GatewayDecisionLog[] = [];
/** What the fake daemon does with the next request for a path. */
const routes = new Map<string, (request: IncomingMessage, response: ServerResponse) => void>();
/** Lets a test hold the daemon's second SSE event back until it has read the first. */
let releaseSecondEvent: () => void = () => {};

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port));
  });
}

function readAll(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

beforeAll(async () => {
  daemon = createServer((request, response) => {
    void readAll(request).then((body) => {
      seen.push({
        method: request.method ?? "",
        url: request.url ?? "",
        headers: request.headers,
        body,
      });
      const path = (request.url ?? "").split("?")[0] ?? "";
      const route = routes.get(path);
      if (route) {
        route(request, response);
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true, path }));
    });
  });
  const daemonPort = await listen(daemon);
  daemonHost = `127.0.0.1:${daemonPort}`;

  const { handle } = createDesignGateway({
    upstream: new URL(`http://${daemonHost}`),
    frameAncestors: ["http://localhost:3000"],
    maxInspectedBody: 4_096,
    onDecision: (entry) => decisions.push(entry),
    authorize: (request) => {
      const raw = request.headers["x-test-scope"];
      if (typeof raw !== "string") return Promise.resolve(null);
      const parsed = JSON.parse(raw) as { projects: string[]; admin?: boolean };
      const scope: DesignScope = {
        userId: "u1",
        projectIds: new Set(parsed.projects),
        admin: parsed.admin === true,
      };
      return Promise.resolve(scope);
    },
  });
  gateway = createServer(handle);
  gatewayUrl = `http://127.0.0.1:${await listen(gateway)}`;
});

afterAll(async () => {
  await Promise.all(
    [gateway, daemon].map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});

beforeEach(() => {
  seen.length = 0;
  decisions.length = 0;
  routes.clear();
});

const scopeHeader = (projects: string[], admin = false) => ({
  "x-test-scope": JSON.stringify({ projects, admin }),
});

function call(path: string, init: RequestInit & { scope?: string[]; admin?: boolean } = {}) {
  const { scope, admin, headers, ...rest } = init;
  return fetch(`${gatewayUrl}${path}`, {
    ...rest,
    headers: { ...(scope ? scopeHeader(scope, admin) : {}), ...(headers as object) },
  });
}

describe("who gets in", () => {
  it("answers 401 without an ENMO session and never reaches the daemon", async () => {
    const response = await call("/api/projects/p1/files");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBeNull();
    expect(await response.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
    expect(seen).toEqual([]);
    expect(decisions).toEqual([
      expect.objectContaining({ decision: "unauthenticated", status: 401, userId: null }),
    ]);
  });

  it("even the page itself needs the session", async () => {
    expect((await call("/")).status).toBe(401);
    expect((await call("/_next/static/app.js")).status).toBe(401);
    expect(seen).toEqual([]);
  });
});

describe("what the daemon sees", () => {
  it("gets a plain loopback request: none of the browser's identity or claims", async () => {
    const response = await call("/api/projects/p1/files?since=5", {
      scope: ["p1"],
      headers: {
        cookie: "enmo_session=secret; other=1",
        origin: "http://localhost:3000",
        referer: "http://localhost:3000/lab/design",
        authorization: "Bearer stolen",
        "x-forwarded-for": "203.0.113.9",
        "x-od-workspace-id": "someone-else",
        "sec-fetch-site": "cross-site",
        accept: "application/json",
      },
    });
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
    const request = seen[0]!;
    expect(request.url).toBe("/api/projects/p1/files?since=5");
    expect(request.headers.host).toBe(daemonHost);
    expect(request.headers.accept).toBe("application/json");
    for (const name of [
      "cookie",
      "origin",
      "referer",
      "authorization",
      "x-forwarded-for",
      "x-od-workspace-id",
      "sec-fetch-site",
      "x-test-scope",
    ]) {
      if (name === "x-test-scope") continue; // the test's own stand-in for a session
      expect(request.headers[name], name).toBeUndefined();
    }
  });
});

describe("what the browser gets back", () => {
  it("may frame pages from ENMO only, and receives no cookie or sign-in challenge from the daemon", async () => {
    routes.set("/", (_request, response) => {
      response.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "set-cookie": "od=1",
        "www-authenticate": 'Basic realm="od"',
        "x-frame-options": "DENY",
      });
      response.end("<!doctype html><title>OpenDesign</title>");
    });
    const response = await call("/", { scope: ["p1"] });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("OpenDesign");
    expect(response.headers.get("content-security-policy")).toBe(
      "frame-ancestors 'self' http://localhost:3000",
    );
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("www-authenticate")).toBeNull();
    expect(response.headers.get("x-frame-options")).toBeNull();
  });

  it("keeps a page's own policy beside the framing rule", async () => {
    routes.set("/api/projects/p1/preview/s/index.html", (_request, response) => {
      response.writeHead(200, {
        "content-type": "text/html",
        "content-security-policy": "sandbox allow-scripts; default-src 'self'",
      });
      response.end("<p>preview</p>");
    });
    const response = await call("/api/projects/p1/preview/s/index.html", { scope: ["p1"] });
    const policy = response.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("sandbox allow-scripts");
    expect(policy).toContain("frame-ancestors 'self' http://localhost:3000");
  });

  it("does not add a framing rule to things that are not pages", async () => {
    const response = await call("/api/projects/p1/conversations", { scope: ["p1"] });
    expect(response.headers.get("content-security-policy")).toBeNull();
  });

  it("serves a project's files sandboxed, in an origin of their own", async () => {
    for (const path of ["/api/projects/p1/files", "/api/projects/p1/raw/promo.html"]) {
      const response = await call(path, { scope: ["p1"] });
      const policy = response.headers.get("content-security-policy") ?? "";
      expect(policy, path).toContain("sandbox allow-scripts");
      expect(policy, path).not.toContain("allow-same-origin");
      expect(policy, path).not.toContain("frame-ancestors");
      expect(response.headers.get("x-content-type-options"), path).toBe("nosniff");
    }
  });
});

describe("one client's project", () => {
  it("opens for the browser it was opened for and is shut to any other", async () => {
    expect((await call("/api/projects/p1/files", { scope: ["p1"] })).status).toBe(200);
    const other = await call("/api/projects/p2/files", { scope: ["p1"] });
    expect(other.status).toBe(403);
    expect(await other.json()).toMatchObject({ error: { code: "ENMO_POLICY" } });
    expect(seen.map((request) => request.url)).toEqual(["/api/projects/p1/files"]);
    expect(decisions.at(-1)).toMatchObject({ decision: "out-of-scope", projectId: "p2" });
  });

  it("lists only the caller's projects", async () => {
    routes.set("/api/projects", (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          projects: [
            { id: "p1", name: "Mine" },
            { id: "p2", name: "Theirs" },
          ],
        }),
      );
    });
    const response = await call("/api/projects", { scope: ["p1"] });
    expect(await response.json()).toEqual({ projects: [{ id: "p1", name: "Mine" }] });
    expect(seen[0]?.headers["accept-encoding"]).toBe("identity");
  });

  it("never creates or deletes a project from the browser", async () => {
    expect(
      (await call("/api/projects", { method: "POST", scope: ["p1"], body: "{}" })).status,
    ).toBe(403);
    expect((await call("/api/projects/p1", { method: "DELETE", scope: ["p1"] })).status).toBe(403);
    expect(seen).toEqual([]);
  });

  it("passes a project update on without the fields that grant host folders", async () => {
    const response = await call("/api/projects/p1", {
      method: "PATCH",
      scope: ["p1"],
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "New name", metadata: { linkedDirs: ["/home"], note: "x" } }),
    });
    expect(response.status).toBe(200);
    expect(JSON.parse(seen[0]!.body)).toEqual({ name: "New name", metadata: { note: "x" } });
    expect(Number(seen[0]!.headers["content-length"])).toBe(Buffer.byteLength(seen[0]!.body));
  });

  it("refuses a terminal, a deploy and media generation even on the caller's own project", async () => {
    for (const part of ["terminals", "deploy", "media/generate"]) {
      const response = await call(`/api/projects/p1/${part}`, {
        method: "POST",
        scope: ["p1"],
        body: "{}",
      });
      expect(response.status, part).toBe(403);
    }
    expect(seen).toEqual([]);
  });

  it("streams a large upload through without reading it", async () => {
    const big = Buffer.alloc(3 * 1024 * 1024, 7);
    const response = await call("/api/projects/p1/upload", {
      method: "POST",
      scope: ["p1"],
      headers: { "content-type": "application/octet-stream" },
      body: big,
    });
    expect(response.status).toBe(200);
    expect(seen[0]!.body.length).toBe(big.length);
  });
});

describe("runs", () => {
  it("starts a run only for a project in scope, and passes the body on untouched", async () => {
    const body = JSON.stringify({ agentId: "a", message: "hello  there", projectId: "p1" });
    const ok = await call("/api/runs", {
      method: "POST",
      scope: ["p1"],
      headers: { "content-type": "application/json" },
      body,
    });
    expect(ok.status).toBe(200);
    expect(seen[0]!.body).toBe(body);

    const refused = await call("/api/chat", {
      method: "POST",
      scope: ["p1"],
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ agentId: "a", message: "x", projectId: "p2" }),
    });
    expect(refused.status).toBe(403);
    expect(seen).toHaveLength(1);
  });

  it("refuses a run start that names no project or is not JSON", async () => {
    for (const body of ['{"message":"x"}', "not json", "[]"]) {
      const response = await call("/api/runs", { method: "POST", scope: ["p1"], body });
      expect(response.status).toBe(403);
    }
    expect(seen).toEqual([]);
  });

  it("refuses to read a body larger than it is willing to check", async () => {
    const response = await call("/api/runs", {
      method: "POST",
      scope: ["p1"],
      body: JSON.stringify({ projectId: "p1", message: "x".repeat(10_000) }),
    }).catch((error: unknown) => error);
    // The gateway may close the connection before the client finished sending.
    if (response instanceof Response) expect(response.status).toBe(413);
    expect(seen).toEqual([]);
  });

  it("ties a run's routes to the run's project, asking the daemon once", async () => {
    routes.set("/api/runs/r1", (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: "r1", projectId: "p1" }));
    });
    routes.set("/api/runs/r9", (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: "r9", projectId: "p2" }));
    });

    expect((await call("/api/runs/r1/cancel", { method: "POST", scope: ["p1"] })).status).toBe(200);
    expect((await call("/api/runs/r1/result-package", { scope: ["p1"] })).status).toBe(200);
    expect(seen.map((request) => `${request.method} ${request.url}`)).toEqual([
      "GET /api/runs/r1",
      "POST /api/runs/r1/cancel",
      "GET /api/runs/r1/result-package",
    ]);

    seen.length = 0;
    const other = await call("/api/runs/r9/events", { scope: ["p1"] });
    expect(other.status).toBe(403);
    expect(seen.map((request) => request.url)).toEqual(["/api/runs/r9"]);
  });

  it("refuses a run the daemon does not know", async () => {
    routes.set("/api/runs/ghost", (_request, response) => {
      response.writeHead(404, { "content-type": "application/json" });
      response.end("{}");
    });
    expect((await call("/api/runs/ghost/events", { scope: ["p1"] })).status).toBe(403);
  });

  it("lists runs for one project in scope, never all of them", async () => {
    expect((await call("/api/runs?projectId=p1", { scope: ["p1"] })).status).toBe(200);
    expect((await call("/api/runs?projectId=p2", { scope: ["p1"] })).status).toBe(403);
    expect((await call("/api/runs", { scope: ["p1"] })).status).toBe(403);
    expect(seen.map((request) => request.url)).toEqual(["/api/runs?projectId=p1"]);
  });

  it("lists live artifacts for one project in scope", async () => {
    expect((await call("/api/live-artifacts?projectId=p1", { scope: ["p1"] })).status).toBe(200);
    expect((await call("/api/live-artifacts?projectId=p2", { scope: ["p1"] })).status).toBe(403);
    expect((await call("/api/live-artifacts", { scope: ["p1"] })).status).toBe(403);
  });

  it("delivers server-sent events as they are sent, not when the run ends", async () => {
    routes.set("/api/runs/r1", (_request, response) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: "r1", projectId: "p1" }));
    });
    routes.set("/api/runs/r1/events", (_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      response.write("event: start\ndata: {}\n\n");
      releaseSecondEvent = () => {
        response.write("event: end\ndata: {}\n\n");
        response.end();
      };
    });
    const response = await call("/api/runs/r1/events", { scope: ["p1"] });
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(first).toContain("event: start");
    expect(first).not.toContain("event: end");
    releaseSecondEvent();
    let rest = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      rest += new TextDecoder().decode(value);
    }
    expect(rest).toContain("event: end");
  });
});

describe("workspace settings", () => {
  it("are for an ENMO admin only", async () => {
    const member = await call("/api/app-config", { method: "PUT", scope: ["p1"], body: "{}" });
    expect(member.status).toBe(403);
    expect(seen).toEqual([]);
    const admin = await call("/api/app-config", {
      method: "PUT",
      scope: ["p1"],
      admin: true,
      body: "{}",
    });
    expect(admin.status).toBe(200);
  });

  it("stay shut to an admin too where they reach the host machine", async () => {
    const response = await call("/api/daemon/shutdown", {
      method: "POST",
      scope: ["p1"],
      admin: true,
    });
    expect(response.status).toBe(403);
    expect(seen).toEqual([]);
  });
});

describe("telemetry", () => {
  it("is answered by the gateway as switched off, without asking the daemon", async () => {
    const config = await call("/api/analytics/config", { scope: ["p1"] });
    expect(config.status).toBe(200);
    expect(await config.json()).toEqual({
      enabled: false,
      env: "production",
      key: null,
      host: null,
    });
    const event = await call("/api/observability/event", {
      method: "POST",
      scope: ["p1"],
      body: JSON.stringify({ name: "x" }),
    });
    expect(event.status).toBe(204);
    expect(seen).toEqual([]);
  });
});

describe("when the daemon is not there", () => {
  it("says so with a 502 instead of hanging", async () => {
    const { handle } = createDesignGateway({
      upstream: new URL("http://127.0.0.1:9"),
      frameAncestors: [],
      authorize: () => Promise.resolve({ userId: "u1", projectIds: new Set(["p1"]), admin: false }),
    });
    const lonely = createServer(handle);
    const port = await listen(lonely);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/projects/p1/files`);
      expect(response.status).toBe(502);
      expect(await response.json()).toMatchObject({ error: { code: "UPSTREAM_ERROR" } });
    } finally {
      await new Promise<void>((resolve) => lonely.close(() => resolve()));
    }
  });
});
