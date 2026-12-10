import { ResultsQuery, ResultsResponse } from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { getResults } from "../services/results";
import type { RouteModule } from "../types";

/*
 * Results (Phase 2, unit E): how one client's posts published in a range of its days did.
 *   GET /results?clientId&from&to   reports.read   the posts, totals, breakdowns, best and worst
 * Read-only; the numbers come from the metrics already captured (services/results.ts).
 */
export const resultsRoutes: RouteModule = (app) => {
  app.get(
    "/results",
    {
      config: { clients: "fields" },
      onRequest: requireCap("reports.read"),
      schema: { querystring: ResultsQuery, response: { 200: ResultsResponse } },
    },
    (request) => getResults(app.deps, request.query),
  );
};
