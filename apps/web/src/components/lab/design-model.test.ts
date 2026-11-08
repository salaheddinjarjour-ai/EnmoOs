import type { DesignSessionResponse } from "@enmo/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import {
  canReload,
  DESIGN_FRAME_ALLOW,
  DESIGN_FRAME_MIN_HEIGHT,
  DESIGN_FRAME_SANDBOX,
  DESIGN_NOTE,
  designFailure,
  designFrameHeight,
  designFrameTitle,
  designHref,
  designState,
  designTarget,
  labViewOf,
  withLabView,
  type DesignInputs,
  type DesignRequest,
} from "./design-model";

const IDLE: DesignRequest = { status: "idle", clientId: undefined, data: undefined, error: null };
const CLIENT = { id: "cl1", inSetup: false };

function session(clientId: string, enterUrl = `http://localhost:4100/__enmo/enter?t=${clientId}`) {
  return {
    workspace: {
      clientId,
      projectId: `enmo-${clientId}`,
      projectName: "Layla Bakery",
      brandSyncedAt: "2026-11-08T10:00:00.000Z",
      createdAt: "2026-11-08T10:00:00.000Z",
    },
    enterUrl,
    expiresAt: "2026-11-08T22:00:00.000Z",
  } satisfies DesignSessionResponse;
}

function inputs(over: Partial<DesignInputs> = {}): DesignInputs {
  return {
    available: true,
    clientsLoading: false,
    clientsError: null,
    client: CLIENT,
    request: IDLE,
    ...over,
  };
}

describe("the view in the address", () => {
  it("is the Design view only for ?view=design", () => {
    expect(labViewOf("design")).toBe("design");
    expect(labViewOf(null)).toBe("lab");
    expect(labViewOf("assets")).toBe("lab");
    expect(labViewOf("")).toBe("lab");
  });

  it("is set and cleared without touching the rest of the address", () => {
    expect(withLabView("?client=cl1&tab=assets", "design")).toBe(
      "?client=cl1&tab=assets&view=design",
    );
    expect(withLabView("?client=cl1&view=design", "lab")).toBe("?client=cl1");
    expect(withLabView("?view=design", "lab")).toBe("");
    expect(withLabView("", "design")).toBe("?view=design");
    // Set twice, it is still there once.
    expect(withLabView("?view=design&client=cl1", "design")).toBe("?client=cl1&view=design");
  });

  it("opens a client's workspace in the Lab", () => {
    expect(designHref("cl 1")).toBe("/lab?client=cl+1&view=design");
    expect(designHref("cl1")).toBe("/lab?client=cl1&view=design");
  });
});

describe("the frame", () => {
  it("has the permissions the milestone 0 check proved, and no others", () => {
    expect(DESIGN_FRAME_ALLOW).toBe("clipboard-write; fullscreen");
    expect(DESIGN_FRAME_SANDBOX.split(" ").sort()).toEqual([
      "allow-downloads",
      "allow-forms",
      "allow-modals",
      "allow-popups",
      "allow-same-origin",
      "allow-scripts",
    ]);
    // Never allowed to steer ENMO's own page.
    expect(DESIGN_FRAME_SANDBOX).not.toContain("allow-top-navigation");
  });

  it("is named for the client", () => {
    expect(designFrameTitle("Layla Bakery")).toBe("Design workspace for Layla Bakery");
  });

  it("ends at the bottom of the window, and never gets shorter than its minimum", () => {
    expect(designFrameHeight(900, 250, 32)).toBe(618);
    expect(designFrameHeight(844, 400.6, 24)).toBe(419);
    expect(designFrameHeight(600, 400, 24)).toBe(DESIGN_FRAME_MIN_HEIGHT);
  });

  it("says plainly what it is, and that nothing made there goes out on its own", () => {
    expect(DESIGN_NOTE).toContain("OpenDesign, opened inside ENMO.");
    expect(DESIGN_NOTE).toContain("this client's project only");
    expect(DESIGN_NOTE).toContain(
      "Nothing made here is published until it comes back through ENMO's approval.",
    );
    for (const word of ["session", "token", "iframe", "gateway", "daemon"]) {
      expect(DESIGN_NOTE.toLowerCase()).not.toContain(word);
    }
  });
});

describe("designTarget: which client to ask a way in for", () => {
  it("is the client in the client bar, once the workspace is known to be here", () => {
    expect(designTarget(inputs())).toBe("cl1");
    // The capabilities could not be read: the API's answer to opening decides.
    expect(designTarget(inputs({ available: null }))).toBe("cl1");
  });

  it("is nobody while it can't be opened or isn't known yet", () => {
    expect(designTarget(inputs({ available: false }))).toBeNull();
    expect(designTarget(inputs({ available: undefined }))).toBeNull();
    expect(designTarget(inputs({ clientsLoading: true }))).toBeNull();
    expect(designTarget(inputs({ client: null }))).toBeNull();
    expect(designTarget(inputs({ client: { id: "cl1", inSetup: true } }))).toBeNull();
  });
});

