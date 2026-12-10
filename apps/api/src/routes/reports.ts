import {
  CreateReportRequest,
  IdParams,
  ReportDto,
  ReportListQuery,
  ReportListResponse,
  UpdateReportRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { getReport, listReports, requestReport, updateReport } from "../services/reports";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * Client reports, the team's side (Phase 2, unit E):
 *   GET   /reports        reports.read    newest period first, filtered
 *   GET   /reports/:id    reports.read
 *   POST  /reports        reports.manage  makes (or refreshes) a period's draft and queues its build
 *   PATCH /reports/:id    reports.manage  edit the title and summary, mark it ready or sent
 * The link a client opens is made with POST /share-links (kind REPORT); its public side is
 * routes/public-report.ts.
 */
export const reportsRoutes: RouteModule = (app) => {
  app.get(
    "/reports",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("reports.read"),
      schema: { querystring: ReportListQuery, response: { 200: ReportListResponse } },
    },
    async (request) => ({
      items: await listReports(app.deps, request.query, await viewer(request)),
    }),
  );

  app.get(
    "/reports/:id",
    {
      onRequest: requireCap("reports.read"),
      schema: { params: IdParams, response: { 200: ReportDto } },
    },
    (request) => getReport(app.deps, request.params.id),
  );

  app.post(
    "/reports",
    {
      onRequest: requireCap("reports.manage"),
      schema: { body: CreateReportRequest, response: { 202: ReportDto } },
    },
    async (request, reply) =>
      reply.status(202).send(await requestReport(app.deps, serviceUserOf(request), request.body)),
  );

  app.patch(
    "/reports/:id",
    {
      onRequest: requireCap("reports.manage"),
      schema: { params: IdParams, body: UpdateReportRequest, response: { 200: ReportDto } },
    },
    (request) => updateReport(app.deps, serviceUserOf(request), request.params.id, request.body),
  );
};
