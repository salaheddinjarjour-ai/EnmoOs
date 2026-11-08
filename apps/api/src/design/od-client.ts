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

export interface OdClient {
  getProject(id: string): Promise<OdProject | null>;
  createProject(input: { id: string; name: string }): Promise<OdProject>;
  /** Writes `content` at `name` in the project, replacing what is there. */
  writeFile(projectId: string, name: string, content: string): Promise<void>;
}

export function createOdClient(upstream: URL, fetchImpl: typeof fetch = fetch): OdClient {
  const base = upstream.toString().replace(/\/+$/, "");

  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers: body === undefined ? {} : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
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
  };
}
