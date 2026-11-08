import { DesignSessionResponse, IdParams } from "@enmo/shared";
import { currentUser } from "../plugins/auth";
import { requireCap } from "../plugins/rbac";
import { rateLimitGuard } from "../plugins/security";
import { openDesignSession } from "../services/design";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * The Design workspace (services/design.ts):
 *   POST /clients/:id/design/session   design.use   the client's project (made on first use, the
 *                                                   brand written in) and a one-time way into it
 * Whether the workspace exists on this server is in GET /capabilities (design.available).
 * Each opening is a row and a call to the design server, so one person may open it
 * DESIGN_OPENS_PER_HOUR times an hour: far more than reloading a page ever needs.
 */

export const DESIGN_OPENS_PER_HOUR = 120;

export const designRoutes: RouteModule = (app) => {
  const { deps } = app;
  const openRateLimit = rateLimitGuard(
    app,
    [
      {
        max: DESIGN_OPENS_PER_HOUR,
        timeWindowMs: 60 * 60_000,
        keyGenerator: (request) => `design:${request.user?.id ?? ""}`,
      },
    ],
    (seconds) => `The workspace was opened too often. Try again in ${seconds}s.`,
  );

  app.post(
    "/clients/:id/design/session",
    {
      onRequest: requireCap("design.use"),
      preHandler: openRateLimit,
      schema: { params: IdParams, response: { 201: DesignSessionResponse } },
    },
    async (request, reply) => {
      const session = await openDesignSession(
        deps,
        serviceUserOf(request),
        currentUser(request).sessionId,
        request.params.id,
      );
      return reply.status(201).send(session);
    },
  );
};
