import {
  ApproveScheduleBody,
  ApproveScheduleResponse,
  ChangeScheduleBody,
  IdParams,
  SCHEDULE_APPROVE_CAPABILITY,
  SchedulePlanQuery,
  SchedulePlanResponse,
  ScheduleProposalDto,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  approveScheduleProposals,
  changeScheduleProposal,
  getSchedulePlan,
} from "../services/schedule-plan";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * The publishing plan (full experience plan, milestone 7; services/schedule-plan.ts):
 *   GET  /schedule-proposals?clientId&campaignId   calendar.read       waiting and approved times,
 *                                                                       and the publishing checks
 *   POST /schedule-proposals/approve {ids}          publish.reschedule  each one approved or refused
 *   POST /schedule-proposals/:id/change             publish.reschedule  another time, a new version
 */
export const scheduleProposalsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/schedule-proposals",
    {
      config: { clients: "fields" },
      onRequest: requireCap("calendar.read"),
      schema: { querystring: SchedulePlanQuery, response: { 200: SchedulePlanResponse } },
    },
    (request) => getSchedulePlan(deps, request.query),
  );

  app.post(
    "/schedule-proposals/approve",
    {
      onRequest: requireCap(SCHEDULE_APPROVE_CAPABILITY),
      schema: { body: ApproveScheduleBody, response: { 200: ApproveScheduleResponse } },
    },
    (request) => approveScheduleProposals(deps, serviceUserOf(request), request.body.ids),
  );

  app.post(
    "/schedule-proposals/:id/change",
    {
      onRequest: requireCap(SCHEDULE_APPROVE_CAPABILITY),
      schema: {
        params: IdParams,
        body: ChangeScheduleBody,
        response: { 200: ScheduleProposalDto },
      },
    },
    (request) =>
      changeScheduleProposal(deps, serviceUserOf(request), request.params.id, request.body),
  );
};
