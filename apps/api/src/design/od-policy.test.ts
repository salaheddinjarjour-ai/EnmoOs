import { describe, expect, it } from "vitest";
import { decide, isSafePath, sanitizeProjectBody } from "./od-policy";

const kind = (method: string, path: string) => decide(method, path).kind;

describe("decide: the workspace's own files", () => {
  it("lets the page, its assets and its client-side routes load", () => {
    for (const path of [
      "/",
      "/projects/enmo-cl1",
      "/projects/enmo-cl1/conversations/c1/files/index.html",
      "/_next/static/chunks/app.js",
      "/frames/iphone.png",
      "/app-icon.png",
      "/od-notifications-sw.js",
      "/settings",
    ]) {
      expect(kind("GET", path)).toBe("allow");
      expect(kind("HEAD", path)).toBe("allow");
    }
  });

  it("refuses the daemon's shared artifact folder and any write outside /api", () => {
    expect(kind("GET", "/artifacts/2026-11-05-x/index.html")).toBe("deny");
    expect(kind("POST", "/")).toBe("deny");
    expect(kind("DELETE", "/_next/static/chunks/app.js")).toBe("deny");
  });
});

describe("decide: projects", () => {
  it("lists projects through the filter and never creates one from the browser", () => {
    expect(kind("GET", "/api/projects")).toBe("projects-list");
    expect(kind("POST", "/api/projects")).toBe("deny");
  });

  it("ties a project's workspace routes to that project", () => {
    for (const [method, path] of [
      ["GET", "/api/projects/enmo-cl1"],
      ["GET", "/api/projects/enmo-cl1/files"],
      ["POST", "/api/projects/enmo-cl1/files"],
      ["GET", "/api/projects/enmo-cl1/files/pages/index.html"],
      ["DELETE", "/api/projects/enmo-cl1/files/old.html"],
      ["GET", "/api/projects/enmo-cl1/raw/logo.svg"],
      ["POST", "/api/projects/enmo-cl1/upload"],
      ["GET", "/api/projects/enmo-cl1/preview/abc/index.html"],
      ["POST", "/api/projects/enmo-cl1/conversations/c1/messages"],
      ["POST", "/api/projects/enmo-cl1/export/pdf"],
      ["GET", "/api/projects/enmo-cl1/archive"],
    ] as const) {
      expect(decide(method, path)).toEqual({
        kind: "project",
        projectId: "enmo-cl1",
        sanitize: false,
      });
    }
  });

  it("cleans a project update and refuses a delete", () => {
    expect(decide("PATCH", "/api/projects/enmo-cl1")).toEqual({
      kind: "project",
      projectId: "enmo-cl1",
      sanitize: true,
    });
    expect(kind("DELETE", "/api/projects/enmo-cl1")).toBe("deny");
    expect(kind("PUT", "/api/projects/enmo-cl1")).toBe("deny");
  });

  it("refuses what reaches the host machine, other services or other people", () => {
    for (const part of [
      "terminals",
      "terminals/t1/stream",
      "browser-sessions",
      "open-in",
      "working-dir",
      "deploy",
      "deployments/d1",
      "finalize/vercel",
      "handoff",
      "collab/invite",
      "share-state",
      "presence",
      "duplicate",
      "design-system-copy",
      "figma/import",
      "media/generate",
    ]) {
      expect(kind("POST", `/api/projects/enmo-cl1/${part}`)).toBe("deny");
      expect(kind("GET", `/api/projects/enmo-cl1/${part}`)).toBe("deny");
    }
  });

  it("refuses a part it has never heard of", () => {
    expect(kind("GET", "/api/projects/enmo-cl1/something-new")).toBe("deny");
  });

  it("keeps the read-only parts read-only", () => {
    for (const part of ["events", "workspace-scope"]) {
      expect(decide("GET", `/api/projects/enmo-cl1/${part}`)).toEqual({
        kind: "project",
        projectId: "enmo-cl1",
        sanitize: false,
      });
      expect(kind("POST", `/api/projects/enmo-cl1/${part}`)).toBe("deny");
      expect(kind("GET", `/api/projects/enmo-cl1/${part}/more`)).toBe("deny");
    }
  });

  it("lists a project's live artifacts by its id, and nothing more of them", () => {
    expect(kind("GET", "/api/live-artifacts")).toBe("query-project");
    expect(kind("POST", "/api/live-artifacts")).toBe("deny");
    expect(kind("POST", "/api/live-artifacts/a1/refresh")).toBe("deny");
  });

  it("refuses a project id that is not one", () => {
    expect(kind("GET", "/api/projects/has space")).toBe("deny");
    expect(kind("GET", `/api/projects/${"a".repeat(129)}`)).toBe("deny");
    expect(kind("GET", "/api/projects//files")).toBe("deny");
  });
});

describe("decide: runs", () => {
  it("reads the project out of a run's start and ties later calls to the run", () => {
    expect(kind("POST", "/api/runs")).toBe("run-start");
    expect(kind("POST", "/api/chat")).toBe("run-start");
    expect(kind("GET", "/api/runs")).toBe("query-project");
    expect(decide("GET", "/api/runs/r1/events")).toEqual({ kind: "run", runId: "r1" });
    expect(decide("POST", "/api/runs/r1/cancel")).toEqual({ kind: "run", runId: "r1" });
    expect(decide("GET", "/api/runs/r1")).toEqual({ kind: "run", runId: "r1" });
  });

  it("refuses the daemon-wide run counters and odd verbs", () => {
    expect(kind("GET", "/api/runs/active-count")).toBe("deny");
    expect(kind("GET", "/api/chat")).toBe("deny");
    expect(kind("DELETE", "/api/runs")).toBe("deny");
  });
});

