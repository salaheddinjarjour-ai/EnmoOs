import { PublicReportParams, PublicReportResponse } from "@enmo/shared";
import { getPublicReport } from "../services/reports";
import type { RouteModule } from "../types";
import { PUBLIC_ROUTE, publicLinkGuard } from "./public-links";

/*
 * A report as the client reads it (Phase 2, unit E). No session: the token in the path is the
 * whole credential, and an unknown, expired, revoked or wrong-kind one gets the same 404
 * (resolveShareLink), as does a report that is still a draft.
 *   GET /public/report/:token   the approved summary, the client's numbers and its top posts
 */
export const publicReportRoutes: RouteModule = (app) => {
  const guard = publicLinkGuard(app);

  app.get(
    "/public/report/:token",
    {
      config: PUBLIC_ROUTE,
      preHandler: guard,
      schema: { params: PublicReportParams, response: { 200: PublicReportResponse } },
    },
    (request) => getPublicReport(app.deps, request.params.token),
  );
};
