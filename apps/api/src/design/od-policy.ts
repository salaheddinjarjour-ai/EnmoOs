/*
 * What a browser inside ENMO may ask of the OpenDesign daemon, as one table (OpenDesign v0.27.0;
 * docs/plans/2026-11-05-open-design-contract-notes.md). OpenDesign's own token is single-tenant
 * and its UI has no single-project mode, so the gateway in front of it (od-gateway.ts) decides
 * every request here: the UI's files pass, a project's routes pass for the projects in the
 * caller's scope, runs are tied to their project, and everything else is refused. Unknown is
 * refused: a route OpenDesign adds later stays shut until someone lists it.
 *
 * Pure, so the whole table is unit-tested.
 */

export type OdDecision =
  /** Pass through as it is. */
  | { kind: "allow" }
  /** Refused for everyone, with the reason shown to the caller. */
  | { kind: "deny"; reason: string }
  /** Workspace settings and installs: only for an ENMO admin. */
  | { kind: "admin" }
  /** A route of one project: allowed when the project is in the caller's scope. */
  | { kind: "project"; projectId: string; sanitize: boolean }
  /** GET /api/projects: answered, with only the caller's projects left in the list. */
  | { kind: "projects-list" }
  /** POST /api/runs or /api/chat: the body names the project, which must be in scope. */
  | { kind: "run-start" }
  /** A list filtered by `?projectId=…` (runs, live artifacts): that project must be in scope. */
  | { kind: "query-project" }
  /** A route of one run: allowed when the run's project is in scope. */
  | { kind: "run"; runId: string }
  /** Answered by the gateway itself; the daemon is not asked. */
  | { kind: "stub"; status: number; body: unknown };

const deny = (reason: string): OdDecision => ({ kind: "deny", reason });

const READS = new Set(["GET", "HEAD"]);

/** OpenDesign's own rule for a project id (apps/daemon/src/projects.ts). */
export const OD_PROJECT_ID = /^[A-Za-z0-9._-]{1,128}$/;
const OD_RUN_ID = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Parts of a project a browser may use. Files, previews, conversations and exports are the
 * workspace itself.
 */
const PROJECT_ALLOWED = new Set([
  "files",
  "raw",
  "upload",
  "folders",
  "search",
  "tabs",
  "preview-url",
  "preview",
  "text-preview",
  "conversations",
  "export",
  "archive",
]);

/**
 * Parts of a project that are read-only and have no sub-path. The UI asks for `workspace-scope`
 * before it opens the project's event stream, so refusing it would leave the workspace deaf to
 * file changes.
 */
const PROJECT_READ_ONLY = new Set(["events", "workspace-scope"]);

/** Parts of a project that reach the host machine, other services or other people: never. */
const PROJECT_DENIED: Readonly<Record<string, string>> = {
  terminals: "A terminal on the design server is not available inside ENMO.",
  "browser-sessions": "Browser sessions on the design server are not available inside ENMO.",
  "open-in": "Opening files on the design server's own desktop is not available inside ENMO.",
  "working-dir": "The design server's folders are not available inside ENMO.",
  deploy: "Deploying from the design workspace is not available: publishing goes through ENMO.",
  deployments:
    "Deploying from the design workspace is not available: publishing goes through ENMO.",
  finalize: "Deploying from the design workspace is not available: publishing goes through ENMO.",
  handoff: "Handing a project to another tool is not available inside ENMO.",
  collab: "Sharing is handled by ENMO, not by the design workspace.",
  "share-state": "Sharing is handled by ENMO, not by the design workspace.",
  presence: "Sharing is handled by ENMO, not by the design workspace.",
  duplicate: "A client has one design project; duplicating it is not available.",
  "design-system-copy": "Copying a design system between projects is not available inside ENMO.",
  figma: "Importing from Figma is not set up for ENMO.",
  // Image and video generation spends money and belongs to ENMO's own provider path and plan gate.
  media:
    "Generating images or video here is not enabled: ask for them in Brief, where ENMO's plan and budget apply.",
};

/** Catalogs and status every signed-in member may read; shared across clients on one daemon. */
const GLOBAL_READS: readonly string[] = [
  "/api/health",
  "/api/ready",
  "/api/version",
  "/api/agents",
  "/api/app-config",
  "/api/design-systems",
  "/api/design-templates",
  "/api/templates",
  "/api/skills",
  "/api/plugins",
  "/api/applied-plugins",
  "/api/plugin-previews",
  "/api/craft",
  "/api/prompt-templates",
  "/api/whats-new",
];

/**
 * Reads the UI makes as it starts, by exact path. They sit under prefixes that are otherwise shut,
 * and the UI reads a refusal of the first as "signed out" and leaves for its own sign-in page.
 * Each answers with nothing of anyone's: an empty workspace list, a sign-in status.
 */
