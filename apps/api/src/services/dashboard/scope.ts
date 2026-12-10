import type { Prisma } from "@enmo/db";
import type { DashboardQuery } from "@enmo/shared";
import { ANYONE, type Viewer } from "../client-access";

/*
 * What a dashboard read covers (DESIGN §E "dashboard"): the client its ?clientId names, or every
 * active one the person sees (services/client-access.ts); an archived client is never shown, even
 * by id (as GET /clients leaves it out). Work in flight (the kanban, alerts) also leaves out
 * archived campaigns, as GET /posts does; the learning and growth history keeps them, since what
 * they published and learned still happened.
 */

/** A dashboard query and who reads it; without a viewer it covers every client project. */
export type ScopedQuery = Pick<DashboardQuery, "clientId"> & { viewer?: Viewer };

export function clientScope(query: ScopedQuery): Prisma.ClientWhereInput {
  const { scope } = query.viewer ?? ANYONE;
  const own: Prisma.ClientWhereInput = scope.all ? {} : { id: { in: [...scope.ids] } };
  return query.clientId
    ? { AND: [{ id: query.clientId, archivedAt: null }, own] }
    : { archivedAt: null, ...own };
}

/** Every post of the clients in scope, whatever became of its campaign. */
export function postHistoryScope(query: ScopedQuery): Prisma.PostWhereInput {
  return { client: clientScope(query) };
}

/** Posts of the clients in scope whose campaign isn't archived. */
export function postInFlightScope(query: ScopedQuery): Prisma.PostWhereInput {
  return { client: clientScope(query), campaign: { status: { not: "ARCHIVED" } } };
}

/** Campaigns of the clients in scope that aren't archived. */
export function campaignInFlightScope(query: ScopedQuery): Prisma.CampaignWhereInput {
  return { status: { not: "ARCHIVED" }, client: { is: clientScope(query) } };
}

/**
 * campaignInFlightScope, plus, over every client, the campaigns whose brief hasn't named a client
 * yet: an intake can fail before it does. Someone limited to their own projects sees only theirs.
 */
export function briefInFlightScope(query: ScopedQuery): Prisma.CampaignWhereInput {
  if (query.clientId) return campaignInFlightScope(query);
  const viewer = query.viewer ?? ANYONE;
  const unnamed: Prisma.CampaignWhereInput = viewer.scope.all
    ? { clientId: null }
    : { clientId: null, createdById: viewer.userId };
  return {
    status: { not: "ARCHIVED" },
    OR: [unnamed, { client: { is: clientScope(query) } }],
  };
}
