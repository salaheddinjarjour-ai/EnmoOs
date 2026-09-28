import {
  AgentLiveAttemptListResponse,
  AgentRunDto,
  AgentRunListQuery,
  AgentRunListResponse,
  IdParams,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { getAgentRun, listCampaignLiveAttempts, listCampaignRuns } from "../services/agent-runs";
import type { RouteModule } from "../types";

/*
 * What the agents think and write (the activity drawer, DESIGN §G):
 *   GET /campaigns/:id/agent-runs?agent=  campaigns.read  stored attempts, oldest first
 *   GET /agent-runs/:id                   campaigns.read  one attempt: thinking, reply, input
 *   GET /campaigns/:id/agent-streams      campaigns.read  attempts being written right now
 */
export const agentRunsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/campaigns/:id/agent-runs",
    {
      onRequest: requireCap("campaigns.read"),
      schema: {
        params: IdParams,
        querystring: AgentRunListQuery,
        response: { 200: AgentRunListResponse },
      },
    },
    async (request) => ({
      items: await listCampaignRuns(deps, request.params.id, request.query.agent),
    }),
  );

  app.get(
    "/agent-runs/:id",
    {
      onRequest: requireCap("campaigns.read"),
      schema: { params: IdParams, response: { 200: AgentRunDto } },
    },
    (request) => getAgentRun(deps, request.params.id),
  );

  app.get(
    "/campaigns/:id/agent-streams",
    {
      onRequest: requireCap("campaigns.read"),
      schema: { params: IdParams, response: { 200: AgentLiveAttemptListResponse } },
    },
    async (request) => ({ items: await listCampaignLiveAttempts(deps, request.params.id) }),
  );
};
