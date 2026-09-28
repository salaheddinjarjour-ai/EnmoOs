import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { mimeTypeForKey } from "../storage/keys";

/*
 * How a render's clips reach Remotion's headless browser: RemotionAssembler copies them into its
 * scratch directory and serves that directory over HTTP on 127.0.0.1, on a port of the OS's
 * choosing, for as long as the render runs. Remotion loads media reliably from http(s) URLs (the
 * browser for <Img>, the renderer itself for OffthreadVideo's frames), while file:// URLs are
 * refused to a page served over http; and Storage may be R2 without public reads. Only the plain
 * generated names in the directory are served (no subdirectories, nothing dot-prefixed), with byte
 * ranges and permissive CORS, and nothing is cached.
 */

export interface ScratchServer {
  /** "http://127.0.0.1:<port>" */
  origin: string;
  /** The URL of `name` in the served directory. */
  urlOf: (name: string) => string;
  close: () => Promise<void>;
}

const SERVED_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9]+)?$/;

function byteRange(header: string | undefined, size: number): [number, number] | null | "invalid" {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return "invalid";
  let start: number;
  let end: number;
  if (match[1] === "") {
    // "bytes=-500": the last 500 bytes.
    start = Math.max(0, size - Number(match[2]));
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  }
  return start > end || start >= size ? "invalid" : [start, end];
}

async function handle(dir: string, request: IncomingMessage, response: ServerResponse) {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const name = decodeURIComponent(new URL(request.url ?? "/", "http://scratch").pathname.slice(1));
  if (!SERVED_NAME.test(name)) {
    response.writeHead(404).end();
    return;
  }
  const file = path.join(dir, name);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    response.writeHead(404).end();
    return;
  }
  const range = byteRange(request.headers.range, info.size);
  if (range === "invalid") {
    response.writeHead(416, { "Content-Range": `bytes */${info.size}` }).end();
    return;
  }
  const [start, end] = range ?? [0, info.size - 1];
  response.writeHead(range ? 206 : 200, {
    "Content-Type": mimeTypeForKey(name),
    "Content-Length": String(info.size === 0 ? 0 : end - start + 1),
    "Accept-Ranges": "bytes",
    ...(range ? { "Content-Range": `bytes ${start}-${end}/${info.size}` } : {}),
  });
  if (request.method === "HEAD" || info.size === 0) {
    response.end();
    return;
  }
  const stream = createReadStream(file, { start, end });
  stream.once("error", () => response.destroy());
  stream.pipe(response);
}

/** Serves the files directly in `dir` on 127.0.0.1 until close() is called. */
export async function serveScratchDirectory(dir: string): Promise<ScratchServer> {
  const server = createServer((request, response) => {
    handle(dir, request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${port}`;
  let closing: Promise<void> | undefined;
  return {
    origin,
    urlOf: (name) => `${origin}/${encodeURIComponent(name)}`,
    close: () =>
      (closing ??= new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      })),
  };
}
