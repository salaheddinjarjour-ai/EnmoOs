import {
  CreateShareLinkRequest,
  CreateShareLinkResponse,
  IdParams,
  ShareLinkDto,
  ShareLinkListQuery,
  ShareLinkListResponse,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { createShareLink, listShareLinks, revokeShareLink } from "../services/share-links";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * Share links, the team's side (Phase 2, Step A):
 *   POST /share-links             shareLinks.manage   the link, and its token this once
 *   GET  /share-links             shareLinks.manage   newest first, filtered
 *   POST /share-links/:id/revoke  shareLinks.manage   ends it now
 * What a client sees through a link is each kind's own public module.
 */
export const shareLinksRoutes: RouteModule = (app) => {
  app.post(
    "/share-links",
    {
      onRequest: requireCap("shareLinks.manage"),
      schema: { body: CreateShareLinkRequest, response: { 201: CreateShareLinkResponse } },
    },
    async (request, reply) =>
      reply.status(201).send(await createShareLink(app.deps, serviceUserOf(request), request.body)),
  );

  app.get(
    "/share-links",
    {
      onRequest: requireCap("shareLinks.manage"),
      schema: { querystring: ShareLinkListQuery, response: { 200: ShareLinkListResponse } },
    },
    async (request) => ({ items: await listShareLinks(app.deps, request.query) }),
  );

  app.post(
    "/share-links/:id/revoke",
    {
      onRequest: requireCap("shareLinks.manage"),
      schema: { params: IdParams, response: { 200: ShareLinkDto } },
    },
    (request) => revokeShareLink(app.deps, serviceUserOf(request), request.params.id),
  );
};