describe("designState", () => {
  it("says the workspace isn't set up, whatever else is known", () => {
    expect(designState(inputs({ available: false }))).toEqual({ kind: "unavailable" });
    expect(designState(inputs({ available: false, client: null }))).toEqual({
      kind: "unavailable",
    });
  });

  it("is checking while the capabilities or the clients load", () => {
    expect(designState(inputs({ available: undefined }))).toEqual({ kind: "checking" });
    expect(designState(inputs({ clientsLoading: true, client: null }))).toEqual({
      kind: "checking",
    });
  });

  it("asks for a client when none is chosen, or says why the clients could not be read", () => {
    expect(designState(inputs({ client: null }))).toEqual({ kind: "choose-client" });
    expect(
      designState(
        inputs({
          client: null,
          clientsError: new ApiError(0, "NETWORK", "Can't reach the ENMO API."),
        }),
      ),
    ).toEqual({
      kind: "failed",
      of: "clients",
      message: "Can't reach the ENMO API.",
      retry: true,
    });
  });

  it("sends a client still in setup to its setup, without asking for a way in", () => {
    expect(designState(inputs({ client: { id: "cl1", inSetup: true } }))).toEqual({
      kind: "in-setup",
      clientId: "cl1",
    });
  });

  it("is opening until the answer for this client is in", () => {
    expect(designState(inputs())).toEqual({ kind: "opening" });
    expect(
      designState(inputs({ request: { ...IDLE, status: "pending", clientId: "cl1" } })),
    ).toEqual({ kind: "opening" });
  });

  it("opens the link the answer gave", () => {
    const data = session("cl1");
    expect(
      designState(inputs({ request: { ...IDLE, status: "success", clientId: "cl1", data } })),
    ).toEqual({ kind: "open", enterUrl: data.enterUrl });
  });

  it("never opens another client's link (the bar changed while the answer was on its way)", () => {
    const other = session("cl2");
    expect(
      designState(
        inputs({ request: { ...IDLE, status: "success", clientId: "cl2", data: other } }),
      ),
    ).toEqual({ kind: "opening" });
    // An answer whose workspace is someone else's is not opened either.
    expect(
      designState(
        inputs({ request: { ...IDLE, status: "success", clientId: "cl1", data: other } }),
      ),
    ).toEqual({ kind: "opening" });
    // Nor is a failure for another client this one's.
    expect(
      designState(
        inputs({
          request: {
            ...IDLE,
            status: "error",
            clientId: "cl2",
            error: new ApiError(409, "CONFLICT", "No"),
          },
        }),
      ),
    ).toEqual({ kind: "opening" });
  });

  it("says what went wrong, in the API's words", () => {
    const down = new ApiError(
      503,
      "UNAVAILABLE",
      "The design workspace is not answering. Try again in a moment.",
    );
    expect(
      designState(inputs({ request: { ...IDLE, status: "error", clientId: "cl1", error: down } })),
    ).toEqual({
      kind: "failed",
      of: "workspace",
      message: "The design workspace is not answering. Try again in a moment.",
      retry: true,
    });
  });
});

describe("designFailure: whether trying again can help", () => {
  it("can when the workspace or the API did not answer", () => {
    expect(designFailure(new ApiError(503, "UNAVAILABLE", "Not answering")).retry).toBe(true);
    expect(designFailure(new ApiError(0, "NETWORK", "Can't reach")).retry).toBe(true);
    expect(designFailure(new ApiError(500, "INTERNAL", "Boom"))).toEqual({
      message: "Something went wrong. Try again.",
      retry: true,
    });
  });

  it("can't when the API said no", () => {
    expect(
      designFailure(
        new ApiError(409, "CONFLICT", "The design workspace is not set up on this server"),
      ),
    ).toEqual({ message: "The design workspace is not set up on this server", retry: false });
    expect(designFailure(new ApiError(404, "NOT_FOUND", "Client not found")).retry).toBe(false);
  });

  it("can for an answer it could not read", () => {
    const parsed = z.object({ enterUrl: z.string() }).safeParse({});
    expect(parsed.success).toBe(false);
    expect(designFailure(parsed.error).retry).toBe(true);
  });
});

describe("canReload", () => {
  it("is offered where a workspace is open or opening, and nowhere else", () => {
    expect(canReload({ kind: "open", enterUrl: "x" })).toBe(true);
    expect(canReload({ kind: "opening" })).toBe(true);
    for (const kind of ["checking", "unavailable", "choose-client"] as const) {
      expect(canReload({ kind })).toBe(false);
    }
    expect(canReload({ kind: "in-setup", clientId: "cl1" })).toBe(false);
    expect(canReload({ kind: "failed", of: "workspace", message: "x", retry: true })).toBe(false);
  });
});
