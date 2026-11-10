import {
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  type ServerResponse,
} from "node:http";
import { decide, sanitizeProjectBody, OD_PROJECT_ID, type OdDecision } from "./od-policy";

/*
 * The gateway between a browser inside ENMO and the OpenDesign daemon. OpenDesign's whole web UI
 * loads through it, at the root of the gateway's own origin (the UI has no sub-path mode), inside
 * a frame on EnmoLab. The daemon listens on loopback only and trusts loopback peers, so this is
 * the one door: every request is tied to an ENMO session and to the design projects that session
 * was opened for (authorize), judged by the policy table (od-policy.ts), and only then passed on.
 *
 * What it changes on the way through:
 *   - in:  Origin, Referer, cookies, Authorization, forwarding and x-od-* headers are dropped and
 *          Host is the daemon's, so the daemon sees a plain loopback request and nothing the
 *          browser asserts about itself; the ENMO session never reaches OpenDesign.
 *   - out: Set-Cookie and WWW-Authenticate are dropped (no cookie of the daemon's is ever set in
 *          the browser, and no native sign-in prompt can open inside the frame), and pages may be
 *          framed only by ENMO's own origins and by the workspace itself (its previews). A
 *          project's files are served sandboxed: an uploaded page or picture runs in an origin of
 *          its own, so it can't act as the person looking at it. A project's own answers lose the
 *          daemon's folder path, and its error messages (which can name server paths) are
 *          replaced with a plain one.
 * Bodies stream both ways (uploads, downloads, server-sent events) except the few small JSON
 * bodies the policy has to read: a run's project, a project update, the list of projects.
 *
 * Framework-free (node:http), so it can run on its own port beside the API and be tested against
 * a fake daemon.
 */

/** Who is asking, as ENMO knows them. */
export interface DesignScope {
  userId: string;
  /** The OpenDesign projects this browser was opened for. */
  projectIds: ReadonlySet<string>;
  /** May change the workspace's own settings (ENMO admin). */
  admin: boolean;
}

export interface GatewayDecisionLog {
  method: string;
  path: string;
  decision:
    OdDecision["kind"] | "unauthenticated" | "out-of-scope" | "bad-request" | "upstream-down";
  status: number;
  userId: string | null;
  projectId: string | null;
}

export interface DesignGatewayOptions {
  /** The daemon, on loopback: `http://127.0.0.1:7456`. */
  upstream: URL;
  /** The ENMO session behind a request, or null when there is none. */
  authorize: (request: IncomingMessage) => Promise<DesignScope | null>;
  /** The origins allowed to frame the workspace (ENMO's web app). */
  frameAncestors: readonly string[];
  /** Called once per request with what was decided; never with a body or a cookie. */
  onDecision?: (entry: GatewayDecisionLog) => void;
  /** Largest JSON body the gateway will read to judge a request (bytes). */
  maxInspectedBody?: number;
}

const DEFAULT_MAX_INSPECTED_BODY = 2 * 1024 * 1024;
/** A project's files as the daemon serves them: whatever was uploaded, with no policy of its own. */
const PROJECT_FILE_CONTENT =
  /^\/api\/projects\/[^/]+\/(?:raw|files|export|text-preview|archive)(?:\/|$)/;
/** Everything else about a project: small JSON answers the gateway may read. */
const PROJECT_API = /^\/api\/projects\/[^/]+(?:\/|$)/;
/** The project's file list: JSON about files, not a file, so it is read on the way back. */
const FILE_LIST = /^\/api\/projects\/[^/]+\/files\/*$/;
/** Keys the daemon uses for where something lives on its disk (projects.ts, run-produced-files.ts). */
const DISK_PATH_KEYS: ReadonlySet<string> = new Set(["resolvedDir", "localPath"]);
/** An uploaded page runs scripts and forms, in an origin of its own (no allow-same-origin). */
const FILE_SANDBOX = "sandbox allow-scripts allow-forms allow-popups allow-downloads";
const PROJECT_ERROR_MESSAGE = "The design workspace couldn't do that.";
/** Runs never change project, so a run's project is asked of the daemon once. */
const RUN_PROJECT_CACHE_MAX = 2_000;