const BOOT_READS = new Set([
  "/api/workspace/directory",
  "/api/workspace/context",
  "/api/integrations/vela/status",
]);

/**
 * Answered here instead of by the daemon. Telemetry stays off whatever the daemon is configured
 * with: the UI is told there is no analytics key, and its event reports go nowhere.
 */
const STUBS: Readonly<Record<string, { method: string; status: number; body: unknown }>> = {
  "/api/analytics/config": {
    method: "GET",
    status: 200,
    body: { enabled: false, env: "production", key: null, host: null },
  },
  "/api/observability/event": { method: "POST", status: 204, body: null },
  // "Which project is in front" is one value for the whole daemon, so with several clients open
  // it would be whoever spoke last. Nothing in ENMO reads it; the UI is told it was heard.
  "/api/active": { method: "POST", status: 204, body: null },
};

/** Workspace-wide settings and installs: an ENMO admin only. */
const ADMIN_PREFIXES: readonly string[] = [
  "/api/app-config",
  "/api/media/config",
  "/api/provider",
  "/api/test/connection",
  "/api/agents",
  "/api/plugins",
  "/api/applied-plugins",
  "/api/marketplaces",
  "/api/skills",
  "/api/design-systems",
  "/api/library",
  "/api/brands",
];

/** Reaching the host machine, other services, or state shared by every client: nobody. */
const NEVER_PREFIXES: Readonly<Record<string, string>> = {
  "/api/daemon": "The design server is managed by ENMO's administrators outside the workspace.",
  "/api/diagnostics":
    "The design server is managed by ENMO's administrators outside the workspace.",
  "/api/metrics": "The design server is managed by ENMO's administrators outside the workspace.",
  "/api/import": "Importing folders from the design server's disk is not available inside ENMO.",
  "/api/project-locations": "The design server's folders are not available inside ENMO.",
  "/api/dialog": "The design server's folders are not available inside ENMO.",
  "/api/dir-exists": "The design server's folders are not available inside ENMO.",
  "/api/recent-dirs": "The design server's folders are not available inside ENMO.",
  "/api/system": "Opening things on the design server's own desktop is not available inside ENMO.",
  "/api/editors": "Opening things on the design server's own desktop is not available inside ENMO.",
  "/api/upload": "Add files inside the client's project instead.",
  "/api/mcp": "Connecting tools to the design server is not available inside ENMO.",
  "/api/connectors": "Connecting accounts to the design server is not available inside ENMO.",
  "/api/tools": "Connecting tools to the design server is not available inside ENMO.",
  "/api/xai": "Connecting accounts to the design server is not available inside ENMO.",
  "/api/integrations": "Connecting accounts to the design server is not available inside ENMO.",
  "/api/amr": "Connecting accounts to the design server is not available inside ENMO.",
  "/api/memory": "The design server's memory is shared by every client, so it is switched off.",
  "/api/routines": "Automations on the design server are not available inside ENMO.",
  "/api/orbit": "Automations on the design server are not available inside ENMO.",
  "/api/workspace": "Workspaces are managed by ENMO.",
  "/api/workspaces": "Workspaces are managed by ENMO.",
  "/api/artifacts":
    "Saving to the design server's shared folder is switched off: files stay in the client's project.",
  "/api/proxy": "Calling a model with your own key from the browser is not available inside ENMO.",
  "/api/github": "Installing from GitHub is not available inside ENMO.",
};

function startsWithSegment(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * A path the gateway will consider at all: absolute, no empty or dot segments, no backslash and
 * no encoded slash, backslash, dot or control character that a later layer could read differently.
 */
export function isSafePath(pathname: string): boolean {
  if (!pathname.startsWith("/") || pathname.includes("\\") || pathname.includes("//")) return false;
  if (/%(2f|5c|2e|00|0a|0d)/i.test(pathname)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  for (const char of decoded) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || char === "\\") return false;
  }
  return !decoded.split("/").some((segment) => segment === "." || segment === "..");
}

/**
 * The decision for one request, from its method and path alone (no query string). The caller
 * (od-gateway.ts) checks the scope and the admin flag the decision asks for.
 */
