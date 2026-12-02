import { t } from "@/i18n";
import type { ClientListItem, DesignSessionResponse } from "@enmo/shared";
import { ApiError, errorMessage } from "@/lib/api";
import { clientSearch } from "@/lib/client-param";

/*
 * EnmoLab's Design view (full experience plan, milestone 5): the client's own OpenDesign project,
 * framed inside the Lab. What the view shows is decided here from what is known (whether this
 * server has the workspace at all, the client in the client bar, the request for a way in), so
 * it is unit-tested; DesignView.tsx only draws it.
 *
 * The way in is a one-time link, good for a minute (DESIGN_ENTER_WINDOW_MS): every opening, every
 * reload and every change of client asks the API for a new one, and the link lives only in the
 * frame. It is never put in the address, in storage or in a cached query.
 */

/* ── The view in the address ────────────────────────────────────────────────────────────────── */

/** `?view=design` opens the Design view; the Lab's own sections have no view in the address. */
export const LAB_VIEW_PARAM = "view";

export type LabView = "lab" | "design";

export function labViewOf(value: string | null | undefined): LabView {
  return value === "design" ? "design" : "lab";
}

/** A search string ("" or "?a=b") with the view set on it; the rest of the address is kept. */
export function withLabView(search: string, view: LabView): string {
  const params = new URLSearchParams(search);
  params.delete(LAB_VIEW_PARAM);
  if (view === "design") params.set(LAB_VIEW_PARAM, "design");
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}

/** The Design view for one client: `/lab?client=<id>&view=design`. */
export function designHref(clientId: string): string {
  return `/lab${withLabView(clientSearch(clientId), "design")}`;
}

/* ── The header and the frame ───────────────────────────────────────────────────────────────── */

export const DESIGN_TITLE = t("Design workspace");

/**
 * True as written: what is made in the workspace comes back only as a copy someone brings in
 * (design-sync-model.ts), and a post that uses one goes back to approval on that exact version.
 */
export const DESIGN_NOTE = t(
  "OpenDesign, opened inside ENMO. Your ENMO sign-in opens this client's project only. Nothing made here is published until it comes back through ENMO's approval.",
);

export const DESIGN_UNAVAILABLE = t("The design workspace isn't set up on this server.");

export const DESIGN_OPENING = t("Opening the workspace…");

/** The frame's accessible name. */
export function designFrameTitle(clientName: string): string {
  return t("Design workspace for {clientName}", { clientName });
}

/**
 * The frame's permissions, exactly as the milestone 0 check proved them in a real browser
 * (apps/api/src/scripts/design-proof.ts): the workspace runs its own scripts and forms on its own
 * origin, copies to the clipboard, goes full screen, and opens its previews, downloads and
 * dialogs. A change here is a change to what the workspace may do inside ENMO's page.
 */
export const DESIGN_FRAME_ALLOW = ["clipboard-write", "fullscreen"].join("; ");
export const DESIGN_FRAME_SANDBOX = [
  "allow-scripts",
  "allow-same-origin",
  "allow-forms",
  "allow-downloads",
  "allow-popups",
  "allow-modals",
].join(" ");

/** The shortest the frame gets, so a short window scrolls the page rather than squash it. */
export const DESIGN_FRAME_MIN_HEIGHT = 360;

/**
 * How tall the frame is to end at the bottom of the window: the window's height, less where the
 * frame starts on the page and the gap the page keeps under its content.
 */
export function designFrameHeight(windowHeight: number, frameTop: number, gapBelow: number) {
  return Math.max(DESIGN_FRAME_MIN_HEIGHT, Math.floor(windowHeight - frameTop - gapBelow));
}

/* ── What the view shows ────────────────────────────────────────────────────────────────────── */

export type DesignState =
  /** Still finding out whether the workspace exists here, or which client this is. */
  | { kind: "checking" }
  /** This server has no workspace: said once, with nothing that cannot work. */
  | { kind: "unavailable" }
  /** No client in the client bar: whose workspace? */
  | { kind: "choose-client" }
  /** The client is still in guided setup: its project opens first. */
  | { kind: "in-setup"; clientId: string }
  /** A way in has been asked for. */
  | { kind: "opening" }
  /** The frame opens the link. */
  | { kind: "open"; enterUrl: string }
  /** The clients could not be read, or the way in was refused; `retry` when trying again can help. */
  | { kind: "failed"; of: "clients" | "workspace"; message: string; retry: boolean };

/** The request for a way in, as the view's mutation reports it. */
export interface DesignRequest {
  status: "idle" | "pending" | "success" | "error";
  /** The client the latest request was for. */
  clientId: string | undefined;
  data: DesignSessionResponse | undefined;
  error: unknown;
}

export interface DesignInputs {
  /**
   * Whether this server has the workspace (GET /v1/capabilities, `design.available`): undefined
   * while that is read, null when it could not be read (the answer to opening decides then).
   */
  available: boolean | null | undefined;
  clientsLoading: boolean;
  /** Why the clients could not be read, or null. */
  clientsError: unknown;
  /** The client in the client bar, from the clients list; null for none. */
  client: Pick<ClientListItem, "id" | "inSetup"> | null;
  request: DesignRequest;
}

/** The client to ask a way in for, or null while the view has none to open. */
export function designTarget(
  inputs: Pick<DesignInputs, "available" | "clientsLoading" | "client">,
): string | null {
  const { available, clientsLoading, client } = inputs;
  if (available === false || available === undefined || clientsLoading) return null;
  if (!client || client.inSetup) return null;
  return client.id;
}

export function designState(inputs: DesignInputs): DesignState {
  const { available, clientsLoading, clientsError, client, request } = inputs;
  if (available === false) return { kind: "unavailable" };
  if (available === undefined || clientsLoading) return { kind: "checking" };
  if (!client) {
    return clientsError
      ? { kind: "failed", of: "clients", message: errorMessage(clientsError), retry: true }
      : { kind: "choose-client" };
  }
  if (client.inSetup) return { kind: "in-setup", clientId: client.id };
  // An answer for another client (the bar changed while it was on its way) is not this one's.
  if (request.clientId !== client.id) return { kind: "opening" };
  if (request.status === "success" && request.data?.workspace.clientId === client.id) {
    return { kind: "open", enterUrl: request.data.enterUrl };
  }
  if (request.status === "error") {
    return { kind: "failed", of: "workspace", ...designFailure(request.error) };
  }
  return { kind: "opening" };
}

/**
 * What a refused opening says (the API's own words), and whether trying again can help: when the
 * workspace or the API did not answer (503, no connection, another server fault), yes; when the
 * API said no (the client is in setup, archived or gone; no workspace here), no.
 */
export function designFailure(error: unknown): { message: string; retry: boolean } {
  const message = errorMessage(error);
  if (error instanceof ApiError)
    return { message, retry: error.status === 0 || error.status >= 500 };
  return { message, retry: true };
}

/** Whether the header offers Reload: only where a workspace is open or opening. */
export function canReload(state: DesignState): boolean {
  return state.kind === "open" || state.kind === "opening";
}
