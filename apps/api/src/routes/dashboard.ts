import {
  AlertListResponse,
  AnalyzeClientBody,
  AnalyzeClientResponse,
  DashboardQuery,
  GrowthDto,
  IdParams,
  LearningListQuery,
  LearningListResponse,
  PipelineDto,
} from "@enmo/shared";
import { analyzeClient } from "../learning/analyst";
import { requireCap } from "../plugins/rbac";
import { listAlerts } from "../services/dashboard/alerts";
import { getGrowth } from "../services/dashboard/growth";
import { listLearnings } from "../services/dashboard/learnings";
import { getPipeline } from "../services/dashboard/pipeline";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * The Command Center's data (DESIGN §E "dashboard", §F "Growth dashboard v1"). Each read covers one
 * client with ?clientId, or every active client without it.
 *   GET  /dashboard/pipeline     dashboard.read  the seven kanban columns with their newest cards
 *   GET  /dashboard/alerts       dashboard.read  what needs a person now, newest first
 *   GET  /dashboard/learnings    dashboard.read  the LearningLog feed, newest first (?cursor&limit)
 *   GET  /dashboard/growth       dashboard.read  the North Star tiles and the weekly score series
 *   POST /clients/:id/analyze    analyst.run     the weekly Analyst now ({weekOf?}); 200 when it
 *                                                ran or had nothing to analyse, 202 when queued
 */
export const dashboardRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/dashboard/pipeline",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("dashboard.read"),
      schema: { querystring: DashboardQuery, response: { 200: PipelineDto } },
    },
    (request) => getPipeline(deps, serviceUserOf(request), request.query),
  );

  app.get(
    "/dashboard/alerts",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("dashboard.read"),
      schema: { querystring: DashboardQuery, response: { 200: AlertListResponse } },
    },
    (request) => listAlerts(deps, serviceUserOf(request), request.query),
  );

  app.get(
    "/dashboard/learnings",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("dashboard.read"),
      schema: { querystring: LearningListQuery, response: { 200: LearningListResponse } },
    },
    (request) => listLearnings(deps, serviceUserOf(request), request.query),
  );

  app.get(
    "/dashboard/growth",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("dashboard.read"),
      schema: { querystring: DashboardQuery, response: { 200: GrowthDto } },
    },
    (request) => getGrowth(deps, serviceUserOf(request), request.query),
  );

  app.post(
    "/clients/:id/analyze",
    {
      onRequest: requireCap("analyst.run"),
      // weekOf is optional, so the whole body may be too: Fastify reads a POST without one as
      // null, an empty JSON body as undefined.
      schema: {
        params: IdParams,
        body: AnalyzeClientBody.nullish(),
        response: { 200: AnalyzeClientResponse, 202: AnalyzeClientResponse },
      },
    },
    async (request, reply) => {
      const result = await analyzeClient(
        deps,
        serviceUserOf(request),
        request.params.id,
        request.body ?? {},
      );
      return reply.status(result.status === "queued" ? 202 : 200).send(result);
    },
  );
};
