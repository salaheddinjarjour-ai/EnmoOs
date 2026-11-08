import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

/*
 * A stand-in for the OpenDesign daemon, for the browser tests of EnmoLab's Design view. It answers
 * the calls ENMO's API makes the way the pinned daemon answered them (apps/api/test/integration/
 * design.test.ts has the same fake), and serves a small page at /projects/<id> that says, in so
 * many words, that it is a fake, so a screenshot of it can't pass for the real workspace. It keeps
 * what it was asked and what it was given, and can be stopped and started again on its port, to
 * stand for a workspace that went down and came back.
 */

export interface FakeDesignCall {
  method: string;
  url: string;
  body: string;
}

/** The project id the API gives a client on the daemon (services/design.ts, odProjectIdFor). */
export function designProjectIdFor(clientId: string): string {
  return `enmo-${clientId.replace(/[^A-Za-z0-9._-]/g, "-")}`;
}

/** The heading of the fake workspace page for a project. */
export function fakeWorkspaceHeading(projectId: string): string {
  return `Fake design workspace for ${projectId}`;
}

function readAll(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function page(projectId: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fake design workspace</title>
<style>
  body { margin: 0; padding: 28px 24px; font: 15px/1.5 system-ui, sans-serif; background: #f4f6f3; color: #1c211d; }
  .tag { display: inline-block; margin: 0 0 12px; padding: 2px 10px; border-radius: 999px; background: #fff1c2; color: #6b4e00; font-size: 12px; font-weight: 600; }
  h1 { margin: 0 0 8px; font-size: 22px; line-height: 1.25; overflow-wrap: anywhere; }
  p { margin: 0 0 8px; max-width: 40rem; color: #4d564f; }
  code { overflow-wrap: anywhere; }
</style>
</head>
<body>
<p class="tag">Test stand-in</p>
<h1>${escapeHtml(fakeWorkspaceHeading(projectId))}</h1>
<p>This page stands in for OpenDesign in ENMO's browser tests. Nothing here is real, and nothing can be made here.</p>
<p>Project: <code>${escapeHtml(projectId)}</code></p>
</body>
</html>
`;
}

export class FakeDesignDaemon {
  readonly calls: FakeDesignCall[] = [];
  readonly projects = new Map<string, { id: string; name: string }>();
  /** `<projectId>/<file name>` → what was written there. */
  readonly files = new Map<string, string>();
  #server: Server | null = null;

  constructor(readonly port: number) {}

  get running(): boolean {
    return this.#server !== null;
  }

  async start(): Promise<void> {
    if (this.#server) return;
    const server = createServer((request, response) => {
      void this.#answer(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(500);
        response.end();
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.port, "127.0.0.1", () => resolve());
    });
    this.#server = server;
  }

  /** Stops answering at once: open connections are dropped, as when the daemon goes down. */
  async stop(): Promise<void> {
    const server = this.#server;
    if (!server) return;
    this.#server = null;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  async #answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readAll(request);
    const method = request.method ?? "GET";
    const url = request.url ?? "/";
    this.calls.push({ method, url, body });
    const json = (status: number, value: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(value));
    };

    const one = /^\/api\/projects\/([^/?]+)$/.exec(url);
    if (method === "GET" && one) {
      const project = this.projects.get(decodeURIComponent(one[1]!));
      if (!project)
        return json(404, { error: { code: "PROJECT_NOT_FOUND", message: "not found" } });
      return json(200, { project: { id: project.id, name: project.name } });
    }
    if (method === "POST" && url === "/api/projects") {
      const { id, name } = JSON.parse(body) as { id: string; name: string };
      this.projects.set(id, { id, name });
      return json(200, { project: { id, name }, conversationId: "c1" });
    }
    const write = /^\/api\/projects\/([^/?]+)\/files$/.exec(url);
    if (method === "POST" && write) {
      const { name, content } = JSON.parse(body) as { name: string; content: string };
      this.files.set(`${decodeURIComponent(write[1]!)}/${name}`, content);
      return json(200, { file: { name } });
    }
    const workspace = /^\/projects\/([^/?]+)/.exec(url);
    if (method === "GET" && workspace) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(page(decodeURIComponent(workspace[1]!)));
      return;
    }
    return json(200, { ok: true, url });
  }
}
