import {
  ConversationDto,
  ConversationListQuery,
  ConversationListResponse,
  IdParams,
  StartConversationRequest,
  StartConversationResponse,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { getConversation, listConversations, startConversation } from "../services/conversations";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * A client's conversations (services/conversations.ts):
 *   GET  /conversations?clientId=  campaigns.read    its quick conversations and campaign chats
 *   GET  /conversations/:id        campaigns.read    one of them, by thread id
 *   POST /conversations            campaigns.create  the first message of a new one. 201 with the
 *                                                    conversation, or 200 with the one question to
 *                                                    ask when the words could mean either
 * Starting one can spend the agents' budget and render credit, so it takes the capability that
 * starts a brief.
 */
export const conversationsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/conversations",
    {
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
