import { ProviderUsageDto, ProviderUsageQuery } from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { getProviderUsage } from "../services/provider-usage";
import type { RouteModule } from "../types";

/*
 * Provider usage (Phase 2, unit I): what each provider was used for over the last `days` (30 by
 * default), counted from the system's own records.
 *   GET /provider-usage   budget.read
 */
export const providerUsageRoutes: RouteModule = (app) => {
  app.get(
    "/provider-usage",
    {
      config: { clients: "none" },
      onRequest: requireCap("budget.read"),
      schema: { querystring: ProviderUsageQuery, response: { 200: ProviderUsageDto } },
    },
    (request) => getProviderUsage(app.deps, request.query.days),
  );
};
