import {
  CreateMediaPlanRequest,
  IdParams,
  MediaPlanDto,
  MediaPlanListQuery,
  MediaPlanListResponse,
  ReviseMediaPlanRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  approveMediaPlan,
  getMediaPlan,
  listMediaPlans,
  requestMediaPlan,
  reviseMediaPlan,
} from "../services/media-plans";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * The Media Buyer's advisory media plans (Phase 2, unit H):
 *   GET  /media-plans              mediaPlans.read     newest first, filtered
 *   GET  /media-plans/:id          mediaPlans.read
 *   POST /media-plans              mediaPlans.request  asks for the campaign's next version (202)
 *   POST /media-plans/:id/approve  mediaPlans.approve  not the person who asked for it
 *   POST /media-plans/:id/revise   mediaPlans.approve  sends it back with feedback: the next version (202)
 * Nothing here reaches an ad platform. A person applies an approved plan by hand.
 */
export const mediaPlansRoutes: RouteModule = (app) => {
  app.get(
    "/media-plans",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("mediaPlans.read"),
      schema: { querystring: MediaPlanListQuery, response: { 200: MediaPlanListResponse } },
    },
    async (request) => ({
      items: await listMediaPlans(app.deps, request.query, await viewer(request)),
    }),
  );

  app.get(
    "/media-plans/:id",
    {
      onRequest: requireCap("mediaPlans.read"),
      schema: { params: IdParams, response: { 200: MediaPlanDto } },
    },
    (request) => getMediaPlan(app.deps, request.params.id),
  );

  app.post(
    "/media-plans",
    {
      config: { clients: "fields" },
      onRequest: requireCap("mediaPlans.request"),
      schema: { body: CreateMediaPlanRequest, response: { 202: MediaPlanDto } },
    },
    async (request, reply) =>
      reply
        .status(202)
        .send(await requestMediaPlan(app.deps, serviceUserOf(request), request.body)),
  );

  app.post(
    "/media-plans/:id/approve",
    {
      onRequest: requireCap("mediaPlans.approve"),
      schema: { params: IdParams, response: { 200: MediaPlanDto } },
    },
    (request) => approveMediaPlan(app.deps, serviceUserOf(request), request.params.id),
  );

  app.post(
    "/media-plans/:id/revise",
    {
      onRequest: requireCap("mediaPlans.approve"),
      schema: {
        params: IdParams,
        body: ReviseMediaPlanRequest,
        response: { 202: MediaPlanDto },
      },
    },
    async (request, reply) =>
      reply
        .status(202)
        .send(
          await reviseMediaPlan(app.deps, serviceUserOf(request), request.params.id, request.body),
        ),
  );
};