export function decide(method: string, pathname: string): OdDecision {
  const verb = method.toUpperCase();
  if (!isSafePath(pathname)) return deny("That address is not valid.");

  // The workspace's own page and files. /artifacts is the daemon's shared, unscoped folder.
  if (!startsWithSegment(pathname, "/api")) {
    if (!READS.has(verb)) return deny("That address does not take changes.");
    if (startsWithSegment(pathname, "/artifacts")) {
      return deny(
        "The design server's shared folder is switched off: files stay in the client's project.",
      );
    }
    return { kind: "allow" };
  }

  // ── Projects ────────────────────────────────────────────────────────────────────────────────
  if (pathname === "/api/projects") {
    if (READS.has(verb)) return { kind: "projects-list" };
    return deny("ENMO creates a client's design project; it cannot be created from here.");
  }
  if (pathname.startsWith("/api/projects/")) {
    const [projectId = "", part, ...rest] = pathname.slice("/api/projects/".length).split("/");
    if (!OD_PROJECT_ID.test(projectId)) return deny("That project address is not valid.");
    if (part === undefined) {
      if (READS.has(verb)) return { kind: "project", projectId, sanitize: false };
      // Renaming and settings pass, less the fields that would hand the agent host folders.
      if (verb === "PATCH") return { kind: "project", projectId, sanitize: true };
      return deny("A client's design project is removed by ENMO, not from here.");
    }
    const refused = PROJECT_DENIED[part];
    if (refused) return deny(refused);
    if (PROJECT_READ_ONLY.has(part)) {
      return READS.has(verb) && rest.length === 0
        ? { kind: "project", projectId, sanitize: false }
        : deny("That address does not take changes.");
    }
    if (!PROJECT_ALLOWED.has(part)) {
      return deny("That part of the design workspace is not enabled inside ENMO yet.");
    }
    return { kind: "project", projectId, sanitize: false };
  }

  // ── Runs ────────────────────────────────────────────────────────────────────────────────────
  if (pathname === "/api/runs") {
    if (verb === "POST") return { kind: "run-start" };
    if (READS.has(verb)) return { kind: "query-project" };
    return deny("That address does not take that request.");
  }
  // A project's live artifacts, listed by `?projectId=`. Their own routes need the daemon's desk.
  if (pathname === "/api/live-artifacts") {
    return READS.has(verb)
      ? { kind: "query-project" }
      : deny("That address does not take that request.");
  }
  if (pathname === "/api/chat") {
    return verb === "POST"
      ? { kind: "run-start" }
      : deny("That address does not take that request.");
  }
  if (pathname.startsWith("/api/runs/")) {
    const [runId = ""] = pathname.slice("/api/runs/".length).split("/");
    // "active-count" and the like are daemon-wide, not a run.
    if (!OD_RUN_ID.test(runId) || runId === "active-count") {
      return deny("That run address is not available inside ENMO.");
    }
    return { kind: "run", runId };
  }

  // ── Answered here, and the few start-up reads under otherwise shut prefixes ─────────────────
  const stub = STUBS[pathname];
  if (stub) {
    return stub.method === verb || (stub.method === "GET" && verb === "HEAD")
      ? { kind: "stub", status: stub.status, body: stub.body }
      : deny("That address does not take that request.");
  }
  if (READS.has(verb) && BOOT_READS.has(pathname)) return { kind: "allow" };

  // ── Never, whoever asks ─────────────────────────────────────────────────────────────────────
  for (const [prefix, reason] of Object.entries(NEVER_PREFIXES)) {
    if (startsWithSegment(pathname, prefix)) return deny(reason);
  }

  // ── Catalogs: read by everyone, changed by an admin ─────────────────────────────────────────
  if (READS.has(verb) && GLOBAL_READS.some((prefix) => startsWithSegment(pathname, prefix))) {
    return { kind: "allow" };
  }
  if (ADMIN_PREFIXES.some((prefix) => startsWithSegment(pathname, prefix))) {
    return { kind: "admin" };
  }

  return deny("That part of the design workspace is not enabled inside ENMO yet.");
}

/** Project fields a browser may never set: each hands the agent folders on the design server. */
const HOST_FOLDER_FIELDS = ["linkedDirs", "baseDir", "fromTrustedPicker", "orchestratorWorkspace"];

/**
 * A project update with the host-folder fields removed, wherever they sit (top level or under
 * `metadata`). Returns the cleaned body and whether anything was taken out.
 */
export function sanitizeProjectBody(body: unknown): { body: unknown; removed: string[] } {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return { body, removed: [] };
  const removed: string[] = [];
  const clean: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  for (const field of HOST_FOLDER_FIELDS) {
    if (field in clean) {
      delete clean[field];
      removed.push(field);
    }
  }
  const metadata = clean.metadata;
  if (typeof metadata === "object" && metadata !== null && !Array.isArray(metadata)) {
    const cleanMetadata: Record<string, unknown> = { ...(metadata as Record<string, unknown>) };
    for (const field of HOST_FOLDER_FIELDS) {
      if (field in cleanMetadata) {
        delete cleanMetadata[field];
        removed.push(`metadata.${field}`);
      }
    }
    clean.metadata = cleanMetadata;
  }
  return { body: clean, removed };
}
