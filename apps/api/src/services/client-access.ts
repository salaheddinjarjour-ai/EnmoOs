import { seesEveryClient, type ClientAccess, type Role } from "@enmo/shared";
import type { DbClient, DbTransaction, Prisma } from "@enmo/db";
import { notFound } from "../lib/errors";

/*
 * Which client projects a person sees (docs/ACCESS.md). An admin or manager sees every one, and so
 * does an Editor with clientAccess ALL; an Editor with CHOSEN sees only their own: one ClientMember
 * row each, for the projects they started and the ones an admin gave them. Someone else's project
 * answers "not found", as if it didn't exist, so its name never leaks through an error.
 */

/** The client projects a person sees: every one, or exactly these. */
export type ClientScope =
  { readonly all: true } | { readonly all: false; readonly ids: ReadonlySet<string> };

export const EVERY_CLIENT: ClientScope = { all: true };

export interface ScopedPerson {
  id: string;
  role: Role;
  /** Left out: someone the app acts for outside a request, held to nothing by it. */
  clientAccess?: ClientAccess;
}

export async function clientScopeOf(
  db: DbClient | DbTransaction,
  person: ScopedPerson,
): Promise<ClientScope> {
  if (seesEveryClient({ role: person.role, clientAccess: person.clientAccess ?? "ALL" })) {
    return EVERY_CLIENT;
  }
  const rows = await db.clientMember.findMany({
    where: { userId: person.id },
    select: { clientId: true },
  });
  return { all: false, ids: new Set(rows.map((row) => row.clientId)) };
}

export function seesClient(scope: ClientScope, clientId: string): boolean {
  return scope.all || scope.ids.has(clientId);
}

/** NOT_FOUND unless the person sees every one of these client projects. */
export function assertSeesClients(scope: ClientScope, clientIds: readonly string[]): void {
  if (scope.all) return;
  if (clientIds.some((id) => !scope.ids.has(id))) throw notFound("Client");
}

/**
 * A `clientId` filter for a list of one client's rows or of many: nothing for someone who sees
 * every project, else only theirs. Merge it with `AND` when the query already names a client.
 */
export function clientIdWhere(scope: ClientScope): { clientId?: { in: string[] } } {
  return scope.all ? {} : { clientId: { in: [...scope.ids] } };
}

/**
 * The client projects among `clientIds` that can be given to someone: they exist and aren't
 * archived. NOT_FOUND names the first that can't.
 */
export async function givableClients(
  db: DbClient | DbTransaction,
  clientIds: readonly string[],
): Promise<string[]> {
  const wanted = [...new Set(clientIds)];
  if (wanted.length === 0) return [];
  const found = await db.client.findMany({
    where: { id: { in: wanted }, archivedAt: null },
    select: { id: true },
  });
  if (found.length !== wanted.length) throw notFound("Client");
  return wanted;
}

/** The same for Client rows themselves. */
export function clientWhere(scope: ClientScope): Prisma.ClientWhereInput {
  return scope.all ? {} : { id: { in: [...scope.ids] } };
}

/** Who is asking, and the client projects they see: what a list narrows itself with. */
export interface Viewer {
  userId: string;
  scope: ClientScope;
}

export async function viewerOf(
  db: DbClient | DbTransaction,
  person: ScopedPerson,
): Promise<Viewer> {
  return { userId: person.id, scope: await clientScopeOf(db, person) };
}

/**
 * Whether a live event may go to the viewer. A thread's events go to whoever may open the thread
 * (the stream checks that when it starts); of the rest, someone limited to their own client
 * projects is sent those of their projects and the agency-wide ones that name nothing of anyone
 * else's. Hidden events only mean a page refetches a little later.
 */
export function eventVisible(
  viewer: Viewer,
  event: { channel: string; type: string; payload: unknown },
): boolean {
  if (viewer.scope.all || event.channel.startsWith("thread:")) return true;
  const payload = (event.payload ?? {}) as { clientId?: unknown; campaignId?: unknown };
  if (typeof payload.clientId === "string") return viewer.scope.ids.has(payload.clientId);
  switch (event.type) {
    // entity.updated says only which row changed: the page refetches its own, narrowed lists.
    case "budget.updated":
    case "resync":
    case "entity.updated":
      return true;
    case "alert":
    case "alert.resolved":
      return payload.campaignId === undefined || payload.campaignId === null;
    default:
      return false;
  }
}

/** Someone the app acts for outside a request: held to nothing. */
export const ANYONE: Viewer = { userId: "", scope: EVERY_CLIENT };

/**
 * `where` narrowed to the viewer's client projects, by the row's `clientId` (or the field named):
 * unchanged for someone who sees every project.
 */
export function withinScope<W extends object>(viewer: Viewer, where: W, field = "clientId"): W {
  if (viewer.scope.all) return where;
  return { AND: [where, { [field]: { in: [...viewer.scope.ids] } }] } as unknown as W;
}
