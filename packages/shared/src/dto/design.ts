import { z } from "zod";
import { Id, IsoDateTime } from "./common";

/*
 * The Design workspace: the whole OpenDesign workspace inside EnmoLab, one project per client,
 * reached through ENMO's gateway under ENMO's own sign-in (apps/api/src/design).
 */

export const DesignWorkspaceDto = z.object({
  clientId: Id,
  /** The project's id on the daemon. */
  projectId: z.string(),
  projectName: z.string(),
  /** When the client's brand was last written into the project. */
  brandSyncedAt: IsoDateTime,
  createdAt: IsoDateTime,
});
export type DesignWorkspaceDto = z.infer<typeof DesignWorkspaceDto>;

/**
 * POST /v1/clients/:id/design/session. The project is created and the brand written in when the
 * client has none yet. `enterUrl` is what the frame opens: a one-time hand-over at the gateway,
 * good for DESIGN_ENTER_WINDOW_MS, which sets the scope cookie and opens the project. It is spent
 * on first use, so a frame that needs to reload asks for a new one.
 */
export const DesignSessionResponse = z.object({
  workspace: DesignWorkspaceDto,
  enterUrl: z.string(),
  /** When the workspace session ends; opening it again starts a new one. */
  expiresAt: IsoDateTime,
});
export type DesignSessionResponse = z.infer<typeof DesignSessionResponse>;

/** How long the hand-over link stays valid, and how long an open workspace stays signed in. */
export const DESIGN_ENTER_WINDOW_MS = 60_000;
export const DESIGN_SESSION_MS = 12 * 60 * 60_000;
