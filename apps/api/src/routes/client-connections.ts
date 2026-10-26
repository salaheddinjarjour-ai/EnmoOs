import { ClientConnections, IdParams, UpdateClientConnectionsRequest } from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { getClientConnections, replaceClientConnections } from "../services/client-connections";
import type { RouteModule } from "../types";
import { actorOf } from "./clients";

/*
 * A client's ids at reserved services (Phase 2, unit J):
 *   GET /clients/:id/connections   clients.read
 *   PUT /clients/:id/connections   clientProfile.write (replaces the whole object)
 */
export const clientConnectionsRoutes: RouteModule = (app) => {
  const { prisma } = app.deps;

  app.get(
    "/clients/:id/connections",
    {
      onRequest: requireCap("clients.read"),
      schema: { params: IdParams, response: { 200: ClientConnections } },
    },
    (request) => getClientConnections(prisma, request.params.id),
  );

  app.put(
    "/clients/:id/connections",
    {
      onRequest: requireCap("clientProfile.write"),
      schema: {
        params: IdParams,
        body: UpdateClientConnectionsRequest,
        response: { 200: ClientConnections },
      },
    },
    (request) =>
      replaceClientConnections(prisma, request.params.id, request.body, actorOf(request)),
  );
};
