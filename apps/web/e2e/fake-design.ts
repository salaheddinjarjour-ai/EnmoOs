import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { deflateSync } from "node:zlib";

/*
 * A stand-in for the OpenDesign daemon, for the browser tests of EnmoLab's Design view. It answers
 * the calls ENMO's API makes the way the pinned daemon answered them (apps/api/test/integration/
 * design.test.ts has the same fake), and serves a small page at /projects/<id> that says, in so
 * many words, that it is a fake, so a screenshot of it can't pass for the real workspace. It keeps
 * what it was asked and what it was given, and can be stopped and started again on its port, to
 * stand for a workspace that went down and came back.
 *
 * For bringing designs back (milestone 6) it also keeps files a test puts in a project
 * (`addFile`): it lists them at GET /api/projects/<id>/files in the daemon's own shape (its place
 * on the daemon's disk, `localPath`, included, so a test can show ENMO never passes it on), with
 * the files ENMO wrote and a folder entry for each folder, with their real byte length, and serves
 * their exact bytes at GET /api/projects/<id>/raw/<path> (where the API reads pictures and videos)
 * and GET /api/projects/<id>/files/<path> (where it reads every other file).
 */

export interface FakeDesignCall {
  method: string;
  url: string;
  body: string;
}

/** A file a test put in a project. */
export interface FakeDesignFile {
  bytes: Buffer;
  /** When it last changed, in milliseconds, as the daemon reports it (with a fraction). */
  mtime: number;
  mime: string;
}

/** The project id the API gives a client on the daemon (services/design.ts, odProjectIdFor). */
export function designProjectIdFor(clientId: string): string {
  return `enmo-${clientId.replace(/[^A-Za-z0-9._-]/g, "-")}`;
}

/** The heading of the fake workspace page for a project. */
export function fakeWorkspaceHeading(projectId: string): string {
  return `Fake design workspace for ${projectId}`;
}

/** Where the fake says a project's files are on its disk: never to be seen outside the API. */
export function fakeLocalPath(projectId: string, path: string): string {
  return `/home/od/data/projects/${projectId}/${path}`;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Buffer): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/**
 * A real PNG of one colour with a lighter band across its middle (so a picture of it shows its
 * shape): what a person might export from a design tool, small enough to make on the spot.
 */
export function solidPng(width: number, height: number, rgb: readonly [number, number, number]) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const band = y > height * 0.4 && y < height * 0.6;
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        const value = rgb[channel]!;
        row[1 + x * 3 + channel] = band ? Math.min(255, value + 70) : value;
      }
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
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

/** What the daemon calls a file's kind in its list. */
function kindOf(mime: string): string {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime === "text/html") return "html";
  if (mime.startsWith("text/")) return "text";
  return "binary";
}

export class FakeDesignDaemon {
  readonly calls: FakeDesignCall[] = [];
  readonly projects = new Map<string, { id: string; name: string }>();
  /** `<projectId>/<file name>` → what was written there. */
  readonly files = new Map<string, string>();
  /** Per project: files a test put there, by their path in the project. */
  readonly projectFiles = new Map<string, Map<string, FakeDesignFile>>();
  #server: Server | null = null;

  constructor(readonly port: number) {}

  get running(): boolean {
    return this.#server !== null;
  }

  /** Puts a file in a project (replacing what is at `path`), as someone working there would. */
  addFile(
    projectId: string,
    path: string,
    bytes: Buffer,
    { mime, mtime = Date.now() + 0.25 }: { mime: string; mtime?: number },
  ): void {
    const files = this.projectFiles.get(projectId) ?? new Map<string, FakeDesignFile>();
    files.set(path, { bytes, mime, mtime });
    this.projectFiles.set(projectId, files);
  }

  removeFile(projectId: string, path: string): void {
    this.projectFiles.get(projectId)?.delete(path);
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

  /** Every file of a project, as the daemon lists them: what ENMO wrote, then the test's files. */
  #listing(projectId: string) {
    const entries: Array<Record<string, unknown>> = [];
    const folders = new Set<string>();
    const add = (path: string, file: FakeDesignFile) => {
      const parts = path.split("/");
      for (let depth = 1; depth < parts.length; depth += 1) {
        folders.add(parts.slice(0, depth).join("/"));
      }
      entries.push({
        name: parts.at(-1),
        path,
        localPath: fakeLocalPath(projectId, path),
        type: "file",
        size: file.bytes.length,
        mtime: file.mtime,
        kind: kindOf(file.mime),
        mime: file.mime,
      });
    };
    for (const [key, content] of this.files) {
      if (!key.startsWith(`${projectId}/`)) continue;
      add(key.slice(projectId.length + 1), {
        bytes: Buffer.from(content, "utf8"),
        mime: "text/markdown",
        mtime: 1_700_000_000_000.5,
      });
    }
    for (const [path, file] of this.projectFiles.get(projectId) ?? []) add(path, file);
    for (const folder of folders) {
      entries.push({
        name: folder.split("/").at(-1),
        path: folder,
        localPath: fakeLocalPath(projectId, folder),
        type: "directory",
        size: 0,
        mtime: 1_700_000_000_000.5,
      });
    }
    return entries;
  }

  #file(projectId: string, path: string): FakeDesignFile | null {
    const added = this.projectFiles.get(projectId)?.get(path);
    if (added) return added;
    const written = this.files.get(`${projectId}/${path}`);
    return written === undefined
      ? null
      : { bytes: Buffer.from(written, "utf8"), mime: "text/markdown", mtime: 0 };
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
    const missing = () => json(404, { error: { code: "PROJECT_NOT_FOUND", message: "not found" } });

    const one = /^\/api\/projects\/([^/?]+)$/.exec(url);
    if (method === "GET" && one) {
      const project = this.projects.get(decodeURIComponent(one[1]!));
      if (!project) return missing();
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
    if (method === "GET" && write) {
      const projectId = decodeURIComponent(write[1]!);
      if (!this.projects.has(projectId)) return missing();
      return json(200, { files: this.#listing(projectId) });
    }
    // Pictures and videos are read at /raw/<path>, other files at /files/<path>: the same bytes.
    const raw = /^\/api\/projects\/([^/?]+)\/(?:raw|files)\/([^?]+)$/.exec(url);
    if (method === "GET" && raw) {
      const projectId = decodeURIComponent(raw[1]!);
      const path = raw[2]!.split("/").map(decodeURIComponent).join("/");
      const file = this.projects.has(projectId) ? this.#file(projectId, path) : null;
      if (!file) {
        return json(404, { error: { code: "FILE_NOT_FOUND", message: "not found" } });
      }
      response.writeHead(200, {
        "content-type": file.mime,
        "content-length": String(file.bytes.length),
      });
      response.end(file.bytes);
      return;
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