/** Request headers that never go to the daemon. */
const DROPPED_REQUEST_HEADERS = new Set([
  "host",
  "origin",
  "referer",
  "cookie",
  "authorization",
  "proxy-authorization",
  "connection",
  "keep-alive",
  "upgrade",
  "te",
  "trailer",
  "transfer-encoding",
  "forwarded",
  "via",
]);

/** Response headers that never go to the browser. */
const DROPPED_RESPONSE_HEADERS = new Set([
  "set-cookie",
  "www-authenticate",
  "x-frame-options",
  "connection",
  "keep-alive",
  "transfer-encoding",
]);

function forwardedRequestHeaders(headers: IncomingHttpHeaders, upstream: URL): OutgoingHttpHeaders {
  const out: OutgoingHttpHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = name.toLowerCase();
    if (DROPPED_REQUEST_HEADERS.has(lower)) continue;
    if (lower.startsWith("x-forwarded-") || lower.startsWith("x-od-")) continue;
    if (lower.startsWith("sec-fetch-") || lower.startsWith("proxy-")) continue;
    out[lower] = value;
  }
  out.host = upstream.host;
  return out;
}

function isHtml(headers: IncomingHttpHeaders): boolean {
  return String(headers["content-type"] ?? "")
    .toLowerCase()
    .startsWith("text/html");
}

function sendJson(response: ServerResponse, status: number, code: string, message: string): void {
  const body = JSON.stringify({ error: { code, message } });
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(body);
}

class BodyTooLarge extends Error {}

function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new BodyTooLarge());
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

/** The value with every disk path the daemon put in it set to null, at any depth. */
function withoutDiskPaths(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutDiskPaths);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      DISK_PATH_KEYS.has(key) ? null : withoutDiskPaths(inner),
    ]),
  );
}

