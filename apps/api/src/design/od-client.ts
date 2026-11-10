import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

/*
 * The calls ENMO itself makes to the OpenDesign daemon, server-side and on loopback (the daemon
 * trusts loopback peers and needs no token there; see docs/plans/2026-11-05-open-design-contract-
 * notes.md, "External orchestration calls"). No Origin header is sent, so the daemon's origin
 * guard lets the calls through. Everything else people do in the workspace goes through the
 * gateway, in their own session.
 */

export class OpenDesignError extends Error {
  override readonly name = "OpenDesignError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const Project = z.object({ id: z.string(), name: z.string() }).loose();
export type OdProject = z.infer<typeof Project>;
/** The daemon answers project reads and creates as `{ project: {...}, ... }`. */
const ProjectEnvelope = z.object({ project: Project }).loose();

/** The project in a daemon answer; an answer of another shape is the daemon misbehaving. */
async function projectOf(response: Response): Promise<OdProject> {
  const parsed = ProjectEnvelope.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new OpenDesignError(502, "The design workspace answered unexpectedly");
  return parsed.data.project;
}

/**
 * One entry of a project's file list, as the daemon answered on 2026-11-09: `path` relative to
 * the project, `size` in bytes, `mtime` in milliseconds (with a fraction). Its other keys (the
 * file's place on the daemon's disk among them) are not kept.
 */
const ListedFile = z
  .object({
    path: z.string().min(1),
    type: z.string().optional(),
    size: z.number().nonnegative(),
    mtime: z.number().nonnegative().optional(),
  })
  .loose();
const FileList = z.object({ files: z.array(ListedFile) }).loose();

export interface OdFile {
  path: string;
  size: number;
  /** When the daemon last saw the file change; null when it didn't say. */
  modifiedAt: Date | null;
}

/** A file copied from the project to local disk, with its exact size and fingerprint. */
export interface OdDownload {
  bytes: number;
  /** sha256 of the bytes, hex. */
  digest: string;
}

export interface OdClient {
  getProject(id: string): Promise<OdProject | null>;
  createProject(input: { id: string; name: string }): Promise<OdProject>;
  /** Writes `content` at `name` in the project, replacing what is there. */
  writeFile(projectId: string, name: string, content: string): Promise<void>;
  /** The project's files (folders left out); null when there is no such project. */
  listFiles(projectId: string): Promise<OdFile[] | null>;
  /**
   * Streams the file at `path` to `toFile`, never more than `maxBytes` of it (413 when it is
   * larger: the partial file is removed). 404 when the file is gone. `route` "raw" streams it
   * (the daemon rewrites an HTML page there for its preview); "files" sends it as it is.
   */
  downloadFile(
    projectId: string,
    path: string,
    toFile: string,
    maxBytes: number,
    route?: "raw" | "files",
  ): Promise<OdDownload>;
}

/** A project-relative path for a URL: each segment encoded, the slashes kept. */
function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** How long a file download may take (a 100 MB video over loopback takes seconds). */
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

export function createOdClient(upstream: URL, fetchImpl: typeof fetch = fetch): OdClient {
  const base = upstream.toString().replace(/\/+$/, "");

  async function call(
    method: string,
    path: string,
    body?: unknown,
    timeoutMs = 15_000,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers: body === undefined ? {} : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new OpenDesignError(
        502,
        `The design workspace is not answering (${error instanceof Error ? error.message : String(error)})`,
      );
    }
    return response;
  }

  return {
    async getProject(id) {
      const response = await call("GET", `/api/projects/${encodeURIComponent(id)}`);
      if (response.status === 404) return null;
      if (!response.ok) throw new OpenDesignError(response.status, "Could not read the project");
      return projectOf(response);
    },
    async createProject(input) {
      const response = await call("POST", "/api/projects", input);
      if (!response.ok) {
        throw new OpenDesignError(response.status, "Could not create the design project");
      }
      return projectOf(response);
    },
    async writeFile(projectId, name, content) {
      const response = await call("POST", `/api/projects/${encodeURIComponent(projectId)}/files`, {
        name,
        content,
        overwrite: true,
      });
      if (!response.ok) {
        throw new OpenDesignError(response.status, `Could not write ${name} into the project`);
      }
    },
    async listFiles(projectId) {
      const response = await call("GET", `/api/projects/${encodeURIComponent(projectId)}/files`);
      if (response.status === 404) return null;
      if (!response.ok) throw new OpenDesignError(response.status, "Could not list the files");
      const parsed = FileList.safeParse(await response.json().catch(() => null));
      if (!parsed.success) {
        throw new OpenDesignError(502, "The design workspace answered unexpectedly");
      }
      return parsed.data.files
        .filter((file) => file.type === undefined || file.type === "file")
        .map((file) => ({
          path: file.path,
          size: file.size,
          modifiedAt: file.mtime === undefined ? null : new Date(Math.floor(file.mtime)),
        }));
    },
    async downloadFile(projectId, path, toFile, maxBytes, route = "raw") {
      const response = await call(
        "GET",
        `/api/projects/${encodeURIComponent(projectId)}/${route}/${encodePath(path)}`,
        undefined,
        DOWNLOAD_TIMEOUT_MS,
      );
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new OpenDesignError(
          response.status === 404 ? 404 : 502,
          response.status === 404 ? "The file is gone" : "Could not read the file",
        );
      }
      const declared = Number(response.headers.get("content-length") ?? "NaN");
      if (Number.isFinite(declared) && declared > maxBytes) {
        await response.body.cancel();
        throw new OpenDesignError(413, "The file is too large");
      }
      const hash = createHash("sha256");
      let bytes = 0;
      const count = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          bytes += chunk.length;
          if (bytes > maxBytes) {
            done(new OpenDesignError(413, "The file is too large"));
            return;
          }
          hash.update(chunk);
          done(null, chunk);
        },
      });
      try {
        await pipeline(
          Readable.fromWeb(response.body),
          count,
          createWriteStream(toFile, { flags: "wx" }),
        );
      } catch (error) {
        await rm(toFile, { force: true });
        if (error instanceof OpenDesignError) throw error;
        throw new OpenDesignError(
          502,
          `The file could not be read (${error instanceof Error ? error.message : String(error)})`,
        );
      }
      return { bytes, digest: hash.digest("hex") };
    },
  };
}
