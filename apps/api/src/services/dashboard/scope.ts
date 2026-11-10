import type { Prisma } from "@enmo/db";
import type { DashboardQuery } from "@enmo/shared";

/*
 * What a dashboard read covers (DESIGN §E "dashboard"): the client its ?clientId names, or every
 * active one; an archived client is never shown, even by id (as GET /clients leaves it out).
 * Work in flight (the kanban, alerts) also leaves out archived campaigns, as GET /posts does; the
 * learning and growth history keeps them, since what they published and learned still happened.
 */

export function clientScope(query: DashboardQuery): Prisma.ClientWhereInput {
  return query.clientId ? { id: query.clientId, archivedAt: null } : { archivedAt: null };
}

/** Every post of the clients in scope, whatever became of its campaign. */
export function postHistoryScope(query: DashboardQuery): Prisma.PostWhereInput {
  return { client: clientScope(query) };
}

/** Posts of the clients in scope whose campaign isn't archived. */
export function postInFlightScope(query: DashboardQuery): Prisma.PostWhereInput {
  return { client: clientScope(query), campaign: { status: { not: "ARCHIVED" } } };
}

/** Campaigns of the clients in scope that aren't archived. */
export function campaignInFlightScope(query: DashboardQuery): Prisma.CampaignWhereInput {
  return { status: { not: "ARCHIVED" }, client: { is: clientScope(query) } };
}

/**
 * campaignInFlightScope, plus, over every client, the campaigns whose brief hasn't named a client
 * yet: an intake can fail before it does.
 */
export function briefInFlightScope(query: DashboardQuery): Prisma.CampaignWhereInput {
  if (query.clientId) return campaignInFlightScope(query);
  return {
    status: { not: "ARCHIVED" },
    OR: [{ clientId: null }, { client: { is: clientScope(query) } }],
  };
}