describe("decide: the rest of the daemon", () => {
  it("lets everyone read the catalogs and status", () => {
    for (const path of [
      "/api/health",
      "/api/version",
      "/api/agents",
      "/api/app-config",
      "/api/design-systems",
      "/api/design-systems/ds1",
      "/api/templates",
      "/api/skills",
      "/api/plugins",
    ]) {
      expect(kind("GET", path)).toBe("allow");
    }
  });

  it("lets the UI's start-up reads through, and nothing else under those prefixes", () => {
    expect(kind("GET", "/api/workspace/directory")).toBe("allow");
    expect(kind("GET", "/api/workspace/context")).toBe("allow");
    expect(kind("GET", "/api/integrations/vela/status")).toBe("allow");
    expect(kind("GET", "/api/design-templates")).toBe("allow");
    expect(kind("POST", "/api/workspace/directory")).toBe("deny");
    expect(kind("GET", "/api/workspace/members")).toBe("deny");
    expect(kind("POST", "/api/integrations/vela/login")).toBe("deny");
  });

  it("answers the telemetry questions itself: off, whatever the daemon is set to", () => {
    expect(decide("GET", "/api/analytics/config")).toEqual({
      kind: "stub",
      status: 200,
      body: { enabled: false, env: "production", key: null, host: null },
    });
    expect(decide("POST", "/api/observability/event")).toEqual({
      kind: "stub",
      status: 204,
      body: null,
    });
    expect(kind("POST", "/api/analytics/config")).toBe("deny");
    expect(decide("POST", "/api/active")).toEqual({ kind: "stub", status: 204, body: null });
    expect(kind("GET", "/api/active")).toBe("deny");
  });

  it("keeps settings and installs for an admin", () => {
    for (const [method, path] of [
      ["PUT", "/api/app-config"],
      ["POST", "/api/agents/refresh"],
      ["POST", "/api/plugins/install"],
      ["POST", "/api/skills/import"],
      ["POST", "/api/design-systems/install"],
      ["GET", "/api/media/config"],
      ["GET", "/api/provider/models"],
      ["POST", "/api/library/sync"],
      ["GET", "/api/marketplaces"],
    ] as const) {
      expect(kind(method, path)).toBe("admin");
    }
  });

  it("refuses, for everyone, what reaches the host or is shared by every client", () => {
    for (const [method, path] of [
      ["POST", "/api/daemon/shutdown"],
      ["GET", "/api/diagnostics/export"],
      ["POST", "/api/import/folder"],
      ["GET", "/api/project-locations"],
      ["POST", "/api/dialog/open-folder"],
      ["GET", "/api/dir-exists"],
      ["POST", "/api/system/open-external"],
      ["POST", "/api/upload"],
      ["GET", "/api/mcp/servers"],
      ["POST", "/api/connectors/x/connect"],
      ["GET", "/api/memory"],
      ["GET", "/api/memory/events"],
      ["POST", "/api/routines"],
      ["GET", "/api/workspace/events"],
      ["POST", "/api/artifacts/save"],
      ["POST", "/api/proxy/anthropic/stream"],
      ["GET", "/api/metrics"],
    ] as const) {
      expect(kind(method, path)).toBe("deny");
    }
  });

  it("refuses an /api route it has never heard of", () => {
    expect(kind("GET", "/api/brand-new-thing")).toBe("deny");
    expect(kind("POST", "/api/health")).toBe("deny");
  });

  it("does not mistake a lookalike prefix for the real one", () => {
    expect(kind("GET", "/api/healthz")).toBe("deny");
    expect(kind("GET", "/apiary")).toBe("allow");
    expect(kind("GET", "/api/projectsx")).toBe("deny");
  });
});

describe("isSafePath", () => {
  it("accepts ordinary paths, spaces and non-Latin file names", () => {
    expect(isSafePath("/api/projects/p1/files/My%20file.html")).toBe(true);
    expect(isSafePath("/api/projects/p1/files/%D9%82%D9%87%D9%88%D8%A9.png")).toBe(true);
    expect(isSafePath("/_next/static/a.b-c_d.js")).toBe(true);
  });

  it("refuses anything a later layer could read as a different path", () => {
    for (const path of [
      "api/projects",
      "/api/projects/p1/../p2/files",
      "/api/projects/p1/./files",
      "/api/projects/p1/%2e%2e/p2",
      "/api/projects/p1%2Ffiles",
      "/api/projects/p1%5cfiles",
      "/api/projects/p1\\files",
      "/api//projects",
      "/api/projects/p1/files/a%00b",
      "/api/projects/p1/files/a%0ab",
      "/api/projects/%E0%A4%A",
    ]) {
      expect(isSafePath(path)).toBe(false);
      expect(decide("GET", path).kind).toBe("deny");
    }
  });
});

describe("sanitizeProjectBody", () => {
  it("removes the fields that hand the agent folders on the design server", () => {
    const { body, removed } = sanitizeProjectBody({
      name: "Renamed",
      linkedDirs: ["/home"],
      metadata: { brandId: "b1", linkedDirs: ["/etc"], baseDir: "/", fromTrustedPicker: true },
    });
    expect(body).toEqual({ name: "Renamed", metadata: { brandId: "b1" } });
    expect(removed.sort()).toEqual([
      "linkedDirs",
      "metadata.baseDir",
      "metadata.fromTrustedPicker",
      "metadata.linkedDirs",
    ]);
  });

  it("leaves a clean body, and anything that is not an object, as it was", () => {
    expect(sanitizeProjectBody({ name: "x" })).toEqual({ body: { name: "x" }, removed: [] });
    expect(sanitizeProjectBody("text")).toEqual({ body: "text", removed: [] });
    expect(sanitizeProjectBody(null)).toEqual({ body: null, removed: [] });
  });
});
