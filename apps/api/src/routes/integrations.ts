import { IntegrationsResponse } from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { describeIntegrations } from "../services/integrations";
import type { RouteModule } from "../types";

/*
 * Integrations (Phase 2, unit J): every outside service and whether the server has its settings.
 *   GET /integrations   integrations.read
 * Reports presence only, never a value (see services/integrations.ts).
 */
export const integrationsRoutes: RouteModule = (app) => {
  app.get(
    "/integrations",
    {
      onRequest: requireCap("integrations.read"),
      schema: { response: { 200: IntegrationsResponse } },
    },
    () => describeIntegrations(app.deps),
  );
};
