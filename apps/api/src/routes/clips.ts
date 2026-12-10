import {
  ClipCandidateDto,
  ClipDetailQuery,
  ClipFileQuery,
  ClipListQuery,
  ClipListResponse,
  ClipPostResponse,
  ClipUploadBody,
  CreateClipPostBody,
  EditClipBody,
  IdParams,
} from "@enmo/shared";
import { sendStoredFile } from "../lib/stored-file";
import { requireCap } from "../plugins/rbac";
import { createClipPost } from "../services/clip-posts";
import {
  editClip,
  findClips,
  getClipFile,
  listClips,
  moveClip,
  renderClips,
} from "../services/clips";
import type { RouteModule } from "../types";
import { serviceUserOf } from "./context";

/*
 * Clips cut from footage (Phase 2, unit G):
 *   GET  /clips               uploads.read  ?uploadId (&clientId &includeDismissed): the upload's
 *                                           candidates best first, where the last search stands,
 *                                           and whether this server can render
 *   GET  /clips/:id/file      uploads.read  the rendered clip's bytes (Range, ?download=1), to a
 *   GET  /clips/:id/poster    uploads.read  signed-in team member only; its poster frame
 *   POST /clips/find          clips.manage  202: looks for clips in a transcribed upload
 *   POST /clips/render        clips.manage  202: renders the kept clips of an upload
 *   PATCH /clips/:id          clips.manage  a new start and end (moved to word edges), and a title
 *   POST /clips/:id/select    clips.manage  keep it
 *   POST /clips/:id/dismiss   clips.manage  drop it
 *   POST /clips/:id/restore   clips.manage  bring a dropped clip back
 *   POST /clips/:id/post      clips.manage  201: makes a rendered clip a post (a REEL waiting in
 *                                           Approvals, its video copied to the public asset space);
 *                                           409 with the post's id when the clip already has one
 * Detail routes take the client the screen is showing (?clientId), so an upload or clip of another
 * client is a 404, like an unknown one.
 */
export const clipsRoutes: RouteModule = (app) => {
  const { deps } = app;

  app.get(
    "/clips",
    {
      config: { clients: "fields" },
      onRequest: requireCap("uploads.read"),
      schema: { querystring: ClipListQuery, response: { 200: ClipListResponse } },
    },
    (request) => listClips(deps, request.query),
  );

  for (const part of ["file", "poster"] as const) {
    app.get(
      `/clips/:id/${part}`,
      {
        onRequest: requireCap("uploads.read"),
        schema: { params: IdParams, querystring: ClipFileQuery },
      },
      async (request, reply) => {
        const file = await getClipFile(deps, request.params.id, part, request.query.clientId);
        return sendStoredFile(deps.storage, request, reply, {
          key: file.key,
          fileName: file.fileName,
          fallbackName: file.fallbackName,
          download: request.query.download,
        });
      },
    );
  }

  app.post(
    "/clips/find",
    {
      config: { clients: "fields" },
      onRequest: requireCap("clips.manage"),
      schema: { body: ClipUploadBody, response: { 202: ClipListResponse } },
    },
    async (request, reply) =>
      reply.status(202).send(await findClips(deps, serviceUserOf(request), request.body)),
  );

  app.post(
    "/clips/render",
    {
      config: { clients: "fields" },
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

  app.post(
    "/clips/:id/post",
    {
      onRequest: requireCap("clips.manage"),
      schema: {
        params: IdParams,
        querystring: ClipDetailQuery,
        body: CreateClipPostBody,
        response: { 201: ClipPostResponse },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(
          await createClipPost(
            deps,
            serviceUserOf(request),
            request.params.id,
            request.query,
            request.body,
          ),
        ),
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