function parseJsonObject(buffer: Buffer): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(buffer.toString("utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export interface DesignGateway {
  /** A node:http request listener. */
  handle: (request: IncomingMessage, response: ServerResponse) => void;
}

export function createDesignGateway(options: DesignGatewayOptions): DesignGateway {
  const { upstream, authorize, onDecision } = options;
  const maxInspectedBody = options.maxInspectedBody ?? DEFAULT_MAX_INSPECTED_BODY;
  // 'self' as well as ENMO: the workspace shows its previews in frames of its own, so a preview's
  // ancestors are the workspace page and then the EnmoLab page around it.
  const framePolicy = ["frame-ancestors", "'self'", ...options.frameAncestors].join(" ");
  const runProjects = new Map<string, string>();

  /** One request to the daemon, with its response headers and a readable body. */
  function callUpstream(
    method: string,
    pathWithQuery: string,
    headers: OutgoingHttpHeaders,
    body: Buffer | IncomingMessage | null,
  ): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(
        {
          hostname: upstream.hostname,
          port: upstream.port,
          method,
          path: pathWithQuery,
          headers,
        },
        resolve,
      );
      outgoing.on("error", reject);
      if (body === null) outgoing.end();
      else if (Buffer.isBuffer(body)) outgoing.end(body);
      else {
        body.on("error", () => outgoing.destroy());
        body.pipe(outgoing);
      }
    });
  }

  /** The project a run belongs to, asked of the daemon (and remembered: it never changes). */
  async function projectOfRun(runId: string): Promise<string | null> {
    const known = runProjects.get(runId);
    if (known) return known;
    const answer = await callUpstream(
      "GET",
      `/api/runs/${encodeURIComponent(runId)}`,
      { host: upstream.host, accept: "application/json" },
      null,
    );
    const chunks: Buffer[] = [];
    for await (const chunk of answer) chunks.push(chunk as Buffer);
    if (answer.statusCode !== 200) return null;
    const projectId = parseJsonObject(Buffer.concat(chunks))?.projectId;
    if (typeof projectId !== "string" || !OD_PROJECT_ID.test(projectId)) return null;
    if (runProjects.size >= RUN_PROJECT_CACHE_MAX) {
      const oldest = runProjects.keys().next().value;
      if (oldest !== undefined) runProjects.delete(oldest);
    }
    runProjects.set(runId, projectId);
    return projectId;
  }

  function responseHeaders(source: IncomingHttpHeaders, path: string): OutgoingHttpHeaders {
    const out: OutgoingHttpHeaders = {};
    for (const [name, value] of Object.entries(source)) {
      if (value === undefined || DROPPED_RESPONSE_HEADERS.has(name.toLowerCase())) continue;
      out[name] = value;
    }
    const policies: string[] = [];
    const existing = source["content-security-policy"];
    if (existing !== undefined) policies.push(String(existing));
    // Beside any policy the daemon set for the page itself (its previews carry a sandbox).
    if (isHtml(source)) policies.push(framePolicy);
    if (PROJECT_FILE_CONTENT.test(path)) {
      policies.push(FILE_SANDBOX);
      out["x-content-type-options"] = "nosniff";
    }
    if (policies.length > 0) out["content-security-policy"] = policies.join(", ");
    return out;
  }

  async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const method = (request.method ?? "GET").toUpperCase();
    const url = new URL(request.url ?? "/", "http://gateway.invalid");
    const path = url.pathname;
    const log = (
      decision: GatewayDecisionLog["decision"],
      status: number,
      scope: DesignScope | null,
      projectId: string | null = null,
    ) => onDecision?.({ method, path, decision, status, userId: scope?.userId ?? null, projectId });

    const scope = await authorize(request);
    if (!scope) {
      log("unauthenticated", 401, null);
      sendJson(response, 401, "UNAUTHENTICATED", "Open the design workspace from EnmoLab.");
      return;
    }

    const decision = decide(method, path);
    const refuse = (
      kind: GatewayDecisionLog["decision"],
      message: string,
      projectId: string | null = null,
    ) => {
      log(kind, 403, scope, projectId);
      sendJson(response, 403, "ENMO_POLICY", message);
    };

    let body: Buffer | IncomingMessage | null =
      method === "GET" || method === "HEAD" ? null : request;
    let filterProjects = false;
    let projectId: string | null = null;
    const headers = forwardedRequestHeaders(request.headers, upstream);
    const inScope = (id: unknown): id is string =>
      typeof id === "string" && scope.projectIds.has(id);
    const outOfScope =
      "That design project belongs to another client or was not opened from EnmoLab.";

    switch (decision.kind) {
      case "deny":
        refuse("deny", decision.reason);
        return;
      case "admin":
        if (!scope.admin) {
          refuse("admin", "Only an ENMO admin can change the design workspace's own settings.");
          return;
        }
        break;
      case "allow":
        break;
      case "stub": {
        log("stub", decision.status, scope);
        if (decision.body === null) {
          response.writeHead(decision.status, { "cache-control": "no-store" });
          response.end();
        } else {
          const payload = JSON.stringify(decision.body);
          response.writeHead(decision.status, {
            "content-type": "application/json; charset=utf-8",
            "content-length": Buffer.byteLength(payload),
            "cache-control": "no-store",
          });
          response.end(method === "HEAD" ? undefined : payload);
        }
        return;
      }
      case "projects-list":
        filterProjects = true;
        // The list is read here to filter it, so it must not arrive compressed.
        headers["accept-encoding"] = "identity";
        break;
      case "project": {
        if (!inScope(decision.projectId)) {
          refuse("out-of-scope", outOfScope, decision.projectId);
          return;
        }
        projectId = decision.projectId;
        // Its JSON answers are read on the way back (disk paths, error text): uncompressed.
        if (!PROJECT_FILE_CONTENT.test(path) || FILE_LIST.test(path)) {
          headers["accept-encoding"] = "identity";
        }
        if (decision.sanitize) {
          const parsed = parseJsonObject(await readBody(request, maxInspectedBody));
          if (!parsed) {
            log("bad-request", 400, scope, projectId);
            sendJson(response, 400, "BAD_REQUEST", "That change could not be read.");
            return;
          }
          body = Buffer.from(JSON.stringify(sanitizeProjectBody(parsed).body));
          headers["content-type"] = "application/json";
          headers["content-length"] = body.length;
        }
        break;
      }
      case "run-start": {
        const raw = await readBody(request, maxInspectedBody);
        const named = parseJsonObject(raw)?.projectId;
        if (!inScope(named)) {
          refuse("out-of-scope", outOfScope, typeof named === "string" ? named : null);
          return;
        }
        projectId = named;
        body = raw;
        headers["content-length"] = raw.length;
        break;
      }
      case "query-project": {
        const named = url.searchParams.get("projectId");
        if (!inScope(named)) {
          refuse("out-of-scope", "That list is given for one design project at a time.", named);
          return;
        }
        projectId = named;
        break;
      }
      case "run": {
        const owner = await projectOfRun(decision.runId);
        if (!inScope(owner)) {
          refuse("out-of-scope", outOfScope, owner);
          return;
        }
        projectId = owner;
        break;
      }
    }

    const answer = await callUpstream(method, `${path}${url.search}`, headers, body);
    const status = answer.statusCode ?? 502;
    log(decision.kind, status, scope, projectId);

    if (filterProjects && status === 200) {
      const chunks: Buffer[] = [];
      for await (const chunk of answer) chunks.push(chunk as Buffer);
      const parsed = parseJsonObject(Buffer.concat(chunks));
      const all = Array.isArray(parsed?.projects) ? (parsed.projects as unknown[]) : [];
      const mine = all.filter(
        (project) =>
          typeof project === "object" &&
          project !== null &&
          inScope((project as { id?: unknown }).id),
      );
      const filtered = Buffer.from(JSON.stringify({ ...parsed, projects: mine }));
      response.writeHead(200, {
        ...responseHeaders(answer.headers, path),
        "content-length": filtered.length,
      });
      response.end(filtered);
      return;
    }

    // A project's error answers can name the daemon's paths: every one gets the plain message.
    // Its other JSON answers (the project, its file list, its conversations with the files a run
    // made) lose every disk path in them. Files themselves, and event streams, go through untouched.
    const projectPath = PROJECT_API.test(path);
    const plainJson =
      answer.headers["content-encoding"] === undefined &&
      String(answer.headers["content-type"] ?? "").includes("application/json");
    const rewriteError = projectPath && status >= 400;
    const stripFolder =
      projectPath &&
      status < 400 &&
      (!PROJECT_FILE_CONTENT.test(path) || FILE_LIST.test(path)) &&
      plainJson;
    if (rewriteError || stripFolder) {
      const chunks: Buffer[] = [];
      for await (const chunk of answer) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks);
      const parsed = plainJson ? parseJsonObject(raw) : null;
      let out = raw;
      const headers = responseHeaders(answer.headers, path);
      if (rewriteError) {
        const error = parsed?.error;
        const code =
          typeof error === "object" &&
          error !== null &&
          typeof (error as { code?: unknown }).code === "string"
            ? (error as { code: string }).code
            : "UPSTREAM_ERROR";
        out = Buffer.from(JSON.stringify({ error: { code, message: PROJECT_ERROR_MESSAGE } }));
        delete headers["content-encoding"];
        headers["content-type"] = "application/json; charset=utf-8";
      } else if (parsed) {
        // Where the daemon keeps the project and its files on disk: nothing the browser needs.
        out = Buffer.from(JSON.stringify(withoutDiskPaths(parsed)));
      }
      headers["content-length"] = out.length;
      response.writeHead(status, headers);
      response.end(out);
      return;
    }

    response.writeHead(status, responseHeaders(answer.headers, path));
    // Server-sent events and long downloads: every chunk goes out as it arrives.
    response.flushHeaders();
    answer.on("error", () => response.destroy());
    response.on("close", () => answer.destroy());
    answer.pipe(response);
  }

  return {
    handle(request, response) {
      serve(request, response).catch((error: unknown) => {
        if (response.headersSent) {
          response.destroy();
          return;
        }
        if (error instanceof BodyTooLarge) {
          sendJson(response, 413, "BAD_REQUEST", "That request is too large to check.");
          return;
        }
        onDecision?.({
          method: request.method ?? "GET",
          path: (request.url ?? "/").split("?")[0] ?? "/",
          decision: "upstream-down",
          status: 502,
          userId: null,
          projectId: null,
        });
        sendJson(
          response,
          502,
          "UPSTREAM_ERROR",
          "The design workspace is not running. Try again in a moment.",
        );
      });
    },
  };
}
