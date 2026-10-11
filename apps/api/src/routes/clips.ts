import {
  ClipCandidateDto,
  ClipDetailQuery,
  ClipListQuery,
  ClipListResponse,
  ClipUploadBody,
  EditClipBody,
  IdParams,
} from "@enmo/shared";
import { requireCap } from "../plugins/rbac";
import { editClip, findClips, listClips, moveClip, renderClips } from "../services/clips";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * Clips cut from footage (Phase 2, unit G):
 *   GET  /clips               uploads.read  ?uploadId (&clientId &includeDismissed): the upload's
 *                                           candidates best first, where the last search stands,
 *                                           and whether this server can render
 *   POST /clips/find          clips.manage  202: looks for clips in a transcribed upload
 *   POST /clips/render        clips.manage  202: renders the kept clips of an upload
 *   PATCH /clips/:id          clips.manage  a new start and end (moved to word edges), and a title
 *   POST /clips/:id/select    clips.manage  keep it
 *   POST /clips/:id/dismiss   clips.manage  drop it
 *   POST /clips/:id/restore   clips.manage  bring a dropped clip back
 * Detail routes take the client the screen is showing (?clientId), so an upload or clip of another
 * client is a 404, like an unknown one.
 */
export const clipsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/clips",
    {
      onRequest: requireCap("uploads.read"),
      schema: { querystring: ClipListQuery, response: { 200: ClipListResponse } },
    },
    (request) => listClips(deps, request.query),
  );

  app.post(
    "/clips/find",
    {
      onRequest: requireCap("clips.manage"),
      schema: { body: ClipUploadBody, response: { 202: ClipListResponse } },
    },
    async (request, reply) =>
      reply.status(202).send(await findClips(deps, serviceUserOf(request), request.body)),
  );

  app.post(
    "/clips/render",
    {
      onRequest: requireCap("clips.manage"),
      schema: { body: ClipUploadBody, response: { 202: ClipListResponse } },
    },
    async (request, reply) =>
      reply.status(202).send(await renderClips(deps, serviceUserOf(request), request.body)),
  );

  app.patch(
    "/clips/:id",
    {
      onRequest: requireCap("clips.manage"),
      schema: {
        params: IdParams,
        querystring: ClipDetailQuery,
        body: EditClipBody,
        response: { 200: ClipCandidateDto },
      },
    },
    (request) => editClip(deps, request.params.id, request.body, request.query.clientId),
  );

  for (const move of ["select", "dismiss", "restore"] as const) {
    app.post(
      `/clips/:id/${move}`,
      {
        onRequest: requireCap("clips.manage"),
        schema: {
          params: IdParams,
          querystring: ClipDetailQuery,
          response: { 200: ClipCandidateDto },
        },
      },
      (request) => moveClip(deps, request.params.id, move, request.query.clientId),
    );
  }
};
