import {
  CampaignActivityResponse,
  CampaignDto,
  CampaignListQuery,
  CampaignListResponse,
  CampaignResultsResponse,
  CreateCampaignRequest,
  IdParams,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  archiveCampaign,
  createCampaignFromMessage,
  getCampaign,
  listCampaigns,
} from "../services/campaigns";
import { getCampaignActivity, getCampaignResults } from "../services/campaign-record";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * Campaigns (DESIGN §E "campaigns and chat"):
 *   GET  /campaigns              campaigns.read     newest first, ?clientId&status
 *   POST /campaigns              campaigns.create   opens the campaign + thread; intake runs async
 *   GET  /campaigns/:id          campaigns.read
 *   POST /campaigns/:id/archive  campaigns.archive  stops further spend; idempotent
 *   GET  /campaigns/:id/results  campaigns.read     what each agent produced, from stored outputs
 *   GET  /campaigns/:id/activity campaigns.read     what happened, oldest first, from stored rows
 * (GET /campaigns/:id/tasks lives in agent-tasks.ts.)
 */
export const campaignsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/campaigns",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("campaigns.read"),
      schema: { querystring: CampaignListQuery, response: { 200: CampaignListResponse } },
    },
    async (request) => ({
      items: await listCampaigns(deps, request.query, await viewer(request)),
    }),
  );

  app.post(
    "/campaigns",
    {
      config: { clients: "fields" },
      onRequest: requireCap("campaigns.create"),
      schema: { body: CreateCampaignRequest, response: { 201: CampaignDto } },
    },
    async (request, reply) => {
      const campaign = await createCampaignFromMessage(deps, serviceUserOf(request), request.body);
      return reply.status(201).send(campaign);
    },
  );

  app.get(
    "/campaigns/:id",
    {
      onRequest: requireCap("campaigns.read"),
      schema: { params: IdParams, response: { 200: CampaignDto } },
    },
    (request) => getCampaign(deps, request.params.id),
  );

  app.post(
    "/campaigns/:id/archive",
    {
      onRequest: requireCap("campaigns.archive"),
      schema: { params: IdParams, response: { 200: CampaignDto } },
    },
    (request) => archiveCampaign(deps, serviceUserOf(request), request.params.id),
  );

  app.get(
    "/campaigns/:id/results",
    {
      onRequest: requireCap("campaigns.read"),
      schema: { params: IdParams, response: { 200: CampaignResultsResponse } },
    },
    (request) => getCampaignResults(deps, request.params.id),
  );

  app.get(
    "/campaigns/:id/activity",
    {
      onRequest: requireCap("campaigns.read"),
      schema: { params: IdParams, response: { 200: CampaignActivityResponse } },
    },
    (request) => getCampaignActivity(deps, request.params.id),
  );
};
