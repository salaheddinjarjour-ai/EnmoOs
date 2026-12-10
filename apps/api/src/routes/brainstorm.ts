import {
  BrainstormCommentDto,
  BrainstormCommentListResponse,
  BrainstormItemDto,
  BrainstormItemQuery,
  BrainstormListQuery,
  BrainstormListResponse,
  CreateBrainstormCommentRequest,
  CreateBrainstormItemRequest,
  IdParams,
  UpdateBrainstormItemRequest,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import {
  createBrainstormComment,
  createBrainstormItem,
  listBrainstorm,
  listBrainstormComments,
  updateBrainstormItem,
} from "../services/brainstorm";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";
import { viewer } from "../plugins/client-access";

/*
 * The Brainstorm notebook (Phase 2, unit C): one team notebook per client.
 *   GET   /brainstorm               brainstorm.read   pinned first, then newest; ?clientId&kind
 *                                                     &includeArchived&cursor&limit
 *   POST  /brainstorm               brainstorm.write  201: a link (with its preview), note, image or
 *                                                     voice note
 *   PATCH /brainstorm/:id           brainstorm.write  title, text, pin, archive
 *   GET   /brainstorm/:id/comments  brainstorm.read   oldest first
 *   POST  /brainstorm/:id/comments  brainstorm.write  201
 * ?clientId on the routes that name one item is the client the screen shows: an item of another
 * client is a 404, like an unknown one.
 */
export const brainstormRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/brainstorm",
    {
      config: { clients: "scoped" },
      onRequest: requireCap("brainstorm.read"),
      schema: { querystring: BrainstormListQuery, response: { 200: BrainstormListResponse } },
    },
    async (request) => listBrainstorm(deps, request.query, await viewer(request)),
  );

  app.post(
    "/brainstorm",
    {
      config: { clients: "fields" },
      onRequest: requireCap("brainstorm.write"),
      schema: { body: CreateBrainstormItemRequest, response: { 201: BrainstormItemDto } },
    },
    async (request, reply) => {
      const item = await createBrainstormItem(deps, serviceUserOf(request), request.body);
      return reply.status(201).send(item);
    },
  );

  app.patch(
    "/brainstorm/:id",
    {
      onRequest: requireCap("brainstorm.write"),
      schema: {
        params: IdParams,
        querystring: BrainstormItemQuery,
        body: UpdateBrainstormItemRequest,
        response: { 200: BrainstormItemDto },
      },
    },
    (request) =>
      updateBrainstormItem(deps, request.params.id, request.body, request.query.clientId),
  );

  app.get(
    "/brainstorm/:id/comments",
    {
      onRequest: requireCap("brainstorm.read"),
      schema: {
        params: IdParams,
        querystring: BrainstormItemQuery,
        response: { 200: BrainstormCommentListResponse },
      },
    },
    (request) => listBrainstormComments(deps, request.params.id, request.query.clientId),
  );

  app.post(
    "/brainstorm/:id/comments",
    {
      onRequest: requireCap("brainstorm.write"),
      schema: {
        params: IdParams,
        querystring: BrainstormItemQuery,
        body: CreateBrainstormCommentRequest,
        response: { 201: BrainstormCommentDto },
      },
    },
    async (request, reply) => {
      const comment = await createBrainstormComment(
        deps,
        serviceUserOf(request),
        request.params.id,
        request.body,
        request.query.clientId,
      );
      return reply.status(201).send(comment);
    },
  );
};
