import type { DbClient, DbTransaction } from "@enmo/db";
import { AUDIT_ACTIONS, can, type ClientDto, type Role, type SessionResponse } from "@enmo/shared";
import { AppError, conflict, forbidden, notFound } from "../lib/errors";
import { newestEventId } from "../realtime/sse";
import { auditChange, clientEntity, toClientDto, type Actor } from "./clients";
import { toSessionResponse, USER_DTO_SELECT } from "./users";
import { ANYONE, withinScope, type Viewer } from "./client-access";

/*
 * Client setup (full experience plan, milestone 2). Every signed-in member may create a client.
 * A client created through the guided path starts "in setup": its creator adds what they know
 * (files, a website), reads the profile the onboarding agent proposes with its sources, and opens
 * the project. Until then no creative work starts for it.
 *
 * Shaping a client's profile is otherwise a manager's job (clientProfile.write). The one exception
 * lives here: the person who created a client may shape it while its setup is open, and only
 * then. Once the project is open the exception is gone, so creating a client never becomes a way
 * to edit clients in general.
 */

type Db = DbClient | DbTransaction;

/** The signed-in person, as far as these rules need to know them. */
export interface SetupUser {
  id: string;
  role: Role;
}

/**
 * Holds the client's row until the transaction ends, so "may this person shape it" and "open the
 * project" cannot interleave: whichever comes second sees what the first one did.
 */
export async function lockClient(tx: DbTransaction, clientId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Client" WHERE id = ${clientId} FOR NO KEY UPDATE`;
}

/**
 * Refuses creative work for a client that is still in setup (409), by whatever door it comes:
 * a brief, clips from its footage. Unknown and archived clients are the caller's to refuse.
 */
export async function assertClientOpen(db: Db, clientId: string): Promise<void> {
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { inSetup: true, name: true },
  });
  if (client?.inSetup) {
    throw conflict(`Finish setting up ${client.name} first: open its project, then brief it.`, {
      reason: "CLIENT_IN_SETUP",
    });
  }
}

/**
 * The clients a brief may be for: active, and out of setup. The Manager chooses among these when
 * a brief names no client, so a client in setup can never be picked for it.
 */
export function briefableClients(db: Db, viewer: Viewer = ANYONE) {
  return db.client.findMany({
    where: withinScope(viewer, { archivedAt: null, inSetup: false }, "id"),
    orderBy: { name: "asc" },
    select: { id: true, name: true, enabledPlatforms: true },
  });
}

/** How many clients someone without clients.write may start in an hour. */
export const CLIENT_CREATE_HOURLY = 10;
const HOUR_MS = 3_600_000;

/**
 * Starting a client reads its website and queues a profile run, which costs. A manager's judgement
 * is the limit for managers; everyone else gets a generous hourly one.
 */
export async function assertMayCreateAnother(db: Db, user: SetupUser, now: Date): Promise<void> {
  if (can(user.role, "clients.write")) return;
  const recent = await db.client.count({
    where: { createdById: user.id, createdAt: { gte: new Date(now.getTime() - HOUR_MS) } },
  });
  if (recent >= CLIENT_CREATE_HOURLY) {
    throw new AppError(
      "RATE_LIMITED",
      `You've started ${CLIENT_CREATE_HOURLY} client projects this hour. Please try again in a while, or ask a manager.`,
    );
  }
}

/**
 * Lets `user` change this client's profile, or throws: 404 for an unknown client, 409 for an
 * archived one, 403 unless they hold clientProfile.write or created the client and its setup is
 * still open.
 */
export async function assertMayShapeProfile(
  db: Db,
  user: SetupUser,
  clientId: string,
): Promise<void> {
  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { archivedAt: true, inSetup: true, createdById: true },
  });
  if (!client) throw notFound("Client");
  if (client.archivedAt) throw conflict("This client is archived and can no longer be changed");
  if (can(user.role, "clientProfile.write")) return;
  if (client.inSetup && client.createdById === user.id) return;
  throw forbidden(
    client.createdById === user.id
      ? "This client's setup is finished. A manager or an admin changes its profile from here."
      : "Only a manager, an admin or the person setting this client up can change its profile.",
  );
}

/**
 * Opens the project: the client leaves setup and creative work can start for it. Idempotent, so a
 * second press of the button (or two people) is not an error. Whoever may shape the profile may
 * open the project, with or without an accepted profile: a name is enough to begin.
 */
export async function completeClientSetup(
  db: DbClient,
  clientId: string,
  user: SetupUser,
  actor: Actor,
): Promise<ClientDto> {
  return db.$transaction(async (tx) => {
    // Locked first: an accept that is in flight finishes before the project opens, or starts after
    // and is judged against the open project.
    await lockClient(tx, clientId);
    const before = await tx.client.findUnique({
      where: { id: clientId },
      select: { inSetup: true, archivedAt: true },
    });
    if (!before) throw notFound("Client");
    // Already open: nothing to do, and nothing to check (the creator's exception ended with it).
    if (!before.inSetup && !before.archivedAt) {
      return toClientDto(await tx.client.findUniqueOrThrow({ where: { id: clientId } }));
    }
    await assertMayShapeProfile(tx, user, clientId);
    const row = await tx.client.update({ where: { id: clientId }, data: { inSetup: false } });
    await auditChange(tx, actor, AUDIT_ACTIONS.clientSetupComplete, clientEntity(clientId), {
      name: row.name,
    });
    return toClientDto(row);
  });
}

/**
 * The client's website, set or cleared by whoever may shape its profile (during setup, its
 * creator). The onboarding agent reads it on its next run.
 */
export async function setClientWebsite(
  db: DbClient,
  clientId: string,
  website: string | null,
  user: SetupUser,
  actor: Actor,
): Promise<ClientDto> {
  return db.$transaction(async (tx) => {
    await lockClient(tx, clientId);
    await assertMayShapeProfile(tx, user, clientId);
    const row = await tx.client.update({ where: { id: clientId }, data: { website } });
    await auditChange(tx, actor, AUDIT_ACTIONS.clientUpdate, clientEntity(clientId), {
      fields: ["website"],
    });
    return toClientDto(row);
  });
}

/**
 * The person has been through the first sign-in prompt (they created a client, opened an
 * existing project, or chose to skip it): it is not shown again. Idempotent.
 */
export async function markWelcomed(
  db: DbClient,
  userId: string,
  now: Date,
): Promise<SessionResponse> {
  await db.user.updateMany({ where: { id: userId, welcomedAt: null }, data: { welcomedAt: now } });
  const user = await db.user.findUnique({ where: { id: userId }, select: USER_DTO_SELECT });
  if (!user) throw notFound("User");
  return toSessionResponse(user, await newestEventId(db));
}
