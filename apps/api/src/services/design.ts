import { createHash, randomBytes } from "node:crypto";
import type { DesignWorkspace } from "@enmo/db";
import {
  can,
  DESIGN_ENTER_WINDOW_MS,
  DESIGN_SESSION_MS,
  type DesignSessionResponse,
  type DesignWorkspaceDto,
} from "@enmo/shared";
import { designGatewayOrigin } from "../config";
import type { Deps } from "../deps";
import { BRAND_FILE_NAME, brandHash, brandSnapshot } from "../design/brand-snapshot";
import { createOdClient, OpenDesignError, type OdClient } from "../design/od-client";
import { AppError, conflict, notFound } from "../lib/errors";
import { brandContextOf } from "../orchestrator/context";
import type { ServiceUser } from "./actor";

/*
 * The Design workspace (docs/plans/2026-11-05-gitnexus-plan-enmo-full-experience-integration.md,
 * milestone 5): one OpenDesign project per client, the client's brand written into it, and a
 * person's way in. Opening it makes a DesignSession with a one-time hand-over token; the browser's
 * frame takes the token to the gateway (design/gateway-server.ts), which swaps it for a cookie good
 * for this client's project. Tokens and cookie secrets are stored hashed; the clear values exist
 * only in the link and in the browser.
 *
 * A session is no more than the ENMO sign-in it was opened from (signing out, or being signed out
 * by an admin, deletes it with that sign-in) and is checked against the person's account and
 * current role on every lookup: a deactivated account or a lost role ends it, and only someone
 * who is an admin now may touch the workspace's shared settings.
 */

