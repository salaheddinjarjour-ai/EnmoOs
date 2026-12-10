import {
  HealthAcknowledgeBody,
  HealthListResponse,
  HealthQuery,
  HealthUnacknowledgeBody,
  QueueReportDto,
  SystemEventListQuery,
  SystemEventListResponse,
  SystemOverviewDto,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  acknowledgeHealthItem,
  describeSystem,
  listHealth,
  unacknowledgeHealthItem,
} from "../services/health/health";
import { describeQueues } from "../services/health/queues-report";
import { listSystemEvents } from "../services/health/system-events";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * The health list and how the server itself is doing (Fixer phase 0, no AI). Every route reads,
 * except the two that set an item aside or bring it back.
 *   GET  /system/health                dashboard.read      what is stopped or wrong (?clientId,
 *                                                          ?campaignId); settings are added for
 *                                                          integrations.read, the server's own
 *                                                          faults for audit.read
 *   POST /system/health/acknowledge    tasks.resolveEscalation  set an item aside {id, fingerprint}
 *   POST /system/health/unacknowledge  tasks.resolveEscalation  bring it back {id}
 *   GET  /system/overview              integrations.read   the build, its start, every setting
 *                                                          (values only for the harmless ones)
 *   GET  /system/queues                audit.read          the queues and timed jobs
 *   GET  /system/events                audit.read          starts, server errors, failed jobs
 *
 * No capability is new: setting an item aside goes with dealing with stopped work
 * (tasks.resolveEscalation: Manager, Admin) and the server's own records with reading the audit
 * log (audit.read: Admin). A web app from before this change refuses a session that lists a
 * capability it does not know, so adding one would lock people out for the length of a deploy.
 */
export const systemRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/system/health",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("dashboard.read"),
      schema: { querystring: HealthQuery, response: { 200: HealthListResponse } },
    },
    (request) => listHealth(deps, serviceUserOf(request), request.query),
  );

  app.post(
    "/system/health/acknowledge",
    {
      onRequest: requireCap("tasks.resolveEscalation"),
      schema: { body: HealthAcknowledgeBody, response: { 200: HealthListResponse } },
    },
    (request) => acknowledgeHealthItem(deps, serviceUserOf(request), request.body),
  );

  app.post(
    "/system/health/unacknowledge",
    {
      onRequest: requireCap("tasks.resolveEscalation"),
      schema: { body: HealthUnacknowledgeBody, response: { 200: HealthListResponse } },
    },
    (request) => unacknowledgeHealthItem(deps, serviceUserOf(request), request.body.id),
  );

  app.get(
    "/system/overview",
    {
      onRequest: requireCap("integrations.read"),
      schema: { response: { 200: SystemOverviewDto } },
    },
    () => describeSystem(deps),
  );

  app.get(
    "/system/queues",
    {
      onRequest: requireCap("audit.read"),
      schema: { response: { 200: QueueReportDto } },
    },
    () => describeQueues(deps),
  );

  app.get(
    "/system/events",
    {
      onRequest: requireCap("audit.read"),
      schema: { querystring: SystemEventListQuery, response: { 200: SystemEventListResponse } },
    },
    (request) => listSystemEvents(deps, request.query),
  );
};
