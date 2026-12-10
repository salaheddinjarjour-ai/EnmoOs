import {
  ConversationDto,
  ConversationListQuery,
  ConversationListResponse,
  IdParams,
  ImproveRequest,
  ImproveResponse,
  StartConversationRequest,
  StartConversationResponse,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { rateLimitGuard } from "../plugins/security";
import { getConversation, listConversations, startConversation } from "../services/conversations";
import { improveRequest } from "../services/read-message";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * A client's conversations (services/conversations.ts):
 *   GET  /conversations?clientId=  campaigns.read    its quick conversations and campaign chats
 *   GET  /conversations/:id        campaigns.read    one of them, by thread id
 *   POST /conversations            campaigns.create  the first message of a new one. 201 with the
 *                                                    conversation, or 200 with the one question to
 *                                                    ask when the words could mean either
 *   POST /conversations/improve    campaigns.create  a rough note as a clear request, to read and
 *                                                    change before sending; nothing is stored
 * Starting one can spend the agents' budget and render credit, so it takes the capability that
 * starts a brief.
 */

/** A person rewriting a note several times over is fine; a script isn't. */
const IMPROVES_PER_HOUR = 60;

export const conversationsRoutes: RouteModule = (app) => {
  const { deps } = app;
  const improveRateLimit = rateLimitGuard(
    app,
    [
      {
        max: IMPROVES_PER_HOUR,
        timeWindowMs: 60 * 60_000,
        keyGenerator: (request) => `improve:${request.user?.id ?? ""}`,
      },
    ],
    (seconds) => `You've improved a lot of requests this hour. Try again in ${seconds}s.`,
  );

  app.post(
    "/conversations/improve",
    {
      config: { clients: "fields" },
      onRequest: requireCap("campaigns.create"),
      preHandler: improveRateLimit,
      schema: { body: ImproveRequest, response: { 200: ImproveResponse } },
    },
    (request) => improveRequest(deps, serviceUserOf(request), request.body),
  );

  app.get(
    "/conversations",
    {
      config: { clients: "fields" },
      onRequest: requireCap("campaigns.read"),
      schema: { querystring: ConversationListQuery, response: { 200: ConversationListResponse } },
    },
    async (request) => ({ items: await listConversations(deps, request.query.clientId) }),
  );

  app.get(
    "/conversations/:id",
    {
      onRequest: requireCap("campaigns.read"),
      schema: { params: IdParams, response: { 200: ConversationDto } },
    },
    (request) => getConversation(deps, request.params.id),
  );

  app.post(
    "/conversations",
    {
      config: { clients: "fields" },
      onRequest: requireCap("campaigns.create"),
      schema: {
        body: StartConversationRequest,
        response: { 200: StartConversationResponse, 201: StartConversationResponse },
      },
    },
    async (request, reply) => {
      const started = await startConversation(deps, serviceUserOf(request), request.body);
      return reply.status(started.conversation ? 201 : 200).send(started);
    },
  );
};