export const ENTER_PATH = "/__enmo/enter";
export const LEAVE_PATH = "/__enmo/leave";
/** One cookie per project: `od_s_<projectId>`, so opening a second client keeps the first open. */
export const SCOPE_COOKIE_PREFIX = "od_s_";
/** 32 random bytes in base64url, the only shape a token or cookie secret has. */
export const SECRET_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/** The daemon-side id of a client's project. Daemon ids allow [A-Za-z0-9._-]. */
export function odProjectIdFor(clientId: string): string {
  return `enmo-${clientId.replace(/[^A-Za-z0-9._-]/g, "-")}`;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

function toDto(row: DesignWorkspace): DesignWorkspaceDto {
  return {
    clientId: row.clientId,
    projectId: row.odProjectId,
    projectName: row.odProjectName,
    brandSyncedAt: row.brandSyncedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

export function odClientOf(deps: Deps): OdClient {
  if (!deps.config.OPEN_DESIGN_URL)
    throw conflict("The design workspace is not set up on this server");
  return createOdClient(new URL(deps.config.OPEN_DESIGN_URL), deps.fetch);
}

/** The project on the daemon, made when it isn't there. Two people opening at once both end up with it. */
async function ensureProject(od: OdClient, projectId: string, name: string): Promise<void> {
  if (await od.getProject(projectId)) return;
  try {
    await od.createProject({ id: projectId, name });
  } catch (error) {
    // Someone else made it a moment ago: the daemon refuses an id that exists.
    if (await od.getProject(projectId)) return;
    throw error;
  }
}

/**
 * The client's workspace, created on the daemon the first time. The brand file is written on every
 * open: whatever someone did to it in the workspace, the next person to open it reads the profile
 * as ENMO holds it. The project's id is derived from the client's, so a workspace row lost and
 * recreated finds the same project.
 */
async function ensureWorkspace(
  deps: Deps,
  user: ServiceUser,
  clientId: string,
): Promise<DesignWorkspace> {
  const client = await deps.prisma.client.findUnique({ where: { id: clientId } });
  if (!client || client.archivedAt) throw notFound("Client");
  if (client.inSetup) throw conflict("Open the client's project before designing for it");

  const snapshot = brandSnapshot(brandContextOf(client));
  const hash = brandHash(snapshot);
  const existing = await deps.prisma.designWorkspace.findUnique({ where: { clientId } });
  const od = odClientOf(deps);
  const projectId = existing?.odProjectId ?? odProjectIdFor(clientId);
  try {
    if (!existing) await ensureProject(od, projectId, client.name);
    await od.writeFile(projectId, BRAND_FILE_NAME, snapshot);
  } catch (error) {
    if (!(error instanceof OpenDesignError)) throw error;
    deps.logger.warn({ err: error, clientId }, "the design workspace did not answer");
    throw new AppError(
      "UNAVAILABLE",
      "The design workspace is not answering. Try again in a moment.",
    );
  }
  const now = deps.clock.now();
  const changed = existing?.brandHash !== hash;
  return deps.prisma.designWorkspace.upsert({
    where: { clientId },
    create: {
      clientId,
      odProjectId: projectId,
      odProjectName: client.name,
      brandHash: hash,
      brandSyncedAt: now,
      createdById: user.id,
    },
    // brandSyncedAt says when the profile last changed in the file, not when it was last rewritten.
    update: changed ? { brandHash: hash, brandSyncedAt: now } : {},
  });
}

/**
 * POST /clients/:id/design/session, from the ENMO sign-in `sessionId`. CONFLICT when the
 * workspace is not set up on this server or the client is still in setup; NOT_FOUND for an
 * unknown or archived client; UNAVAILABLE (503) when the daemon doesn't answer.
 */
export async function openDesignSession(
  deps: Deps,
  user: ServiceUser,
  sessionId: string,
  clientId: string,
): Promise<DesignSessionResponse> {
  if (!deps.config.OPEN_DESIGN_URL) {
    throw conflict("The design workspace is not set up on this server");
  }
  const workspace = await ensureWorkspace(deps, user, clientId);
  const now = deps.clock.now();
  const token = newSecret();
  const session = await deps.prisma.designSession.create({
    data: {
      workspaceId: workspace.id,
      userId: user.id,
      sessionId,
      enterTokenHash: sha256(token),
      enterExpiresAt: new Date(now.getTime() + DESIGN_ENTER_WINDOW_MS),
      // Workspace settings, agents and installs are shared by every client: admins only. Checked
      // again against the role at every lookup (designScopeOf).
      admin: can(user.role, "design.manage"),
      expiresAt: new Date(now.getTime() + DESIGN_SESSION_MS),
      createdAt: now,
    },
  });
  const origin = designGatewayOrigin(deps.config);
  return {
    workspace: toDto(workspace),
    enterUrl: `${origin}${ENTER_PATH}?t=${encodeURIComponent(token)}`,
    expiresAt: session.expiresAt.toISOString(),
  };
}

/**
 * The gateway's side of the hand-over: the token is spent (it works once, inside its window) and
 * the cookie secret recorded. Returns what the gateway needs, or null when the token is no good.
 */
export async function enterDesignSession(
  deps: Pick<Deps, "prisma" | "clock">,
  token: string,
): Promise<{ cookieSecret: string; projectId: string } | null> {
  if (!SECRET_SHAPE.test(token)) return null;
  const now = deps.clock.now();
  const cookieSecret = newSecret();
  // One update, keyed on the unused hash: two frames racing with the same link spend it once.
  const spent = await deps.prisma.designSession.updateMany({
    where: { enterTokenHash: sha256(token), enterExpiresAt: { gt: now }, revokedAt: null },
    data: { enterTokenHash: null, cookieHash: sha256(cookieSecret), enteredAt: now },
  });
  if (spent.count === 0) return null;
  const session = await deps.prisma.designSession.findUnique({
    where: { cookieHash: sha256(cookieSecret) },
    select: { workspace: { select: { odProjectId: true } } },
  });
  if (!session) return null;
  return { cookieSecret, projectId: session.workspace.odProjectId };
}

/** What one live cookie opens. */
export interface DesignGrant {
  userId: string;
  projectId: string;
  admin: boolean;
  enteredAt: Date;
}

/**
 * The grant behind a cookie secret, or null when it opens nothing: no such session, spent or
 * revoked, past its time, its ENMO sign-in gone or expired, the account deactivated or without
 * design.use, or the client archived. `admin` holds only while the person is an admin now.
 */
export async function designGrantOf(
  deps: Pick<Deps, "prisma" | "clock">,
  cookieSecret: string,
): Promise<DesignGrant | null> {
  if (!SECRET_SHAPE.test(cookieSecret)) return null;
  const session = await deps.prisma.designSession.findUnique({
    where: { cookieHash: sha256(cookieSecret) },
    select: {
      userId: true,
      admin: true,
      expiresAt: true,
      revokedAt: true,
      enteredAt: true,
      enmoSession: { select: { expiresAt: true } },
      user: { select: { isActive: true, role: true } },
      workspace: { select: { odProjectId: true, client: { select: { archivedAt: true } } } },
    },
  });
  const now = deps.clock.now();
  if (!session || session.revokedAt || session.expiresAt <= now || !session.enteredAt) return null;
  if (session.enmoSession.expiresAt <= now) return null;
  if (!session.user.isActive || !can(session.user.role, "design.use")) return null;
  if (session.workspace.client.archivedAt) return null;
  return {
    userId: session.userId,
    projectId: session.workspace.odProjectId,
    admin: session.admin && can(session.user.role, "design.manage"),
    enteredAt: session.enteredAt,
  };
}

/** Ends the sessions behind these cookie secrets (the frame's "leave"). Idempotent. */
export async function leaveDesignSessions(
  deps: Pick<Deps, "prisma" | "clock">,
  cookieSecrets: readonly string[],
): Promise<void> {
  const hashes = cookieSecrets.filter((secret) => SECRET_SHAPE.test(secret)).map(sha256);
  if (hashes.length === 0) return;
  await deps.prisma.designSession.updateMany({
    where: { cookieHash: { in: hashes }, revokedAt: null },
    data: { revokedAt: deps.clock.now() },
  });
}
