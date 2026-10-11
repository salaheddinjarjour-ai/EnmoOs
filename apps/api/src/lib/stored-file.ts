import {
  ObjectRangeError,
  openFootage,
  statFootage,
  type ObjectInfo,
  type Storage,
} from "@enmo/providers";
import type { FastifyReply, FastifyRequest } from "fastify";
import { Readable } from "node:stream";
import { notFound } from "./errors";

/*
 * Serving a private file (an upload or a rendered clip) to a signed-in person: the bytes are read
 * through Storage and piped to the response, never held in memory whole, with the byte ranges a
 * browser's video element needs to seek. The caller has already checked who may read which file;
 * this module only turns a storage key into a response.
 */

/** What a Range header asks for, worked out against the object's size. */
export type RangeAsked =
  { kind: "all" } | { kind: "range"; start: number; end: number } | { kind: "unsatisfiable" };

/**
 * Reads a `Range: bytes=…` header. One range only: `bytes=0-99`, `bytes=100-` (to the end) and
 * `bytes=-500` (the last 500). An end past the object's is cut to it. A start past the end, a
 * suffix of nothing, or anything malformed (several ranges, a reversed pair, no digits) is
 * unsatisfiable. No header, or a unit other than bytes, asks for the whole object (RFC 9110
 * lets a server ignore a range it does not understand).
 */
export function parseByteRange(header: string | undefined, size: number): RangeAsked {
  if (header === undefined) return { kind: "all" };
  const match = /^\s*([A-Za-z]+)\s*=\s*(.*?)\s*$/.exec(header);
  if (!match || match[1]!.toLowerCase() !== "bytes") return { kind: "all" };
  const spec = /^(\d*)-(\d*)$/.exec(match[2]!);
  if (!spec) return { kind: "unsatisfiable" };
  const [, first = "", last = ""] = spec;
  if (first === "" && last === "") return { kind: "unsatisfiable" };
  if (first === "") {
    const suffix = Number(last);
    if (suffix === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "range", start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(first);
  if (last !== "" && Number(last) < start) return { kind: "unsatisfiable" };
  if (start >= size) return { kind: "unsatisfiable" };
  return {
    kind: "range",
    start,
    end: last === "" ? size - 1 : Math.min(Number(last), size - 1),
  };
}

/** Control characters, quotes, backslashes and semicolons: none may reach a header parameter. */
// eslint-disable-next-line no-control-regex
const UNSAFE_NAME_CHARS = /[\u0000-\u001f\u007f"\\;]/g;

/**
 * A file name that is safe in a Content-Disposition header: no directories, quotes, control
 * characters or header-breaking bytes. `fallback` stands in when nothing usable is left.
 */
export function safeDownloadName(raw: string, fallback: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(UNSAFE_NAME_CHARS, "").replace(/\s+/g, " ").trim();
  return Array.from(clean).slice(0, 150).join("").replace(/^\.+/, "").trim() || fallback;
}

/** `attachment; filename="ascii.mp4"; filename*=UTF-8''percent-encoded.mp4` (RFC 6266 / 8187). */
export function attachmentHeader(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/%/g, "_");
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export interface StoredFileSource {
  /** The object's key in Storage. */
  key: string;
  /** The name a download is saved under; made safe here. */
  fileName: string;
  /** Used for the download name when the file name leaves nothing usable. */
  fallbackName: string;
  download: boolean;
}

/**
 * Answers the request with the stored file: 200 with the whole object, 206 with the range asked
 * for, 416 for a range that cannot be satisfied, or 404 when nothing is stored under the key
 * (the same answer as a row that does not exist). Throws the 404; the other answers are sent.
 */
export async function sendStoredFile(
  storage: Storage,
  request: FastifyRequest,
  reply: FastifyReply,
  source: StoredFileSource,
): Promise<FastifyReply> {
  const rangeHeader = request.headers.range;
  const head = request.method === "HEAD";

  let info: ObjectInfo | null = null;
  let asked: RangeAsked = { kind: "all" };
  if (rangeHeader !== undefined || head) {
    info = await statFootage(storage, source.key);
    if (!info) throw notFound("File");
    asked = parseByteRange(rangeHeader, info.size);
    if (asked.kind === "unsatisfiable") {
      return reply
        .status(416)
        .header("content-range", `bytes */${info.size}`)
        .header("cache-control", "private, no-store")
        .send();
    }
  }

  const range = asked.kind === "range" ? { start: asked.start, end: asked.end } : undefined;
  let object: Awaited<ReturnType<typeof openFootage>> = null;
  if (!head) {
    try {
      object = await openFootage(storage, source.key, range);
    } catch (error) {
      // The object changed between the size check and the read: the range no longer fits.
      if (!(error instanceof ObjectRangeError)) throw error;
      return reply.status(416).header("cache-control", "private, no-store").send();
    }
  }
  if (!head && !object) throw notFound("File");

  const size = object?.size ?? info!.size;
  const start = object?.start ?? range?.start ?? 0;
  const end = object?.end ?? range?.end ?? size - 1;
  void reply
    .status(range ? 206 : 200)
    .header("content-type", object?.contentType ?? info!.contentType)
    .header("content-length", String(Math.max(0, end - start + 1)))
    .header("accept-ranges", "bytes")
    .header("x-content-type-options", "nosniff")
    .header("cache-control", "private, no-store");
  if (range) void reply.header("content-range", `bytes ${start}-${end}/${size}`);
  if (source.download) {
    void reply.header(
      "content-disposition",
      attachmentHeader(safeDownloadName(source.fileName, source.fallbackName)),
    );
  }
  // A HEAD route drops the body of a stream but keeps the headers (an empty payload would reset
  // content-length to 0).
  if (!object) return reply.send(Readable.from([]));

  // Fastify pipes the stream with backpressure and destroys it if the response ends early; the
  // listener makes that certain for a body that is a network socket (R2).
  reply.raw.once("close", () => {
    if (!object.body.destroyed) object.body.destroy();
  });
  return reply.send(object.body);
}
