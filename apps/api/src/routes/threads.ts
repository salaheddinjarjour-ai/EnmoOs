import {
  ChatMessageDto,
  ChooseIntentRequest,
  ChooseIntentResponse,
  IdParams,
  PostMessageRequest,
  ThreadMessagesQuery,
  ThreadMessagesResponse,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { listMessages } from "../services/campaigns";
import { chooseIntent, postMessage } from "../services/conversations";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * Chat threads (DESIGN §E "campaigns and chat"):
 *   GET  /threads/:id/messages   campaigns.read  oldest first; ?after=<message id> (exclusive)
 *   POST /threads/:id/messages   chat.post       stores the user's turn; the Manager answers async.
 *                                                A quick conversation acts on it at once
 *                                                (services/conversations.ts)
 *   POST /threads/:id/intent     chat.post       the answer to "one image, or a campaign?"
 */
export const threadsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/threads/:id/messages",
    {
      onRequest: requireCap("campaigns.read"),
      schema: {
        params: IdParams,
        querystring: ThreadMessagesQuery,
        response: { 200: ThreadMessagesResponse },
      },
    },
    async (request) => ({
      items: await listMessages(deps, request.params.id, request.query.after),
    }),
  );

  app.post(
    "/threads/:id/messages",
    {
      onRequest: requireCap("chat.post"),
      schema: { params: IdParams, body: PostMessageRequest, response: { 201: ChatMessageDto } },
    },
    async (request, reply) => {
      const message = await postMessage(
        deps,
        serviceUserOf(request),
        request.params.id,
        request.body,
      );
      return reply.status(201).send(message);
    },
  );

  app.post(
    "/threads/:id/intent",
    {
      onRequest: requireCap("chat.post"),
      schema: {
        params: IdParams,
        body: ChooseIntentRequest,
        response: { 200: ChooseIntentResponse },
      },
    },
    (request) => chooseIntent(deps, serviceUserOf(request), request.params.id, request.body),
  );
};
